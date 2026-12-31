package curriculum

import (
	"context"
	"strings"
	"testing"
)

// SECURITY_GATE item 20 (docs/bmad/82): published curriculum content
// is versioned and immutable. A changed import writes a new version
// and archives the old one untouched; direct UPDATE/DELETE of
// content rows is rejected by the database trigger; same-hash
// re-import stays on the same version; reverting to older content
// is a new version, never a resurrection mutation.
func TestSecurityGate20PublishedContentVersionedImmutable(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()

	v1, err := Import(ctx, pool, validDoc(), "", "A1.json")
	if err != nil {
		t.Fatal(err)
	}
	if v1.Version != 1 {
		t.Fatalf("first import version = %d, want 1", v1.Version)
	}

	// Direct mutation of published content must be rejected on
	// every content table, including the answer key itself.
	mutations := []string{
		`UPDATE courses SET title='hacked' WHERE slug='lerivo-a1'`,
		`UPDATE modules SET title='hacked' WHERE slug='m-a1-start'`,
		`UPDATE lessons SET title='hacked' WHERE slug='l-a1-say-hello'`,
		`UPDATE lesson_blocks SET body='hacked' WHERE slug='l-a1-say-hello-body'`,
		`UPDATE exercises SET correct_index=2 WHERE slug='l-a1-say-hello-q1'`,
		`UPDATE exercises SET explanation='hacked' WHERE slug='l-a1-say-hello-q1'`,
		`UPDATE vocabulary_items SET translation_id='hacked' WHERE id='v-a1-polite'`,
		`UPDATE pronunciation_phrases SET phrase='hacked' WHERE slug='p-a1-1'`,
		`UPDATE assessment_types SET title='hacked' WHERE slug='level-a1'`,
		`UPDATE assessment_questions SET correct_index=2 WHERE slug='aq-a1-1'`,
		`DELETE FROM lessons WHERE slug='l-a1-say-hello'`,
		`DELETE FROM exercises WHERE slug='l-a1-say-hello-q1'`,
		`DELETE FROM assessment_questions WHERE slug='aq-a1-1'`,
		`UPDATE curriculum_imports SET content_hash='hacked' WHERE level='A1'`,
		`DELETE FROM curriculum_imports WHERE level='A1'`,
	}
	for _, sql := range mutations {
		if _, err := pool.Exec(ctx, sql); err == nil {
			t.Fatalf("mutation not rejected: %s", sql)
		} else if !strings.Contains(err.Error(), "immutable") &&
			!strings.Contains(err.Error(), "append-only") {
			t.Fatalf("mutation rejected for wrong reason (%s): %v", sql, err)
		}
	}
	// Status-only and operational-flag changes stay allowed.
	if _, err := pool.Exec(ctx,
		`UPDATE lessons SET pro_only=true WHERE slug='l-a1-say-hello'`); err != nil {
		t.Fatalf("pro_only flag update rejected: %v", err)
	}

	// Changed content: new version, old version byte-identical.
	doc := validDoc()
	doc.Modules[0].Lessons[0].Title = "Greetings (revised)"
	doc.Modules[0].Lessons[0].Questions[0].CorrectIndex = intPtr(2)
	doc.Modules[0].Lessons[0].Questions[0].Explanation = "Sentinel explanation v2."
	doc.Assessment.Questions[0].CorrectIndex = intPtr(1)
	doc.Vocabulary[0].MeaningID = "sopan sekali"
	v2, err := Import(ctx, pool, doc, "", "A1.json")
	if err != nil {
		t.Fatal(err)
	}
	if v2.Version != 2 {
		t.Fatalf("changed import version = %d, want 2", v2.Version)
	}
	var correct int
	var explanation string
	if err := pool.QueryRow(ctx, `SELECT correct_index,explanation FROM exercises
		WHERE slug='l-a1-say-hello-q1' AND version=1`).
		Scan(&correct, &explanation); err != nil ||
		correct != 0 || explanation != "Morning = Good morning." {
		t.Fatalf("v1 exercise mutated: %d %q err=%v", correct, explanation, err)
	}
	if err := pool.QueryRow(ctx, `SELECT correct_index,explanation FROM exercises
		WHERE slug='l-a1-say-hello-q1' AND version=2`).
		Scan(&correct, &explanation); err != nil ||
		correct != 2 || explanation != "Sentinel explanation v2." {
		t.Fatalf("v2 exercise = %d %q err=%v", correct, explanation, err)
	}
	// pro_only survives into the new version (operational flag).
	var proOnly bool
	if err := pool.QueryRow(ctx, `SELECT pro_only FROM lessons
		WHERE slug='l-a1-say-hello' AND version=2`).Scan(&proOnly); err != nil || !proOnly {
		t.Fatalf("v2 lesson pro_only = %v err=%v", proOnly, err)
	}
	// Exactly one published row per slug on every versioned table.
	for _, table := range []string{
		"courses", "modules", "lessons", "vocabulary_items",
		"pronunciation_phrases", "assessment_types", "assessment_questions",
	} {
		key := "slug"
		if table == "vocabulary_items" {
			key = "id"
		}
		if n := count(t, pool, `SELECT COUNT(*) FROM (
			SELECT `+key+` FROM `+table+` WHERE status='published'
			GROUP BY `+key+` HAVING COUNT(*) > 1) dup`); n != 0 {
			t.Fatalf("%s has %d slugs with >1 published version", table, n)
		}
	}
	// Snapshot of the published document is stored with its version.
	var snapshot string
	if err := pool.QueryRow(ctx, `SELECT document::text FROM curriculum_imports
		WHERE level='A1' AND version=2 ORDER BY imported_at DESC LIMIT 1`).
		Scan(&snapshot); err != nil ||
		!strings.Contains(snapshot, "Sentinel explanation v2.") {
		t.Fatalf("v2 snapshot missing sentinel: err=%v", err)
	}

	// Same-hash re-import: same version, no v3 rows anywhere.
	again, err := Import(ctx, pool, doc, "", "A1.json")
	if err != nil {
		t.Fatal(err)
	}
	if again.Version != 2 {
		t.Fatalf("same-hash re-import version = %d, want 2", again.Version)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM lessons WHERE version=3`); n != 0 {
		t.Fatalf("same-hash re-import created v3 lessons: %d", n)
	}

	// Reverting to the v1 document is a new version (v3) serving
	// the old content; v1/v2 history stays archived and intact.
	v3, err := Import(ctx, pool, validDoc(), "", "A1.json")
	if err != nil {
		t.Fatal(err)
	}
	if v3.Version != 3 {
		t.Fatalf("revert import version = %d, want 3", v3.Version)
	}
	if err := pool.QueryRow(ctx, `SELECT correct_index FROM exercises
		WHERE slug='l-a1-say-hello-q1' AND version=3`).Scan(&correct); err != nil || correct != 0 {
		t.Fatalf("v3 exercise correct = %d err=%v", correct, err)
	}
	if n := count(t, pool, `SELECT COUNT(*) FROM lessons
		WHERE slug='l-a1-say-hello' AND status='published' AND version=3`); n != 1 {
		t.Fatalf("published lesson after revert = %d", n)
	}
}
