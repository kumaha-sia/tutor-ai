package httpapi

import (
	"context"
	"fmt"
	"strings"
	"testing"
)

// SECURITY_GATE item 20 (docs/bmad/82): no learner payload before
// answering may carry the answer key in any form — no correctIndex /
// acceptedAnswers / pairs / explanation fields, and none of the
// stored explanation or accepted-answer strings. Sentinel questions
// of every assessment kind plus the seeded lesson/placement banks
// are probed across catalog, lesson, attempt, assessment, practice
// and export payloads. Post-submit feedback/review is the positive
// control: the key appears there, and only there. The assessment
// attempt also pins question versions: publishing v2 mid-attempt
// must not change grading or review of the active attempt.
func TestSecurityGate20AnswerKeyNeverInLearnerPayloadBeforeSubmit(t *testing.T) {
	_, ts := reset(t)
	ctx := context.Background()
	access, _, _ := register(t, ts, "gate20@example.com")

	// Sentinel assessment bank: one question per kind, unique
	// explanation/accepted strings that must never ship pre-submit.
	if _, err := testPool.Exec(ctx, `INSERT INTO assessment_types
		(slug,title,description,duration_minutes,skills,sort_order,status)
		VALUES('gate20','Gate20','sentinel',10,'["grammar"]',99,'published')`); err != nil {
		t.Fatal(err)
	}
	sentinels := []string{
		"SENTINEL-EXPL-MCQ", "SENTINEL-EXPL-FILL", "sentinelaccepted",
		"SENTINEL-EXPL-MATCH", "SENTINEL-EXPL-LISTEN", "SENTINEL-EXPL-READ",
		"SENTINEL-EXPL-SPEAK", "SENTINEL-EXPL-WRITE", "SENTINEL-V2-EXPL",
	}
	questions := []struct {
		slug, kind, prompt, passage, transcript, options string
		correct                                          any
		accepted, pairs, explanation                     string
	}{
		{"g20-mcq", "multiple-choice", "Pick beta.", "", "", `["alpha","beta","gamma"]`, 1, `[]`, `[]`, "SENTINEL-EXPL-MCQ"},
		{"g20-fill", "fill-in", "Complete the word.", "", "", `[]`, nil, `["sentinelaccepted"]`, `[]`, "SENTINEL-EXPL-FILL"},
		{"g20-match", "matching", "Match them.", "", "", `[]`, nil, `[]`,
			`[{"left":"L1","right":"R-one"},{"left":"L2","right":"R-two"},{"left":"L3","right":"R-three"}]`,
			"SENTINEL-EXPL-MATCH"},
		{"g20-listen", "listening", "Which gate?", "", "Gate nine announcement.", `["Gate nine","Gate four"]`, 0, `[]`, `[]`, "SENTINEL-EXPL-LISTEN"},
		{"g20-read", "reading", "What must members bring?", "Members must bring a towel.", "", `["Cash","A towel","A friend"]`, 1, `[]`, `[]`, "SENTINEL-EXPL-READ"},
		{"g20-speak", "spoken", "Talk about your town.", "", "", `[]`, nil, `[]`, `[]`, "SENTINEL-EXPL-SPEAK"},
		{"g20-write", "writing", "Write a thank-you note.", "", "", `[]`, nil, `[]`, `[]`, "SENTINEL-EXPL-WRITE"},
	}
	for i, q := range questions {
		if _, err := testPool.Exec(ctx, `INSERT INTO assessment_questions
			(slug,version,type_slugs,kind,skill,prompt,passage,transcript,options,
			 correct_index,accepted_answers,pairs,explanation,points,sort_order,status)
			VALUES($1,1,ARRAY['gate20'],$2,'grammar',$3,$4,$5,$6,$7,$8,$9,$10,10,$11,'published')`,
			q.slug, q.kind, q.prompt, q.passage, q.transcript, q.options,
			q.correct, q.accepted, q.pairs, q.explanation, i+1); err != nil {
			t.Fatal(err)
		}
	}
	// Seeded lesson + placement explanations are sentinels too.
	rows, err := testPool.Query(ctx, `SELECT explanation FROM exercises
		UNION SELECT explanation FROM assessment_questions WHERE slug LIKE 'aq%'`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var expl string
		if err := rows.Scan(&expl); err != nil {
			t.Fatal(err)
		}
		if expl != "" {
			sentinels = append(sentinels, expl)
		}
	}
	rows.Close()

	assertNoKey := func(label, raw string) {
		t.Helper()
		for _, field := range []string{
			`"correctIndex"`, `"acceptedAnswers"`, `"explanation"`, `"pairs"`,
			`"correct_index"`, `"accepted_answers"`,
		} {
			if strings.Contains(raw, field) {
				t.Fatalf("%s leaks field %s: %s", label, field, raw)
			}
		}
		for _, sentinel := range sentinels {
			if strings.Contains(raw, sentinel) {
				t.Fatalf("%s leaks sentinel %q: %s", label, sentinel, raw)
			}
		}
	}
	probe := func(label, method, path string, body any, want int) (map[string]any, string) {
		t.Helper()
		code, resp, raw := do(t, ts, method, path, access, body, nil)
		if code != want {
			t.Fatalf("%s: %d want %d: %s", label, code, want, raw)
		}
		assertNoKey(label, raw)
		return resp, raw
	}

	// Catalog + lesson payloads.
	probe("courses", "GET", "/v1/courses", nil, 200)
	probe("course detail", "GET", "/v1/courses/english-a1-foundations", nil, 200)
	probe("lessons", "GET", "/v1/lessons", nil, 200)
	probe("lesson detail", "GET", "/v1/lessons/l-a1-greetings", nil, 200)
	probe("vocabulary", "GET", "/v1/vocabulary", nil, 200)
	probe("pronunciation", "GET", "/v1/pronunciation/phrases", nil, 200)
	probe("adaptive", "GET", "/v1/me/adaptive", nil, 200)
	probe("assessment types", "GET", "/v1/assessments/types", nil, 200)
	probe("assessment results", "GET", "/v1/assessments/results", nil, 200)

	// Lesson attempt: start, partial submit and partial complete
	// must reveal nothing.
	attempt, _ := probe("lesson attempt start", "POST",
		"/v1/lessons/l-a1-greetings/attempts", nil, 201)
	attemptID := attempt["attemptId"].(string)
	probe("lesson partial submit", "POST", "/v1/attempts/"+attemptID+"/submit",
		map[string]any{"answers": []map[string]any{
			{"exerciseId": "q-greet-1", "selectedIndex": 0}}}, 422)
	probe("lesson partial complete", "POST", "/v1/me/lessons/l-a1-greetings/complete",
		map[string]any{"answers": []map[string]any{
			{"questionId": "q-greet-1", "value": "0"}}}, 422)

	// Assessment attempts: seeded placement bank + sentinel bank.
	probe("placement start", "POST", "/v1/assessments/attempts",
		map[string]any{"typeId": "placement"}, 201)
	start, _ := probe("sentinel assessment start", "POST", "/v1/assessments/attempts",
		map[string]any{"typeId": "gate20"}, 201)
	assessID := start["attemptId"].(string)
	byID := map[string]map[string]any{}
	for _, rawQ := range start["questions"].([]any) {
		q := rawQ.(map[string]any)
		byID[q["id"].(string)] = q
	}
	if len(byID) != len(questions) {
		t.Fatalf("sentinel questions = %d, want %d", len(byID), len(questions))
	}
	// Matching: right side deranged, no position leaks its pair.
	match := byID["g20-match"]
	left := match["matchingLeft"].([]any)
	right := match["matchingRight"].([]any)
	correctRight := map[string]string{"L1": "R-one", "L2": "R-two", "L3": "R-three"}
	for i := range left {
		if right[i].(string) == correctRight[left[i].(string)] {
			t.Fatalf("matching position %d leaks its pair: %v / %v", i, left, right)
		}
	}
	// Review before submit is closed and leaks nothing.
	probe("review before submit", "GET",
		"/v1/assessments/results/"+assessID+"/review", nil, 409)

	// Save every answer correctly (displayed indexes), still no key
	// in any response. The fill-in value itself is the learner's own
	// input; the save response must not echo key material.
	displayed := func(qid, option string) string {
		t.Helper()
		for i, opt := range byID[qid]["options"].([]any) {
			if opt.(string) == option {
				return fmt.Sprint(i)
			}
		}
		t.Fatalf("option %q not in %s", option, qid)
		return ""
	}
	saves := map[string]string{
		"g20-mcq":    displayed("g20-mcq", "beta"),
		"g20-fill":   "sentinelaccepted",
		"g20-match":  "R-one|R-two|R-three",
		"g20-listen": displayed("g20-listen", "Gate nine"),
		"g20-read":   displayed("g20-read", "A towel"),
		"g20-speak":  "My town is small and friendly because people know each other and the market is lively every morning.",
		"g20-write":  "Thank you so much for helping me move house last weekend. I really appreciate your time and your car, and dinner is on me soon.",
	}
	for qid, value := range saves {
		code, _, raw := do(t, ts, "PUT",
			"/v1/assessments/attempts/"+assessID+"/answers/"+qid, access,
			map[string]any{"value": value}, nil)
		if code != 200 {
			t.Fatalf("save %s: %d %s", qid, code, raw)
		}
		if strings.Contains(raw, "SENTINEL") || strings.Contains(raw, `"correctIndex"`) {
			t.Fatalf("save %s leaks key: %s", qid, raw)
		}
	}

	// Data export before submit carries no key either.
	code, exportResp, raw := do(t, ts, "POST", "/v1/me/data-export", access,
		map[string]any{"password": "kata-sandi-kuat-1"}, nil)
	if code != 202 {
		t.Fatalf("export request: %d %s", code, raw)
	}
	assertNoKey("export request", raw)
	code, _, raw = do(t, ts, "GET",
		exportResp["downloadPath"].(string), "",
		nil, map[string]string{"X-Download-Token": exportResp["downloadToken"].(string)})
	if code != 200 {
		t.Fatalf("export download: %d %s", code, raw)
	}
	// The bundle contains the learner's OWN saved answers (their
	// data, including the fill-in value they typed) but no key
	// fields and no stored explanation/accepted-answer material
	// beyond what they themselves entered.
	for _, field := range []string{`"correctIndex"`, `"acceptedAnswers"`, `"explanation"`, `"pairs"`} {
		if strings.Contains(raw, field) {
			t.Fatalf("export bundle leaks field %s", field)
		}
	}
	for _, sentinel := range sentinels {
		if sentinel != "sentinelaccepted" && strings.Contains(raw, sentinel) {
			t.Fatalf("export bundle leaks sentinel %q", sentinel)
		}
	}

	// Publish v2 of the sentinel MCQ mid-attempt (archive v1, as an
	// import would): grading and review must stay on pinned v1.
	if _, err := testPool.Exec(ctx, `UPDATE assessment_questions
		SET status='archived' WHERE slug='g20-mcq' AND version=1`); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO assessment_questions
		(slug,version,type_slugs,kind,skill,prompt,options,correct_index,
		 explanation,points,sort_order,status)
		VALUES('g20-mcq',2,ARRAY['gate20'],'multiple-choice','grammar',
			'Pick beta.', '["alpha","beta","gamma"]',0,'SENTINEL-V2-EXPL',10,1,'published')`); err != nil {
		t.Fatal(err)
	}

	// Positive control: submit + review DO carry feedback/key, and
	// the MCQ is graded correct against pinned v1 (correct=beta),
	// not v2 (correct=alpha).
	code, submit, raw := do(t, ts, "POST",
		"/v1/assessments/attempts/"+assessID+"/submit", access, nil, nil)
	if code != 200 {
		t.Fatalf("assessment submit: %d %s", code, raw)
	}
	mcqCorrect := false
	for _, rawA := range submit["answers"].([]any) {
		a := rawA.(map[string]any)
		if a["questionId"] == "g20-mcq" && a["correct"] == true {
			mcqCorrect = true
		}
	}
	if !mcqCorrect {
		t.Fatalf("pinned v1 grading lost: %s", raw)
	}
	code, _, raw = do(t, ts, "GET",
		"/v1/assessments/results/"+assessID+"/review", access, nil, nil)
	if code != 200 {
		t.Fatalf("review after submit: %d %s", code, raw)
	}
	for _, want := range []string{
		`"correctIndex"`, `"acceptedAnswers"`, `"pairs"`,
		"SENTINEL-EXPL-MCQ", "SENTINEL-EXPL-FILL",
	} {
		if !strings.Contains(raw, want) {
			t.Fatalf("review missing %s: %s", want, raw)
		}
	}
	if strings.Contains(raw, "SENTINEL-V2-EXPL") {
		t.Fatalf("review used v2 key for a v1 attempt: %s", raw)
	}

	// Positive control: full lesson submit returns key + explanation.
	lessonAnswers := []map[string]any{}
	lrows, err := testPool.Query(ctx, `SELECT slug,correct_index FROM exercises
		WHERE lesson_slug='l-a1-greetings' ORDER BY sort_order`)
	if err != nil {
		t.Fatal(err)
	}
	for lrows.Next() {
		var slug string
		var correct int
		if err := lrows.Scan(&slug, &correct); err != nil {
			t.Fatal(err)
		}
		lessonAnswers = append(lessonAnswers, map[string]any{
			"exerciseId": slug, "selectedIndex": correct})
	}
	lrows.Close()
	code, _, raw = do(t, ts, "POST", "/v1/attempts/"+attemptID+"/submit", access,
		map[string]any{"answers": lessonAnswers}, nil)
	if code != 200 || !strings.Contains(raw, `"correctIndex"`) ||
		!strings.Contains(raw, `"explanation"`) {
		t.Fatalf("lesson submit feedback: %d %s", code, raw)
	}
}
