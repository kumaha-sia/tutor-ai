package httpapi

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Admin curriculum authoring (docs/bmad/43): status joins file and
// database state per level, validate/import act on the authored
// file, invalid files import nothing, and every action is audited.
const curriculumFixtureA1 = `{
  "level": "A1",
  "course": {"slug": "lerivo-a1", "title": "English A1", "description": "Start here."},
  "modules": [{"slug": "m-a1-start", "title": "Start", "lessons": [
    {"slug": "l-a1-say-hello", "title": "Greetings", "kind": "grammar", "skill": "grammar",
     "body": "Greet people politely.\nSay Good morning before noon.",
     "questions": [{"prompt": "Best morning greeting?",
       "options": ["Good morning!", "Good night!", "See you!"],
       "correctIndex": 0, "explanation": "Morning = Good morning."}]}
  ]}],
  "vocabulary": [{"word": "polite", "phonetic": "/pəˈlaɪt/",
    "meaning_id": "sopan", "example": "It is polite to say thank you."}],
  "pronunciation": [{"phrase": "Thank you very much.", "focus": "th sound"}],
  "assessment": {"title": "A1 final check", "questions": [
    {"prompt": "She ___ a teacher.", "options": ["is", "am", "are"],
     "correctIndex": 0, "explanation": "Use is with she.", "skill": "grammar"}]}
}`

func TestAdminCurriculumStatusValidateImport(t *testing.T) {
	s, ts := reset(t)
	dir := t.TempDir()
	s.curriculumDir = dir
	if err := os.WriteFile(filepath.Join(dir, "A1.json"),
		[]byte(curriculumFixtureA1), 0o644); err != nil {
		t.Fatal(err)
	}
	// Invalid B1: correctIndex out of range + duplicate options.
	invalid := strings.Replace(curriculumFixtureA1, `"level": "A1"`, `"level": "B1"`, 1)
	invalid = strings.Replace(invalid, `"correctIndex": 0, "explanation": "Morning`,
		`"correctIndex": 7, "explanation": "Morning`, 1)
	if err := os.WriteFile(filepath.Join(dir, "B1.json"), []byte(invalid), 0o644); err != nil {
		t.Fatal(err)
	}

	learner, _, _ := register(t, ts, "learner-curriculum@example.com")
	admin := makeAdmin(t, ts)

	// Admin only.
	for _, path := range []string{"/v1/admin/curriculum/status"} {
		if code, _, raw := do(t, ts, "GET", path, learner, nil, nil); code != 403 {
			t.Fatalf("learner GET %s = %d: %s", path, code, raw)
		}
		if code, _, _ := do(t, ts, "GET", path, "", nil, nil); code != 401 {
			t.Fatalf("anon GET %s = %d", path, code)
		}
	}
	if code, _, raw := do(t, ts, "POST", "/v1/admin/curriculum/A1/import", learner, nil, nil); code != 403 {
		t.Fatalf("learner import = %d: %s", code, raw)
	}

	// Status before import: A1 file valid, not in sync; C1 missing.
	code, body, raw := do(t, ts, "GET", "/v1/admin/curriculum/status", admin, nil, nil)
	if code != 200 {
		t.Fatalf("status %d: %s", code, raw)
	}
	levels := body["levels"].([]any)
	if len(levels) != 5 {
		t.Fatalf("levels = %d", len(levels))
	}
	a1 := levels[0].(map[string]any)
	file := a1["file"].(map[string]any)
	if a1["level"] != "A1" || file["exists"] != true || file["valid"] != true ||
		a1["inSync"] != false || a1["lastImport"] != nil {
		t.Fatalf("A1 status before import = %v", a1)
	}
	c1 := levels[4].(map[string]any)
	if c1["file"].(map[string]any)["exists"] != false {
		t.Fatalf("C1 status = %v", c1)
	}
	// Answer keys never leak through status/validate payloads.
	if strings.Contains(raw, `"correctIndex":`) {
		t.Fatalf("status leaks answer key: %s", raw)
	}

	// Validate: valid A1, invalid B1 with issues, missing C1 404,
	// unknown level 422.
	code, body, raw = do(t, ts, "POST", "/v1/admin/curriculum/a1/validate", admin, nil, nil)
	if code != 200 || body["valid"] != true || body["level"] != "A1" {
		t.Fatalf("validate A1 %d: %s", code, raw)
	}
	if strings.Contains(raw, `"correctIndex":`) {
		t.Fatalf("validate leaks answer key: %s", raw)
	}
	code, body, raw = do(t, ts, "POST", "/v1/admin/curriculum/B1/validate", admin, nil, nil)
	if code != 200 || body["valid"] != false || len(body["issues"].([]any)) == 0 {
		t.Fatalf("validate B1 %d: %s", code, raw)
	}
	if code, _, _ := do(t, ts, "POST", "/v1/admin/curriculum/C1/validate", admin, nil, nil); code != 404 {
		t.Fatalf("validate missing C1 = %d", code)
	}
	if code, _, _ := do(t, ts, "POST", "/v1/admin/curriculum/C2/import", admin, nil, nil); code != 422 {
		t.Fatalf("import C2 = %d", code)
	}

	// Invalid import: 422 with issues, nothing written.
	code, body, raw = do(t, ts, "POST", "/v1/admin/curriculum/B1/import", admin, nil, nil)
	if code != 422 {
		t.Fatalf("import invalid B1 %d: %s", code, raw)
	}
	details := body["error"].(map[string]any)["details"].(map[string]any)
	if len(details["issues"].([]any)) == 0 {
		t.Fatalf("import B1 issues missing: %s", raw)
	}
	var b1Courses int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM curriculum_imports WHERE level='B1'`).Scan(&b1Courses); err != nil || b1Courses != 0 {
		t.Fatalf("B1 import records = %d err=%v", b1Courses, err)
	}

	// Import A1 twice: idempotent counts, then status in sync.
	for i := 0; i < 2; i++ {
		code, body, raw = do(t, ts, "POST", "/v1/admin/curriculum/A1/import", admin, nil, nil)
		if code != 200 || body["courseSlug"] != "lerivo-a1" ||
			body["assessmentTypeSlug"] != "level-a1" {
			t.Fatalf("import A1 #%d %d: %s", i, code, raw)
		}
	}
	var lessons, exercises int
	if err := testPool.QueryRow(context.Background(),
		`SELECT (SELECT COUNT(*) FROM lessons WHERE course_slug='lerivo-a1'),
		        (SELECT COUNT(*) FROM exercises WHERE lesson_slug='l-a1-say-hello')`).
		Scan(&lessons, &exercises); err != nil || lessons != 1 || exercises != 1 {
		t.Fatalf("lessons/exercises = %d/%d err=%v", lessons, exercises, err)
	}
	code, body, raw = do(t, ts, "GET", "/v1/admin/curriculum/status", admin, nil, nil)
	if code != 200 {
		t.Fatalf("status after import %d: %s", code, raw)
	}
	a1 = body["levels"].([]any)[0].(map[string]any)
	if a1["inSync"] != true || a1["lastImport"] == nil {
		t.Fatalf("A1 status after import = %v", a1)
	}
	db := a1["database"].(map[string]any)
	if db["assessmentTypeReady"] != true || db["assessmentQuestions"].(float64) != 1 {
		t.Fatalf("A1 database status = %v", db)
	}

	// The starter seed course left the learner catalog once the
	// real A1 curriculum landed (docs/bmad/44): catalog lists the
	// authored course only, seed detail is 404.
	code, body, raw = do(t, ts, "GET", "/v1/courses?limit=100", learner, nil, nil)
	if code != 200 {
		t.Fatalf("courses after import %d: %s", code, raw)
	}
	slugs := []string{}
	for _, item := range body["items"].([]any) {
		slugs = append(slugs, item.(map[string]any)["id"].(string))
	}
	if strings.Join(slugs, ",") != "lerivo-a1" {
		t.Fatalf("catalog after A1 import = %v", slugs)
	}
	if code, _, _ := do(t, ts, "GET", "/v1/courses/english-a1-foundations", learner, nil, nil); code != 404 {
		t.Fatalf("seed course detail after import = %d, want 404", code)
	}

	// Imported lesson is served to learners without its answer key,
	// body block first, question block second.
	code, body, raw = do(t, ts, "GET", "/v1/lessons/l-a1-say-hello", learner, nil, nil)
	if code != 200 {
		t.Fatalf("get imported lesson %d: %s", code, raw)
	}
	if strings.Contains(raw, `"correctIndex":`) || strings.Contains(raw, "Morning = Good morning") {
		t.Fatalf("lesson payload leaks answer key: %s", raw)
	}
	blocks := body["blocks"].([]any)
	if len(blocks) != 2 || blocks[0].(map[string]any)["kind"] != "explanation" ||
		blocks[1].(map[string]any)["kind"] != "question" {
		t.Fatalf("imported lesson blocks = %v", blocks)
	}

	// Audit trail: validate, import (x2), rejected import.
	var actions []string
	rows, err := testPool.Query(context.Background(),
		`SELECT action FROM audit_log WHERE action LIKE 'curriculum.%' ORDER BY created_at, action`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var action string
		if err := rows.Scan(&action); err != nil {
			t.Fatal(err)
		}
		actions = append(actions, action)
	}
	rows.Close()
	joined := strings.Join(actions, ",")
	for _, want := range []string{"curriculum.validate", "curriculum.import", "curriculum.import_rejected"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("audit actions %q missing %s", joined, want)
		}
	}
}
