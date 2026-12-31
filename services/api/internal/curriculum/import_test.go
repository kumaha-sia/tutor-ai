package curriculum

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/store"
)

// Importer integration tests run against TEST_DATABASE_URL (same
// convention as internal/httpapi); without it they skip and the
// validator unit tests still run. They use their own database
// (lerivo_curriculum_test) because go test runs packages in
// parallel and both suites reset their schema.
func testPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	rawURL := os.Getenv("TEST_DATABASE_URL")
	if rawURL == "" {
		t.Skip("TEST_DATABASE_URL tidak diset")
	}
	ctx := context.Background()
	admin, err := store.Open(ctx, rawURL)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = admin.Exec(ctx, `CREATE DATABASE lerivo_curriculum_test`)
	admin.Close()
	parsed, err := url.Parse(rawURL)
	if err != nil {
		t.Fatal(err)
	}
	parsed.Path = "/lerivo_curriculum_test"
	pool, err := store.Open(ctx, parsed.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err := pool.Exec(ctx, `DROP SCHEMA public CASCADE; CREATE SCHEMA public`); err != nil {
		t.Fatal(err)
	}
	if err := store.Migrate(ctx, pool, "up"); err != nil {
		t.Fatal(err)
	}
	if err := store.Seed(ctx, pool); err != nil {
		t.Fatal(err)
	}
	return pool
}

func count(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return n
}

func TestImportIdempotentAndMapped(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	doc := validDoc()

	result, err := Import(ctx, pool, doc, "", "A1.json")
	if err != nil {
		t.Fatal(err)
	}
	if result.CourseSlug != "lerivo-a1" || result.AssessmentTypeSlug != "level-a1" ||
		result.ContentHash != doc.Hash() || result.Counts != doc.Counts() {
		t.Fatalf("result = %+v", result)
	}
	// The real A1 curriculum retires the starter seed course.
	if !result.ArchivedSeedCourse || result.ArchivedSeedLessons != 7 {
		t.Fatalf("seed archive = %+v", result)
	}
	// Mapping into the real catalog tables.
	if n := count(t, pool, `SELECT COUNT(*) FROM courses WHERE slug='lerivo-a1'
		AND level='A1' AND level_from='A1' AND level_to='A1' AND status='published'`); n != 1 {
		t.Fatalf("course rows = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM modules WHERE course_slug='lerivo-a1'`); n != 2 {
		t.Fatalf("modules = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM lessons WHERE course_slug='lerivo-a1'
		AND level='A1' AND status='published'`); n != 5 {
		t.Fatalf("lessons = %d", n)
	}
	// Global path order across modules (lock chain).
	var order []string
	rows, err := pool.Query(ctx, `SELECT slug FROM lessons WHERE course_slug='lerivo-a1'
		ORDER BY sort_order`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var slug string
		if err := rows.Scan(&slug); err != nil {
			t.Fatal(err)
		}
		order = append(order, slug)
	}
	rows.Close()
	if len(order) != 5 || order[0] != "l-a1-say-hello" || order[2] != "l-a1-order-food" || order[3] != "l-a1-counting" {
		t.Fatalf("lesson order = %v", order)
	}
	// Objective derived from first body line; answer key server-side.
	var objective string
	var correct int
	if err := pool.QueryRow(ctx, `SELECT objective FROM lessons WHERE slug='l-a1-say-hello'`).
		Scan(&objective); err != nil || objective != "Greet people politely." {
		t.Fatalf("objective = %q err=%v", objective, err)
	}
	if err := pool.QueryRow(ctx, `SELECT correct_index FROM exercises
		WHERE slug='l-a1-say-hello-q2' AND lesson_slug='l-a1-say-hello'`).Scan(&correct); err != nil || correct != 1 {
		t.Fatalf("exercise correct_index = %d err=%v", correct, err)
	}
	// Body block + one question block per question; writing block kind.
	if n := count(t, pool, `SELECT COUNT(*) FROM lesson_blocks WHERE lesson_slug='l-a1-say-hello'`); n != 5 {
		t.Fatalf("greetings blocks = %d, want body+4 questions", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM lesson_blocks
		WHERE slug='l-a1-write-my-day-body' AND kind='writing'`); n != 1 {
		t.Fatalf("writing block = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM vocabulary_items
		WHERE id IN ('v-a1-polite','v-a1-ice-cream') AND level='A1'
		AND translation_id <> ''`); n != 2 {
		t.Fatalf("vocabulary = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM pronunciation_phrases
		WHERE slug IN ('p-a1-1','p-a1-2') AND level='A1' AND status='published'`); n != 2 {
		t.Fatalf("pronunciation = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM assessment_types
		WHERE slug='level-a1' AND status='published'`); n != 1 {
		t.Fatalf("assessment type = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM assessment_questions
		WHERE slug IN ('aq-a1-1','aq-a1-2') AND 'level-a1'=ANY(type_slugs)
		AND kind='multiple-choice' AND status='published'`); n != 2 {
		t.Fatalf("assessment questions = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM curriculum_imports WHERE level='A1'`); n != 1 {
		t.Fatalf("import records = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM audit_log WHERE action='curriculum.import'`); n != 1 {
		t.Fatalf("audit rows = %d", n)
	}

	// Second import of the identical file: same rows, nothing retired.
	again, err := Import(ctx, pool, validDoc(), "", "A1.json")
	if err != nil {
		t.Fatal(err)
	}
	if again.ArchivedLessons != 0 || again.RemovedModules != 0 ||
		again.ArchivedPronunciation != 0 || again.ArchivedAssessmentQuestions != 0 ||
		again.ArchivedSeedCourse || again.ArchivedSeedLessons != 0 {
		t.Fatalf("re-import retired rows: %+v", again)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM lessons WHERE course_slug='lerivo-a1'`); n != 5 {
		t.Fatalf("lessons after re-import = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM exercises WHERE lesson_slug IN ('l-a1-say-hello','l-a1-write-my-day','l-a1-order-food')`); n != 7 {
		t.Fatalf("exercises after re-import = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM curriculum_imports WHERE level='A1'`); n != 2 {
		t.Fatalf("import records after re-import = %d", n)
	}
	// Seed starter course is archived out of the learner catalog
	// (rows kept, nothing deleted) and a later Seed() — every
	// deploy runs it — does not resurrect it.
	if n := count(t, pool, `SELECT COUNT(*) FROM courses
		WHERE slug='english-a1-foundations' AND status='archived'`); n != 1 {
		t.Fatalf("seed course archived rows = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM lessons
		WHERE course_slug='english-a1-foundations' AND status='archived'`); n != 7 {
		t.Fatalf("seed lessons archived = %d", n)
	}
	if err := store.Seed(ctx, pool); err != nil {
		t.Fatal(err)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM courses
		WHERE slug='english-a1-foundations' AND status='published'`); n != 0 {
		t.Fatalf("seed course resurrected by Seed(): %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM lessons
		WHERE course_slug='english-a1-foundations' AND status='published'`); n != 0 {
		t.Fatalf("seed lessons resurrected by Seed(): %d", n)
	}
}

// Importing another level first must not empty the A1 catalog, and
// an A1 file reusing the seed slug takes the course over instead
// of archiving it.
func TestSeedArchiveOnlyOnRealA1Import(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()

	b2 := validDoc()
	b2.Level = "B2"
	b2.Course.Slug = "lerivo-b2"
	for mi := range b2.Modules {
		b2.Modules[mi].Slug += "-b2"
		for li := range b2.Modules[mi].Lessons {
			b2.Modules[mi].Lessons[li].Slug += "-b2"
		}
	}
	result, err := Import(ctx, pool, b2, "", "B2.json")
	if err != nil {
		t.Fatal(err)
	}
	if result.ArchivedSeedCourse || result.ArchivedSeedLessons != 0 {
		t.Fatalf("B2 import archived seed: %+v", result)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM courses
		WHERE slug='english-a1-foundations' AND status='published'`); n != 1 {
		t.Fatalf("seed course after B2 import = %d", n)
	}

	takeover := validDoc()
	takeover.Course.Slug = SeedCourseSlug
	result, err = Import(ctx, pool, takeover, "", "A1.json")
	if err != nil {
		t.Fatal(err)
	}
	if result.ArchivedSeedCourse {
		t.Fatalf("seed-slug takeover archived itself: %+v", result)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM courses
		WHERE slug='english-a1-foundations' AND status='published'`); n != 1 {
		t.Fatalf("taken-over seed course = %d", n)
	}
}

func TestImportUpdateRetiresRemovedContent(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	if _, err := Import(ctx, pool, validDoc(), "", "A1.json"); err != nil {
		t.Fatal(err)
	}
	// v2: retitle course, drop the food lesson + its module, drop
	// one question, one pronunciation phrase, one assessment item.
	doc := validDoc()
	doc.Course.Title = "English A1 (revised)"
	doc.Modules[1].Lessons = doc.Modules[1].Lessons[1:] // drop food, keep numbers
	doc.Modules[0].Lessons[0].Questions = doc.Modules[0].Lessons[0].Questions[:3]
	doc.Pronunciation = doc.Pronunciation[:5]
	doc.Assessment.Questions = doc.Assessment.Questions[:10]
	result, err := Import(ctx, pool, doc, "", "A1.json")
	if err != nil {
		t.Fatal(err)
	}
	if result.ArchivedLessons != 1 || result.RemovedModules != 0 ||
		result.ArchivedPronunciation != 1 || result.ArchivedAssessmentQuestions != 1 {
		t.Fatalf("retired = %+v", result)
	}
	// Item 20: changed content is a new version; v1 stays archived
	// and untouched, v2 is the only published row.
	if result.Version != 2 {
		t.Fatalf("version = %d, want 2", result.Version)
	}
	var title string
	if err := pool.QueryRow(ctx, `SELECT title FROM courses
		WHERE slug='lerivo-a1' AND status='published'`).
		Scan(&title); err != nil || title != "English A1 (revised)" {
		t.Fatalf("course title = %q err=%v", title, err)
	}
	if err := pool.QueryRow(ctx, `SELECT title FROM courses
		WHERE slug='lerivo-a1' AND version=1 AND status='archived'`).
		Scan(&title); err != nil || title != "English A1" {
		t.Fatalf("v1 course title mutated: %q err=%v", title, err)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM lessons
		WHERE slug='l-a1-order-food' AND status='archived'`); n != 1 {
		t.Fatalf("food lesson not archived: %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM modules
		WHERE slug='m-a1-everyday' AND status='published'`); n != 1 {
		t.Fatalf("module with remaining lesson removed: %d", n)
	}
	// Dropped question: gone from the published lesson version,
	// retained untouched on v1 for pinned attempts/history.
	if n := count(t, pool, `SELECT COUNT(*) FROM exercises
		WHERE slug='l-a1-say-hello-q4' AND lesson_version=2`); n != 0 {
		t.Fatalf("stale exercise serves on v2: %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM exercises
		WHERE slug='l-a1-say-hello-q4' AND lesson_version=1`); n != 1 {
		t.Fatalf("v1 exercise deleted: %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM lesson_blocks
		WHERE slug='l-a1-say-hello-q4-block' AND lesson_version=2`); n != 0 {
		t.Fatalf("stale question block serves on v2: %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM pronunciation_phrases
		WHERE slug='p-a1-6' AND status='archived'`); n != 1 {
		t.Fatalf("stale pronunciation not archived: %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM assessment_questions
		WHERE slug='aq-a1-11' AND status='archived'`); n != 1 {
		t.Fatalf("stale assessment question not archived: %d", n)
	}
	// Vocabulary is versioned like everything else: 10 published
	// (v2) + 10 archived (v1), nothing deleted.
	if n := count(t, pool, `SELECT COUNT(*) FROM vocabulary_items
		WHERE id LIKE 'v-a1-%' AND status='published'`); n != 10 {
		t.Fatalf("published vocabulary = %d", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM vocabulary_items WHERE id LIKE 'v-a1-%'`); n != 20 {
		t.Fatalf("vocabulary history = %d, want 20", n)
	}
}

func TestImportRejectsInvalidDocument(t *testing.T) {
	pool := testPool(t)
	doc := validDoc()
	doc.Modules[0].Lessons[0].Body = ""
	_, err := Import(context.Background(), pool, doc, "", "A1.json")
	var verr *ValidationError
	if !errors.As(err, &verr) || len(verr.Issues) == 0 {
		t.Fatalf("err = %v, want ValidationError", err)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM courses WHERE slug='lerivo-a1'`); n != 0 {
		t.Fatalf("invalid import wrote %d course rows", n)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM curriculum_imports`); n != 0 {
		t.Fatalf("invalid import recorded %d rows", n)
	}
}

func TestStatusJoinsFileDatabaseAndLastImport(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	dir := t.TempDir()

	levels, err := Status(ctx, pool, dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(levels) != 5 {
		t.Fatalf("levels = %d", len(levels))
	}
	a1 := levels[0]
	if a1.Level != "A1" || a1.File.Exists || a1.InSync || a1.LastImport != nil {
		t.Fatalf("empty A1 status = %+v", a1)
	}
	// Seed A1 content is visible as database state, honestly.
	if a1.Database.Lessons != 7 || len(a1.Database.CourseSlugs) != 1 ||
		a1.Database.CourseSlugs[0] != "english-a1-foundations" {
		t.Fatalf("seed database status = %+v", a1.Database)
	}

	doc := validDoc()
	raw := []byte(mustJSON(t, doc))
	if err := os.WriteFile(dir+"/A1.json", raw, 0o644); err != nil {
		t.Fatal(err)
	}
	levels, err = Status(ctx, pool, dir)
	if err != nil {
		t.Fatal(err)
	}
	a1 = levels[0]
	if !a1.File.Exists || !a1.File.Valid || a1.File.Counts == nil ||
		a1.File.Counts.Lessons != 5 || a1.InSync {
		t.Fatalf("file-only A1 status = %+v", a1)
	}
	if _, err := Import(ctx, pool, doc, "", "A1.json"); err != nil {
		t.Fatal(err)
	}
	levels, err = Status(ctx, pool, dir)
	if err != nil {
		t.Fatal(err)
	}
	a1 = levels[0]
	if !a1.InSync || a1.LastImport == nil || a1.LastImport.ContentHash != doc.Hash() {
		t.Fatalf("imported A1 status = %+v", a1)
	}
	if !a1.Database.AssessmentTypeReady || a1.Database.AssessmentQuestions != 11 ||
		a1.Database.Pronunciation < 6 || a1.Database.Vocabulary < 10 {
		t.Fatalf("database status after import = %+v", a1.Database)
	}
	// After import the seed course is gone from learner reach:
	// only the authored course/lessons remain in database status.
	if len(a1.Database.CourseSlugs) != 1 || a1.Database.CourseSlugs[0] != "lerivo-a1" ||
		a1.Database.Lessons != 5 {
		t.Fatalf("database status still serves seed: %+v", a1.Database)
	}
	// Editing the file after import breaks sync (hash differs).
	doc.Course.Title = "Changed after import"
	if err := os.WriteFile(dir+"/A1.json", []byte(mustJSON(t, doc)), 0o644); err != nil {
		t.Fatal(err)
	}
	levels, err = Status(ctx, pool, dir)
	if err != nil {
		t.Fatal(err)
	}
	if levels[0].InSync {
		t.Fatal("edited file still reported in sync")
	}
}

func mustJSON(t *testing.T, doc *Document) string {
	t.Helper()
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestImportRejectsCrossLevelSlugHijack(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	if _, err := Import(ctx, pool, validDoc(), "", "A1.json"); err != nil {
		t.Fatal(err)
	}
	// Same course slug at another level: refused, nothing moved.
	other := validDoc()
	other.Level = "A2"
	if _, err := Import(ctx, pool, other, "", "A2.json"); err == nil {
		t.Fatal("cross-level course slug hijack accepted")
	}
	// Fresh course slug but an A1 lesson slug: refused.
	other.Course.Slug = "lerivo-a2"
	other.Modules[0].Slug = "m-a2-start"
	other.Modules[1].Slug = "m-a2-everyday"
	if _, err := Import(ctx, pool, other, "", "A2.json"); err == nil {
		t.Fatal("cross-level lesson slug hijack accepted")
	}
	var level string
	if err := pool.QueryRow(ctx, `SELECT level FROM courses WHERE slug='lerivo-a1'`).
		Scan(&level); err != nil || level != "A1" {
		t.Fatalf("A1 course level = %q err=%v", level, err)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM curriculum_imports WHERE level='A2'`); n != 0 {
		t.Fatalf("rejected A2 imports recorded %d rows", n)
	}
}
