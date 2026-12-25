package curriculum

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func intPtr(n int) *int { return &n }

// validDoc is a minimal but complete authored level used across
// validator and importer tests.
func validDoc() *Document {
	doc := &Document{
		Level:  "A1",
		Course: Course{Slug: "lerivo-a1", Title: "English A1", Description: "Start here."},
		Modules: []Module{
			{Slug: "m-a1-start", Title: "Hello", Lessons: []Lesson{
				{Slug: "l-a1-say-hello", Title: "Greetings", Kind: "grammar", Skill: "grammar",
					Body: "Greet people politely.\nSay Good morning before noon.",
					Questions: []Question{
						{Prompt: "Best morning greeting?", Options: []string{"Good morning!", "Good night!", "See you!"},
							CorrectIndex: intPtr(0), Explanation: "Morning = Good morning."},
						{Prompt: "___ name is Sari.", Options: []string{"Me", "My", "I"},
							CorrectIndex: intPtr(1), Explanation: "Possessive: My."},
					}},
				{Slug: "l-a1-write-my-day", Title: "Write about your day", Kind: "writing", Skill: "writing",
					Body: "Write 40-60 words about your day."},
			}},
			{Slug: "m-a1-everyday", Title: "Daily life", Lessons: []Lesson{
				{Slug: "l-a1-order-food", Title: "Food", Kind: "speaking", Skill: "speaking",
					Body: "Order food politely.\nCould I have a coffee, please?",
					Questions: []Question{
						{Prompt: "___ I have a coffee?", Options: []string{"Could", "Am", "Is"},
							CorrectIndex: intPtr(0), Explanation: "Polite request: Could."},
					}},
			}},
		},
		Vocabulary: []Vocabulary{
			{Word: "polite", Phonetic: "/pəˈlaɪt/", MeaningID: "sopan", Example: "It is polite to say thank you."},
			{Word: "ice cream", Phonetic: "/aɪs kriːm/", MeaningID: "es krim", Example: "I like ice cream."},
		},
		Pronunciation: []Pronunciation{
			{Phrase: "Could I have a coffee, please?", Focus: "Polite request intonation"},
			{Phrase: "Thank you very much.", Focus: "th sound in thank"},
		},
		Assessment: Assessment{
			Title: "A1 final check",
			Questions: []AssessmentQuestion{
				{Prompt: "She ___ a teacher.", Options: []string{"is", "am", "are"},
					CorrectIndex: intPtr(0), Explanation: "Use is with she.", Skill: "grammar"},
				{Prompt: "\"Polite\" means…", Options: []string{"rude", "respectful", "quiet"},
					CorrectIndex: intPtr(1), Explanation: "Polite = respectful.", Skill: "vocabulary"},
			},
		},
	}
	// Pad to the validator minimums for a whole level (audit 48
	// K-10c): 4 lessons, >=3 questions per non-writing lesson,
	// 10 vocabulary, 6 pronunciation, 11 assessment questions.
	q := func(n int) Question {
		return Question{Prompt: fmt.Sprintf("Pad question %d?", n),
			Options: []string{"yes", "no", "maybe"}, CorrectIndex: intPtr(0),
			Explanation: "Pad."}
	}
	doc.Modules[0].Lessons[0].Questions = append(doc.Modules[0].Lessons[0].Questions, q(1), q(2))
	doc.Modules[1].Lessons[0].Questions = append(doc.Modules[1].Lessons[0].Questions, q(3), q(4))
	doc.Modules[1].Lessons = append(doc.Modules[1].Lessons, Lesson{
		Slug: "l-a1-counting", Title: "Numbers", Kind: "vocabulary", Skill: "vocabulary",
		Body:      "Count to ten.\nOne, two, three.",
		Questions: []Question{q(5), q(6), q(7)},
	})
	doc.Modules[1].Lessons = append(doc.Modules[1].Lessons, Lesson{
		Slug: "l-a1-write-family", Title: "Write family", Kind: "writing", Skill: "writing",
		Body: "Write about your family.\nUse simple sentences.",
	})
	for i := 3; i <= 10; i++ {
		doc.Vocabulary = append(doc.Vocabulary, Vocabulary{
			Word: fmt.Sprintf("padword%d", i), Phonetic: "/pæd/",
			MeaningID: "pengisi", Example: fmt.Sprintf("Padword%d here.", i)})
	}
	for i := 3; i <= 6; i++ {
		doc.Pronunciation = append(doc.Pronunciation, Pronunciation{
			Phrase: fmt.Sprintf("Pad phrase number %d.", i), Focus: "pad"})
	}
	for i := 3; i <= 11; i++ {
		doc.Assessment.Questions = append(doc.Assessment.Questions, AssessmentQuestion{
			Prompt:  fmt.Sprintf("Pad assessment %d?", i),
			Options: []string{"yes", "no", "maybe"}, CorrectIndex: intPtr(0),
			Explanation: "Pad.", Skill: "grammar"})
	}
	return doc
}

func TestValidateAcceptsCompleteDocument(t *testing.T) {
	doc := validDoc()
	if issues := Validate(doc); len(issues) != 0 {
		t.Fatalf("valid doc rejected: %+v", issues)
	}
	counts := doc.Counts()
	want := Counts{Modules: 2, Lessons: 5, Questions: 10, Vocabulary: 10,
		Pronunciation: 6, AssessmentQuestions: 11}
	if counts != want {
		t.Fatalf("counts = %+v, want %+v", counts, want)
	}
	// Hash is stable across a JSON round-trip (canonical form).
	raw, _ := json.Marshal(doc)
	parsed, issues := Parse(raw)
	if len(issues) != 0 || parsed.Hash() != doc.Hash() {
		t.Fatalf("round-trip hash differs: issues=%v", issues)
	}
}

func TestValidateRejects(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(*Document)
		path   string
	}{
		{"level C2", func(d *Document) { d.Level = "C2" }, "level"},
		{"level lowercase", func(d *Document) { d.Level = "a1" }, "level"},
		{"course slug empty", func(d *Document) { d.Course.Slug = "" }, "course.slug"},
		{"course slug uppercase", func(d *Document) { d.Course.Slug = "Lerivo-A1" }, "course.slug"},
		{"course title empty", func(d *Document) { d.Course.Title = "  " }, "course.title"},
		{"course description empty", func(d *Document) { d.Course.Description = "" }, "course.description"},
		{"no modules", func(d *Document) { d.Modules = nil }, "modules"},
		{"module without lessons", func(d *Document) { d.Modules[0].Lessons = nil }, "modules[0].lessons"},
		{"duplicate module slug", func(d *Document) { d.Modules[1].Slug = d.Modules[0].Slug }, "modules[1].slug"},
		{"duplicate lesson slug", func(d *Document) {
			d.Modules[1].Lessons[0].Slug = d.Modules[0].Lessons[0].Slug
		}, "modules[1].lessons[0].slug"},
		{"lesson slug equals module slug", func(d *Document) {
			d.Modules[0].Lessons[0].Slug = d.Modules[0].Slug
		}, "modules[0].lessons[0].slug"},
		{"derived slug collision", func(d *Document) {
			d.Modules[1].Lessons[0].Slug = "l-a1-say-hello-q1"
		}, "modules[0].lessons[0].slug"},
		{"bad kind", func(d *Document) { d.Modules[0].Lessons[0].Kind = "quiz" }, "modules[0].lessons[0].kind"},
		{"bad skill", func(d *Document) { d.Modules[0].Lessons[0].Skill = "pronunciation" }, "modules[0].lessons[0].skill"},
		{"empty body", func(d *Document) { d.Modules[0].Lessons[0].Body = " \n " }, "modules[0].lessons[0].body"},
		{"objective line too long", func(d *Document) {
			d.Modules[0].Lessons[0].Body = strings.Repeat("word ", 40) + "\nMaterial."
		}, "modules[0].lessons[0].body"},
		{"no questions non-writing", func(d *Document) {
			d.Modules[0].Lessons[0].Questions = nil
		}, "modules[0].lessons[0].questions"},
		{"two options", func(d *Document) {
			d.Modules[0].Lessons[0].Questions[0].Options = []string{"a", "b"}
			d.Modules[0].Lessons[0].Questions[0].CorrectIndex = intPtr(0)
		}, "modules[0].lessons[0].questions[0].options"},
		{"duplicate options case-insensitive", func(d *Document) {
			d.Modules[0].Lessons[0].Questions[0].Options = []string{"Yes", "yes", "No"}
		}, "modules[0].lessons[0].questions[0].options[1]"},
		{"empty option", func(d *Document) {
			d.Modules[0].Lessons[0].Questions[0].Options[2] = " "
		}, "modules[0].lessons[0].questions[0].options[2]"},
		{"correctIndex missing", func(d *Document) {
			d.Modules[0].Lessons[0].Questions[0].CorrectIndex = nil
		}, "modules[0].lessons[0].questions[0].correctIndex"},
		{"correctIndex too large", func(d *Document) {
			d.Modules[0].Lessons[0].Questions[0].CorrectIndex = intPtr(3)
		}, "modules[0].lessons[0].questions[0].correctIndex"},
		{"correctIndex negative", func(d *Document) {
			d.Modules[0].Lessons[0].Questions[0].CorrectIndex = intPtr(-1)
		}, "modules[0].lessons[0].questions[0].correctIndex"},
		{"empty prompt", func(d *Document) {
			d.Modules[0].Lessons[0].Questions[0].Prompt = ""
		}, "modules[0].lessons[0].questions[0].prompt"},
		{"empty explanation", func(d *Document) {
			d.Assessment.Questions[0].Explanation = ""
		}, "assessment.questions[0].explanation"},
		{"no vocabulary", func(d *Document) { d.Vocabulary = nil }, "vocabulary"},
		{"vocabulary missing meaning", func(d *Document) { d.Vocabulary[0].MeaningID = "" }, "vocabulary[0].meaning_id"},
		{"vocabulary missing phonetic", func(d *Document) { d.Vocabulary[0].Phonetic = "" }, "vocabulary[0].phonetic"},
		{"duplicate word", func(d *Document) { d.Vocabulary[1].Word = "Polite" }, "vocabulary[1].word"},
		{"no pronunciation", func(d *Document) { d.Pronunciation = nil }, "pronunciation"},
		{"pronunciation missing focus", func(d *Document) { d.Pronunciation[0].Focus = "" }, "pronunciation[0].focus"},
		{"duplicate phrase", func(d *Document) {
			d.Pronunciation[1].Phrase = strings.ToLower(d.Pronunciation[0].Phrase)
		}, "pronunciation[1].phrase"},
		{"assessment title empty", func(d *Document) { d.Assessment.Title = "" }, "assessment.title"},
		{"assessment no questions", func(d *Document) { d.Assessment.Questions = nil }, "assessment.questions"},
		{"assessment bad skill", func(d *Document) { d.Assessment.Questions[0].Skill = "pronunciation" }, "assessment.questions[0].skill"},
		{"assessment correctIndex out of range", func(d *Document) {
			d.Assessment.Questions[1].CorrectIndex = intPtr(9)
		}, "assessment.questions[1].correctIndex"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			doc := validDoc()
			tc.mutate(doc)
			issues := Validate(doc)
			for _, issue := range issues {
				if issue.Path == tc.path {
					return
				}
			}
			t.Fatalf("no issue at %s; got %+v", tc.path, issues)
		})
	}
}

func TestParseStrict(t *testing.T) {
	if _, issues := Parse([]byte(`{"level":"A1","bogus":1}`)); len(issues) != 1 {
		t.Fatalf("unknown field not rejected: %+v", issues)
	}
	if _, issues := Parse([]byte(`{"level":`)); len(issues) != 1 {
		t.Fatalf("broken JSON not rejected: %+v", issues)
	}
	if _, issues := Parse([]byte(`{} {}`)); len(issues) != 1 {
		t.Fatalf("two objects not rejected: %+v", issues)
	}
	// correctIndex absent in JSON must not silently become 0.
	raw := []byte(`{"level":"A1","course":{"slug":"c","title":"t","description":"d"},
		"modules":[{"slug":"m","title":"M","lessons":[{"slug":"l","title":"L","kind":"grammar",
		"skill":"grammar","body":"Body text.","questions":[{"prompt":"p?",
		"options":["a","b","c"],"explanation":"e"}]}]}],
		"vocabulary":[{"word":"w","phonetic":"/w/","meaning_id":"m","example":"e"}],
		"pronunciation":[{"phrase":"p","focus":"f"}],
		"assessment":{"title":"A","questions":[{"prompt":"p?","options":["a","b","c"],
		"correctIndex":2,"explanation":"e","skill":"grammar"}]}}`)
	doc, issues := Parse(raw)
	if len(issues) != 0 {
		t.Fatalf("parse issues: %+v", issues)
	}
	found := false
	for _, issue := range Validate(doc) {
		if strings.HasSuffix(issue.Path, "correctIndex") {
			found = true
		}
	}
	if !found {
		t.Fatal("missing correctIndex not flagged")
	}
}

func TestLoadFileSpellingsAndLevelMismatch(t *testing.T) {
	dir := t.TempDir()
	raw, _ := json.Marshal(validDoc())
	if err := os.WriteFile(filepath.Join(dir, "a1.json"), raw, 0o644); err != nil {
		t.Fatal(err)
	}
	doc, name, issues, err := LoadFile(dir, "A1")
	if err != nil || doc == nil || name != "a1.json" || len(issues) != 0 {
		t.Fatalf("lowercase load: doc=%v name=%q issues=%v err=%v", doc != nil, name, issues, err)
	}
	if _, _, _, err := LoadFile(dir, "B2"); err != ErrFileNotFound {
		t.Fatalf("missing level err = %v", err)
	}
	// A2 content in the A1 file is an issue, never a silent import.
	other := validDoc()
	other.Level = "A2"
	raw, _ = json.Marshal(other)
	if err := os.WriteFile(filepath.Join(dir, "A1.json"), raw, 0o644); err != nil {
		t.Fatal(err)
	}
	_, name, issues, err = LoadFile(dir, "A1")
	if err != nil || name != "A1.json" || len(issues) != 1 || issues[0].Path != "level" {
		t.Fatalf("mismatch: name=%q issues=%+v err=%v", name, issues, err)
	}
}

func TestSlugifyAndNormalizeLevel(t *testing.T) {
	if got := Slugify("Ice Cream!"); got != "ice-cream" {
		t.Fatalf("Slugify = %q", got)
	}
	if got := Slugify("!!!"); got != "" {
		t.Fatalf("Slugify punctuation = %q", got)
	}
	if NormalizeLevel(" b2 ") != "B2" || NormalizeLevel("C2") != "" || NormalizeLevel("") != "" {
		t.Fatal("NormalizeLevel wrong")
	}
	if AssessmentTypeSlug("B1") != "level-b1" {
		t.Fatal("AssessmentTypeSlug wrong")
	}
}

// Audit 48 K-10b/c: slugify collisions and stub-sized levels are
// rejected.
func TestValidateSlugifyCollisionAndMinimums(t *testing.T) {
	doc := validDoc()
	doc.Vocabulary[2].Word = "ice-cream" // collides with "ice cream" at [1]
	found := false
	for _, issue := range Validate(doc) {
		if issue.Path == "vocabulary[2].word" && strings.Contains(issue.Message, "slugify") {
			found = true
		}
	}
	if !found {
		t.Fatalf("kolisi slugify tidak ditolak: %+v", Validate(doc))
	}
	stub := validDoc()
	stub.Modules = stub.Modules[:1]
	stub.Vocabulary = stub.Vocabulary[:1]
	stub.Pronunciation = stub.Pronunciation[:1]
	stub.Assessment.Questions = stub.Assessment.Questions[:1]
	paths := map[string]bool{}
	for _, issue := range Validate(stub) {
		paths[issue.Path] = true
	}
	for _, want := range []string{"modules", "vocabulary", "pronunciation", "assessment.questions"} {
		if !paths[want] {
			t.Fatalf("minimum %s tidak ditegakkan: %+v", want, Validate(stub))
		}
	}
}
