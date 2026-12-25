package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/curriculum"
)

// Admin curriculum authoring (docs/bmad/43): per-level status of
// the authored files in content/curriculum/ versus what is in the
// database, plus validate/import triggers for one level file.
// Import itself is idempotent and audited inside
// curriculum.Import; validate and rejected imports are audited
// here. File contents (including answer keys) are never returned —
// only counts, hashes and validation issues.

func (s *Server) curriculumStatus(w http.ResponseWriter, r *http.Request) {
	levels, err := curriculum.Status(r.Context(), s.pool, s.curriculumDir)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"dir":    s.curriculumDir,
		"levels": levels,
	})
}

// loadCurriculumLevel resolves the {level} path value and reads
// the authored file, writing the error response itself when the
// level is invalid or the file is missing. ok=false means the
// response is already written.
func (s *Server) loadCurriculumLevel(w http.ResponseWriter, r *http.Request, purpose string) (level string, doc *curriculum.Document, fileName string, issues []curriculum.Issue, ok bool) {
	level = curriculum.NormalizeLevel(r.PathValue("level"))
	if level == "" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"level must be one of A1, A2, B1, B2, C1", nil)
		return "", nil, "", nil, false
	}
	doc, fileName, issues, err := curriculum.LoadFile(s.curriculumDir, level)
	if errors.Is(err, curriculum.ErrFileNotFound) {
		s.auditCurriculum(r, "curriculum."+purpose, level,
			map[string]any{"missing": true, "dir": s.curriculumDir})
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND",
			"No curriculum file for level "+level+" in "+s.curriculumDir, nil)
		return "", nil, "", nil, false
	}
	if err != nil {
		s.fail(w, r, err)
		return "", nil, "", nil, false
	}
	if doc != nil {
		issues = append(issues, curriculum.Validate(doc)...)
	}
	if issues == nil {
		issues = []curriculum.Issue{}
	}
	return level, doc, fileName, issues, true
}

// auditCurriculum appends one audit_log row outside an import
// transaction (validate / rejected import). Best-effort is not
// acceptable for mutations, but validate changes no content; a
// failed audit insert is logged, not hidden.
func (s *Server) auditCurriculum(r *http.Request, action, target string, detail map[string]any) {
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.log.Error("curriculum audit", "err", err.Error())
		return
	}
	defer tx.Rollback(context.Background())
	if err := audit(r.Context(), tx, claims(r).Subject, action, target, detail); err != nil {
		s.log.Error("curriculum audit", "err", err.Error())
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.log.Error("curriculum audit", "err", err.Error())
	}
}

func (s *Server) validateCurriculum(w http.ResponseWriter, r *http.Request) {
	level, doc, fileName, issues, ok := s.loadCurriculumLevel(w, r, "validate")
	if !ok {
		return
	}
	out := map[string]any{
		"level": level, "file": fileName,
		"valid": len(issues) == 0, "issues": issues,
	}
	detail := map[string]any{"file": fileName, "valid": len(issues) == 0, "issueCount": len(issues)}
	if doc != nil {
		out["counts"] = doc.Counts()
		out["hash"] = doc.Hash()
		detail["hash"] = doc.Hash()
	}
	s.auditCurriculum(r, "curriculum.validate", level, detail)
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) importCurriculum(w http.ResponseWriter, r *http.Request) {
	level, doc, fileName, issues, ok := s.loadCurriculumLevel(w, r, "import_rejected")
	if !ok {
		return
	}
	if len(issues) > 0 {
		s.auditCurriculum(r, "curriculum.import_rejected", level,
			map[string]any{"file": fileName, "issueCount": len(issues)})
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"Curriculum file for level "+level+" failed validation; nothing was imported",
			map[string]any{"issues": issues})
		return
	}
	result, err := curriculum.Import(r.Context(), s.pool, doc, claims(r).Subject, fileName)
	if err != nil {
		var verr *curriculum.ValidationError
		if errors.As(err, &verr) {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"Curriculum file failed validation; nothing was imported",
				map[string]any{"issues": verr.Issues})
			return
		}
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
