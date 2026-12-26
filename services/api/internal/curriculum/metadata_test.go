package curriculum

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Course metadata + lesson vocabulary: authored values win,
// derivation fills the rest, and the shipped level files carry
// both for every course/lesson.
func TestCourseMetadataDerivation(t *testing.T) {
	doc := validDoc()
	if topics := courseTopics(doc); len(topics) != 2 || topics[0] != "Hello" {
		t.Fatalf("derived topics = %v, want module titles", topics)
	}
	if outcome := courseOutcome(doc); outcome != "Start here." {
		t.Fatalf("derived outcome = %q", outcome)
	}
	if prereq := coursePrerequisites(doc); !strings.Contains(prereq, "starting level") {
		t.Fatalf("A1 prerequisites = %q", prereq)
	}
	doc.Level = "B1"
	if prereq := coursePrerequisites(doc); !strings.Contains(prereq, "A2") {
		t.Fatalf("B1 prerequisites = %q, want A2 chain", prereq)
	}
	doc.Course.Outcome = "Authored outcome."
	doc.Course.Topics = []string{"Travel", "travel", " Work "}
	doc.Course.Prerequisites = "Authored prereq."
	if courseOutcome(doc) != "Authored outcome." ||
		coursePrerequisites(doc) != "Authored prereq." {
		t.Fatal("authored metadata must win over derivation")
	}
	if topics := courseTopics(doc); len(topics) != 2 || topics[1] != "Work" {
		t.Fatalf("authored topics deduped/trimmed = %v", topics)
	}
}

func TestLessonVocabularyIDs(t *testing.T) {
	doc := validDoc()
	// Derived: "polite" appears in lesson 1 body ("politely" must
	// NOT match on a word boundary; the assessment does not count).
	lesson := doc.Modules[0].Lessons[0]
	ids := lessonVocabularyIDs(doc, lesson)
	for _, id := range ids {
		if id == "v-a1-polite" {
			t.Fatalf("derived ids %v matched 'politely' as 'polite'", ids)
		}
	}
	// Authored words resolve to importer ids, deduped.
	lesson.Vocabulary = []string{"polite", "ice cream", "Polite"}
	ids = lessonVocabularyIDs(doc, lesson)
	if len(ids) != 2 || ids[0] != "v-a1-polite" || ids[1] != "v-a1-ice-cream" {
		t.Fatalf("authored ids = %v", ids)
	}
	// Unknown authored word is a validation issue, not a silent drop.
	lesson.Vocabulary = []string{"not-a-word"}
	doc.Modules[0].Lessons[0] = lesson
	found := false
	for _, issue := range Validate(doc) {
		if strings.Contains(issue.Path, "vocabulary") {
			found = true
		}
	}
	if !found {
		t.Fatal("unknown lesson vocabulary word must fail validation")
	}
}

func TestImportWritesMetadataAndVocabularyIDs(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	doc := validDoc()
	doc.Course.Outcome = "Greet and order politely."
	doc.Course.Topics = []string{"Greetings", "Food"}
	doc.Course.Prerequisites = "None."
	doc.Modules[0].Lessons[0].Vocabulary = []string{"polite", "ice cream"}
	if _, err := Import(ctx, pool, doc, "", "A1.json"); err != nil {
		t.Fatal(err)
	}
	var outcome, prereq, topics string
	if err := pool.QueryRow(ctx, `SELECT outcome,prerequisites,topics::text
		FROM courses WHERE slug='lerivo-a1'`).Scan(&outcome, &prereq, &topics); err != nil {
		t.Fatal(err)
	}
	if outcome != "Greet and order politely." || prereq != "None." ||
		!strings.Contains(topics, "Greetings") {
		t.Fatalf("course metadata = %q %q %q", outcome, prereq, topics)
	}
	var vocabIDs string
	if err := pool.QueryRow(ctx, `SELECT vocabulary_ids::text FROM lessons
		WHERE slug='l-a1-say-hello'`).Scan(&vocabIDs); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(vocabIDs, "v-a1-polite") ||
		!strings.Contains(vocabIDs, "v-a1-ice-cream") {
		t.Fatalf("lesson vocabulary_ids = %s", vocabIDs)
	}
}

// The shipped curriculum files: every course carries metadata and
// every lesson lists vocabulary from its own level.
func TestShippedCurriculumMetadata(t *testing.T) {
	dir := filepath.Join("..", "..", "..", "..", "content", "curriculum")
	if _, err := os.Stat(dir); err != nil {
		t.Skipf("content dir not present: %v", err)
	}
	for _, level := range Levels {
		doc, _, issues, err := LoadFile(dir, level)
		if err != nil {
			t.Fatalf("%s: %v", level, err)
		}
		if doc == nil || len(issues) > 0 {
			t.Fatalf("%s parse issues: %v", level, issues)
		}
		if issues := Validate(doc); len(issues) > 0 {
			t.Fatalf("%s validation issues: %v", level, issues[:1])
		}
		if doc.Course.Outcome == "" || len(doc.Course.Topics) == 0 ||
			doc.Course.Prerequisites == "" {
			t.Fatalf("%s course metadata incomplete: %+v", level, doc.Course)
		}
		covered := map[string]bool{}
		for _, mod := range doc.Modules {
			for _, lesson := range mod.Lessons {
				if len(lesson.Vocabulary) == 0 {
					t.Fatalf("%s lesson %s has no vocabulary", level, lesson.Slug)
				}
				for _, word := range lesson.Vocabulary {
					covered[strings.ToLower(word)] = true
				}
			}
		}
		if len(covered) != len(doc.Vocabulary) {
			t.Fatalf("%s vocabulary covered %d/%d by lessons",
				level, len(covered), len(doc.Vocabulary))
		}
	}
}
