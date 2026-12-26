// Package curriculum is the structured content-authoring path that
// replaces hand-written seed/migration content (docs/bmad/43).
//
// Authors write one JSON file per CEFR level at
// content/curriculum/<level>.json (A1..C1; the lowercase spelling
// a1.json is also accepted). The file is strictly validated here and
// imported idempotently into the existing catalog tables by Import;
// the admin API exposes per-level status plus validate/import
// triggers. The JSON schema is exactly:
//
//	{
//	  "level": "A1",
//	  "course": {"slug": "...", "title": "...", "description": "...",
//	             "outcome": "...", "topics": ["..."],
//	             "prerequisites": "..."},
//	  "modules": [{"slug": "...", "title": "...", "lessons": [
//	    {"slug": "...", "title": "...", "kind": "grammar",
//	     "skill": "grammar", "body": "...", "vocabulary": ["hello"],
//	     "questions": [
//	       {"prompt": "...", "options": ["...","...","..."],
//	        "correctIndex": 0, "explanation": "..."}]}]}],
//	  "vocabulary": [{"word": "...", "phonetic": "...",
//	                  "meaning_id": "...", "example": "..."}],
//	  "pronunciation": [{"phrase": "...", "focus": "..."}],
//	  "assessment": {"title": "...", "questions": [
//	    {"prompt": "...", "options": ["..."], "correctIndex": 0,
//	     "explanation": "...", "skill": "grammar"}]}
//	}
//
// Unknown fields are rejected so a typo in an authored file fails
// loudly instead of silently dropping content.
package curriculum

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf8"
)

// Levels is the authored CEFR range, in path order. C2 and Pre-A1
// are deliberately not authorable through this path.
var Levels = []string{"A1", "A2", "B1", "B2", "C1"}

// Skills is the closed skill/kind vocabulary already used by lesson
// and assessment rows in the database.
var Skills = []string{"grammar", "vocabulary", "listening", "reading", "speaking", "writing"}

func ValidLevel(level string) bool {
	for _, l := range Levels {
		if l == level {
			return true
		}
	}
	return false
}

// NormalizeLevel accepts "a1" / " A1 " spellings from URL paths and
// file names and returns the canonical level, or "" when invalid.
func NormalizeLevel(raw string) string {
	level := strings.ToUpper(strings.TrimSpace(raw))
	if ValidLevel(level) {
		return level
	}
	return ""
}

type Document struct {
	Level         string          `json:"level"`
	Course        Course          `json:"course"`
	Modules       []Module        `json:"modules"`
	Vocabulary    []Vocabulary    `json:"vocabulary"`
	Pronunciation []Pronunciation `json:"pronunciation"`
	Assessment    Assessment      `json:"assessment"`
}

type Course struct {
	Slug        string `json:"slug"`
	Title       string `json:"title"`
	Description string `json:"description"`
	// Catalog metadata shown to learners. Optional in the file:
	// the importer derives topics from module titles, outcome from
	// the description and prerequisites from the level when absent,
	// so a course never ships with empty metadata.
	Outcome       string   `json:"outcome,omitempty"`
	Topics        []string `json:"topics,omitempty"`
	Prerequisites string   `json:"prerequisites,omitempty"`
}

type Module struct {
	Slug    string   `json:"slug"`
	Title   string   `json:"title"`
	Lessons []Lesson `json:"lessons"`
}

type Lesson struct {
	Slug      string     `json:"slug"`
	Title     string     `json:"title"`
	Kind      string     `json:"kind"`
	Skill     string     `json:"skill"`
	Body      string     `json:"body"`
	Questions []Question `json:"questions"`
	// Vocabulary lists words from the document's vocabulary section
	// taught in this lesson (imported as lessons.vocabulary_ids).
	// Optional: when absent the importer derives it from vocabulary
	// words that actually appear in the lesson text.
	Vocabulary []string `json:"vocabulary,omitempty"`
}

// Question is a server-graded multiple-choice item. CorrectIndex is
// a pointer so a missing field is a validation error instead of
// silently meaning "the first option is correct".
type Question struct {
	Prompt       string   `json:"prompt"`
	Options      []string `json:"options"`
	CorrectIndex *int     `json:"correctIndex"`
	Explanation  string   `json:"explanation"`
}

type Vocabulary struct {
	Word      string `json:"word"`
	Phonetic  string `json:"phonetic"`
	MeaningID string `json:"meaning_id"`
	Example   string `json:"example"`
}

type Pronunciation struct {
	Phrase string `json:"phrase"`
	Focus  string `json:"focus"`
}

type Assessment struct {
	Title     string               `json:"title"`
	Questions []AssessmentQuestion `json:"questions"`
}

type AssessmentQuestion struct {
	Prompt       string   `json:"prompt"`
	Options      []string `json:"options"`
	CorrectIndex *int     `json:"correctIndex"`
	Explanation  string   `json:"explanation"`
	Skill        string   `json:"skill"`
}

// Issue is one validation problem, addressed by JSON path so an
// author can find it in the file (e.g.
// modules[0].lessons[2].questions[1].correctIndex).
type Issue struct {
	Path    string `json:"path"`
	Message string `json:"message"`
}

// ValidationError carries every issue found; import refuses the
// whole file when it is non-empty (no partial content).
type ValidationError struct {
	Issues []Issue
}

func (e *ValidationError) Error() string {
	if len(e.Issues) == 0 {
		return "curriculum validation failed"
	}
	return fmt.Sprintf("curriculum validation failed: %d issue(s), first: %s: %s",
		len(e.Issues), e.Issues[0].Path, e.Issues[0].Message)
}

// Counts summarises a document (or an import result) for status
// reporting; completeness per level is visible, never implied.
type Counts struct {
	Modules             int `json:"modules"`
	Lessons             int `json:"lessons"`
	Questions           int `json:"questions"`
	Vocabulary          int `json:"vocabulary"`
	Pronunciation       int `json:"pronunciation"`
	AssessmentQuestions int `json:"assessmentQuestions"`
}

func (d *Document) Counts() Counts {
	c := Counts{
		Modules:             len(d.Modules),
		Vocabulary:          len(d.Vocabulary),
		Pronunciation:       len(d.Pronunciation),
		AssessmentQuestions: len(d.Assessment.Questions),
	}
	for _, m := range d.Modules {
		c.Lessons += len(m.Lessons)
		for _, l := range m.Lessons {
			c.Questions += len(l.Questions)
		}
	}
	return c
}

// Hash is the SHA-256 of the canonical re-marshalled document, so
// whitespace/key-order edits do not look like content changes.
func (d *Document) Hash() string {
	raw, _ := json.Marshal(d)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// MaxFileBytes bounds an authored level file; real curriculum text
// for one level is far below this.
const MaxFileBytes = 8 << 20

// Parse strictly decodes one authored file. A syntax/unknown-field
// problem is returned as a single issue; semantic problems are
// reported by Validate.
func Parse(raw []byte) (*Document, []Issue) {
	if len(raw) > MaxFileBytes {
		return nil, []Issue{{"$", fmt.Sprintf("file exceeds %d bytes", MaxFileBytes)}}
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	var doc Document
	if err := dec.Decode(&doc); err != nil {
		return nil, []Issue{{"$", "invalid JSON: " + err.Error()}}
	}
	if dec.More() {
		return nil, []Issue{{"$", "file must contain a single JSON object"}}
	}
	return &doc, nil
}

// ErrFileNotFound is returned by LoadFile when neither spelling of
// the level file exists in the directory.
var ErrFileNotFound = errors.New("curriculum file not found")

// FileNames returns the accepted file names for a level, canonical
// first.
func FileNames(level string) []string {
	return []string{level + ".json", strings.ToLower(level) + ".json"}
}

// LoadFile reads and parses <dir>/<level>.json. The returned name
// is the base name actually read. Parse problems come back as
// issues with a nil document; a level mismatch between file name
// and document is a validation issue, not a silent import into the
// wrong level.
func LoadFile(dir, level string) (doc *Document, fileName string, issues []Issue, err error) {
	for _, name := range FileNames(level) {
		// Size-check before reading so a giant file is never loaded
		// whole into memory just to be rejected (audit 47 L5).
		if info, statErr := os.Stat(filepath.Join(dir, name)); statErr == nil &&
			info.Size() > MaxFileBytes {
			return nil, name, []Issue{{"$", fmt.Sprintf("file exceeds %d bytes", MaxFileBytes)}}, nil
		}
		raw, readErr := os.ReadFile(filepath.Join(dir, name))
		if errors.Is(readErr, fs.ErrNotExist) {
			continue
		}
		if readErr != nil {
			return nil, name, nil, readErr
		}
		doc, issues = Parse(raw)
		if doc != nil && doc.Level != level {
			issues = append(issues, Issue{"level",
				fmt.Sprintf("document level %q does not match file level %q", doc.Level, level)})
		}
		return doc, name, issues, nil
	}
	return nil, "", nil, ErrFileNotFound
}

// ResolveDir picks the curriculum directory: the configured value
// (CURRICULUM_DIR) wins; otherwise the first existing of
// content/curriculum (repo root / deploy root) and
// ../../content/curriculum (running from services/api). When none
// exists the repo-root spelling is returned so status can report
// the expected location honestly.
func ResolveDir(configured string) string {
	if strings.TrimSpace(configured) != "" {
		return configured
	}
	for _, candidate := range []string{
		filepath.Join("content", "curriculum"),
		filepath.Join("..", "..", "content", "curriculum"),
	} {
		if info, err := os.Stat(candidate); err == nil && info.IsDir() {
			return candidate
		}
	}
	return filepath.Join("content", "curriculum")
}

var slugRe = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

const (
	maxSlugLen    = 80
	maxTitleLen   = 200
	maxBodyLen    = 20000
	maxPromptLen  = 2000
	maxOptionLen  = 500
	maxModules    = 50
	maxLessons    = 50 // per module
	maxQuestions  = 50 // per lesson
	maxOptions    = 6
	maxVocabulary = 2000
	maxPronunc    = 500
	maxAssessQ    = 200
	// Minimums (audit 48 K-10c): one file claims to be a whole
	// level, so a 1-module/1-lesson/1-question file must not pass.
	// Real levels ship 4 modules / 12 lessons / 60 vocab / 20
	// pronunciation / 20 assessment questions; these floors sit
	// well below that while still rejecting stubs.
	minModules    = 2
	minLessons    = 4 // total across modules
	minQuestions  = 3 // per non-writing lesson
	minVocabulary = 10
	minPronunc    = 5
	minAssessQ    = 10
)

// Validate applies the strict authoring rules and returns every
// issue found (empty means importable):
//   - level in A1..C1; course slug/title/description present;
//   - every slug well-formed and unique across course/modules/
//     lessons (the DB keys modules and lessons by slug alone), and
//     not colliding with a derived exercise/block slug;
//   - modules/lessons/vocabulary/pronunciation/assessment sections
//     all present and non-empty — a level file is the whole level;
//   - lesson kind/skill and assessment skill in the closed set;
//   - lesson body non-empty; questions present (writing lessons may
//     have none, their body is the task);
//   - each question: prompt/explanation non-empty, >=3 unique
//     non-empty options, correctIndex present and in range;
//   - vocabulary words and pronunciation phrases unique.
func Validate(doc *Document) []Issue {
	var issues []Issue
	add := func(path, format string, args ...any) {
		issues = append(issues, Issue{path, fmt.Sprintf(format, args...)})
	}
	if doc == nil {
		return []Issue{{"$", "document is empty"}}
	}
	if !ValidLevel(doc.Level) {
		add("level", "level %q is not one of %s", doc.Level, strings.Join(Levels, ", "))
	}

	seenSlugs := map[string]string{} // slug -> first path
	checkSlug := func(path, slug string) {
		if slug == "" {
			add(path, "slug is required")
			return
		}
		if len(slug) > maxSlugLen || !slugRe.MatchString(slug) {
			add(path, "slug %q must be lowercase letters/digits separated by single hyphens (max %d chars)", slug, maxSlugLen)
			return
		}
		if first, dup := seenSlugs[slug]; dup {
			add(path, "slug %q is already used at %s", slug, first)
			return
		}
		seenSlugs[slug] = path
	}
	checkText := func(path, value string, maxLen int) {
		if strings.TrimSpace(value) == "" {
			add(path, "must not be empty")
			return
		}
		if utf8.RuneCountInString(value) > maxLen {
			add(path, "exceeds %d characters", maxLen)
		}
	}
	checkQuestion := func(path, prompt string, options []string, correct *int, explanation string) {
		checkText(path+".prompt", prompt, maxPromptLen)
		checkText(path+".explanation", explanation, maxPromptLen)
		if len(options) < 3 {
			add(path+".options", "at least 3 options are required, got %d", len(options))
		}
		if len(options) > maxOptions {
			add(path+".options", "at most %d options are allowed, got %d", maxOptions, len(options))
		}
		seen := map[string]int{}
		for i, opt := range options {
			optPath := fmt.Sprintf("%s.options[%d]", path, i)
			checkText(optPath, opt, maxOptionLen)
			key := strings.ToLower(strings.TrimSpace(opt))
			if key == "" {
				continue
			}
			if first, dup := seen[key]; dup {
				add(optPath, "option duplicates options[%d]", first)
			} else {
				seen[key] = i
			}
		}
		if correct == nil {
			add(path+".correctIndex", "correctIndex is required")
		} else if *correct < 0 || *correct >= len(options) {
			add(path+".correctIndex", "correctIndex %d is out of range for %d options", *correct, len(options))
		}
	}

	checkSlug("course.slug", doc.Course.Slug)
	checkText("course.title", doc.Course.Title, maxTitleLen)
	checkText("course.description", doc.Course.Description, maxPromptLen)
	if doc.Course.Outcome != "" && utf8.RuneCountInString(doc.Course.Outcome) > maxPromptLen {
		add("course.outcome", "exceeds %d characters", maxPromptLen)
	}
	if doc.Course.Prerequisites != "" && utf8.RuneCountInString(doc.Course.Prerequisites) > maxPromptLen {
		add("course.prerequisites", "exceeds %d characters", maxPromptLen)
	}
	if len(doc.Course.Topics) > 12 {
		add("course.topics", "at most 12 topics are allowed, got %d", len(doc.Course.Topics))
	}
	seenTopics := map[string]int{}
	for i, topic := range doc.Course.Topics {
		tp := fmt.Sprintf("course.topics[%d]", i)
		checkText(tp, topic, 80)
		key := strings.ToLower(strings.TrimSpace(topic))
		if key == "" {
			continue
		}
		if first, dup := seenTopics[key]; dup {
			add(tp, "topic duplicates topics[%d]", first)
		} else {
			seenTopics[key] = i
		}
	}
	// Lesson vocabulary references resolve against this set.
	vocabWords := map[string]bool{}
	for _, v := range doc.Vocabulary {
		vocabWords[strings.ToLower(strings.TrimSpace(v.Word))] = true
	}

	if len(doc.Modules) < minModules {
		add("modules", "at least %d modules are required for a whole level, got %d", minModules, len(doc.Modules))
	}
	if total := doc.Counts().Lessons; total < minLessons {
		add("modules", "at least %d lessons are required for a whole level, got %d", minLessons, total)
	}
	if len(doc.Modules) > maxModules {
		add("modules", "at most %d modules are allowed, got %d", maxModules, len(doc.Modules))
	}
	for mi, mod := range doc.Modules {
		mp := fmt.Sprintf("modules[%d]", mi)
		checkSlug(mp+".slug", mod.Slug)
		checkText(mp+".title", mod.Title, maxTitleLen)
		if len(mod.Lessons) == 0 {
			add(mp+".lessons", "at least one lesson is required")
		}
		if len(mod.Lessons) > maxLessons {
			add(mp+".lessons", "at most %d lessons per module are allowed, got %d", maxLessons, len(mod.Lessons))
		}
		for li, lesson := range mod.Lessons {
			lp := fmt.Sprintf("%s.lessons[%d]", mp, li)
			checkSlug(lp+".slug", lesson.Slug)
			checkText(lp+".title", lesson.Title, maxTitleLen)
			if !contains(Skills, lesson.Kind) {
				add(lp+".kind", "kind %q is not one of %s", lesson.Kind, strings.Join(Skills, ", "))
			}
			if !contains(Skills, lesson.Skill) {
				add(lp+".skill", "skill %q is not one of %s", lesson.Skill, strings.Join(Skills, ", "))
			}
			checkText(lp+".body", lesson.Body, maxBodyLen)
			// The first body line becomes the lesson objective shown
			// in course lists (importer truncates at 140 runes), so
			// it must be a short goal line, not the whole material
			// paragraph (QA doc 45: all 60 lessons once shipped a
			// mid-sentence-truncated objective).
			for _, line := range strings.Split(lesson.Body, "\n") {
				line = strings.TrimSpace(line)
				if line == "" {
					continue
				}
				if len([]rune(line)) > 140 {
					add(lp+".body", "first body line is the lesson objective and must be at most 140 characters, got %d; put a short goal line first, then the material", len([]rune(line)))
				}
				break
			}
			if len(lesson.Questions) < minQuestions && lesson.Kind != "writing" {
				add(lp+".questions", "at least %d questions are required (only writing lessons may have none), got %d", minQuestions, len(lesson.Questions))
			}
			if len(lesson.Questions) > maxQuestions {
				add(lp+".questions", "at most %d questions per lesson are allowed, got %d", maxQuestions, len(lesson.Questions))
			}
			if len(lesson.Vocabulary) > 20 {
				add(lp+".vocabulary", "at most 20 vocabulary words per lesson are allowed, got %d", len(lesson.Vocabulary))
			}
			seenLessonWords := map[string]int{}
			for wi, word := range lesson.Vocabulary {
				wp := fmt.Sprintf("%s.vocabulary[%d]", lp, wi)
				key := strings.ToLower(strings.TrimSpace(word))
				if key == "" {
					add(wp, "must not be empty")
					continue
				}
				if !vocabWords[key] {
					add(wp, "word %q is not in the document vocabulary section", word)
				}
				if first, dup := seenLessonWords[key]; dup {
					add(wp, "word duplicates vocabulary[%d]", first)
				} else {
					seenLessonWords[key] = wi
				}
			}
			for qi, q := range lesson.Questions {
				checkQuestion(fmt.Sprintf("%s.questions[%d]", lp, qi),
					q.Prompt, q.Options, q.CorrectIndex, q.Explanation)
			}
		}
	}
	// Derived exercise/block slugs (lesson-qN, lesson-body,
	// lesson-qN-block) must not collide with an authored slug,
	// or the importer would overwrite a lesson/module row.
	for mi, mod := range doc.Modules {
		for li, lesson := range mod.Lessons {
			derived := []string{lesson.Slug + "-body"}
			for qi := range lesson.Questions {
				derived = append(derived,
					fmt.Sprintf("%s-q%d", lesson.Slug, qi+1),
					fmt.Sprintf("%s-q%d-block", lesson.Slug, qi+1))
			}
			for _, slug := range derived {
				if first, dup := seenSlugs[slug]; dup {
					add(fmt.Sprintf("modules[%d].lessons[%d].slug", mi, li),
						"derived slug %q collides with %s; rename one of them", slug, first)
				}
			}
		}
	}

	if len(doc.Vocabulary) < minVocabulary {
		add("vocabulary", "at least %d vocabulary items are required for a whole level, got %d", minVocabulary, len(doc.Vocabulary))
	}
	if len(doc.Vocabulary) > maxVocabulary {
		add("vocabulary", "at most %d vocabulary items are allowed, got %d", maxVocabulary, len(doc.Vocabulary))
	}
	seenWords := map[string]int{}
	seenWordIDs := map[string]int{} // slugified id -> first index
	for i, v := range doc.Vocabulary {
		vp := fmt.Sprintf("vocabulary[%d]", i)
		checkText(vp+".word", v.Word, maxTitleLen)
		checkText(vp+".phonetic", v.Phonetic, maxTitleLen)
		checkText(vp+".meaning_id", v.MeaningID, maxPromptLen)
		checkText(vp+".example", v.Example, maxPromptLen)
		key := strings.ToLower(strings.TrimSpace(v.Word))
		if key != "" {
			if first, dup := seenWords[key]; dup {
				add(vp+".word", "word duplicates vocabulary[%d]", first)
			} else {
				seenWords[key] = i
			}
			// Audit 48 K-10b: the importer keys vocabulary by
			// slugified word, so "ice cream" and "ice-cream"
			// would silently overwrite each other.
			id := Slugify(v.Word)
			if id == "" {
				add(vp+".word", "word %q cannot form a vocabulary id", v.Word)
			} else if first, dup := seenWordIDs[id]; dup {
				add(vp+".word", "word %q collides with vocabulary[%d] after slugify (both become id %q); rename one of them",
					v.Word, first, id)
			} else {
				seenWordIDs[id] = i
			}
		}
	}

	if len(doc.Pronunciation) < minPronunc {
		add("pronunciation", "at least %d pronunciation phrases are required for a whole level, got %d", minPronunc, len(doc.Pronunciation))
	}
	if len(doc.Pronunciation) > maxPronunc {
		add("pronunciation", "at most %d pronunciation phrases are allowed, got %d", maxPronunc, len(doc.Pronunciation))
	}
	seenPhrases := map[string]int{}
	for i, p := range doc.Pronunciation {
		pp := fmt.Sprintf("pronunciation[%d]", i)
		checkText(pp+".phrase", p.Phrase, maxPromptLen)
		checkText(pp+".focus", p.Focus, maxPromptLen)
		key := strings.ToLower(strings.TrimSpace(p.Phrase))
		if key != "" {
			if first, dup := seenPhrases[key]; dup {
				add(pp+".phrase", "phrase duplicates pronunciation[%d]", first)
			} else {
				seenPhrases[key] = i
			}
		}
	}

	checkText("assessment.title", doc.Assessment.Title, maxTitleLen)
	if len(doc.Assessment.Questions) < minAssessQ {
		add("assessment.questions", "at least %d assessment questions are required for a whole level, got %d", minAssessQ, len(doc.Assessment.Questions))
	}
	if len(doc.Assessment.Questions) > maxAssessQ {
		add("assessment.questions", "at most %d assessment questions are allowed, got %d", maxAssessQ, len(doc.Assessment.Questions))
	}
	for i, q := range doc.Assessment.Questions {
		qp := fmt.Sprintf("assessment.questions[%d]", i)
		checkQuestion(qp, q.Prompt, q.Options, q.CorrectIndex, q.Explanation)
		if !contains(Skills, q.Skill) {
			add(qp+".skill", "skill %q is not one of %s", q.Skill, strings.Join(Skills, ", "))
		}
	}
	return issues
}

func contains(list []string, value string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}

// Slugify turns a vocabulary word into the id-safe form used by the
// importer ("ice cream" -> "ice-cream", "don't" -> "don-t").
func Slugify(word string) string {
	var b strings.Builder
	lastDash := true // also trims a leading dash
	for _, r := range strings.ToLower(strings.TrimSpace(word)) {
		switch {
		case r >= 'a' && r <= 'z' || r >= '0' && r <= '9':
			b.WriteRune(r)
			lastDash = false
		case !lastDash:
			b.WriteByte('-')
			lastDash = true
		}
	}
	return strings.TrimSuffix(b.String(), "-")
}
