package httpapi

// QA34 putaran-3 regression tests (doc 34 -> 35):
// S1 attempt berjalan + answers terlihat lintas konteks (types
// activeAttempt, start mengembalikan answers), draft jawaban
// lesson tersimpan server dan dibersihkan sesudah complete/retry.

import "testing"

func TestQA34AssessmentActiveAttemptAndAnswersCrossContext(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa34-assess@example.com")
	code, start, raw := do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "skill-check"}, nil)
	if code != 201 {
		t.Fatalf("start %d %s", code, raw)
	}
	attemptID := start["attemptId"].(string)
	questions := start["questions"].([]any)
	if len(questions) == 0 {
		t.Fatal("skill-check tanpa soal")
	}
	// Answer two questions (autosave), then leave without submit.
	for i := 0; i < 2 && i < len(questions); i++ {
		q := questions[i].(map[string]any)
		value := "0"
		if q["kind"] == "fill-in" {
			value = "schedule"
		}
		code, _, raw = do(t, ts, "PUT",
			"/v1/assessments/attempts/"+attemptID+"/answers/"+q["id"].(string),
			access, map[string]any{"value": value}, nil)
		if code != 200 {
			t.Fatalf("save answer %d %s", code, raw)
		}
	}
	// Fresh context: types list advertises the running attempt.
	code, types, raw := do(t, ts, "GET", "/v1/assessments/types", access, nil, nil)
	if code != 200 {
		t.Fatalf("types %d %s", code, raw)
	}
	found := false
	for _, item := range types["items"].([]any) {
		m := item.(map[string]any)
		if m["id"] != "skill-check" {
			if m["activeAttempt"] != nil {
				t.Fatalf("type %v activeAttempt harus nil: %v", m["id"], m["activeAttempt"])
			}
			continue
		}
		found = true
		active, ok := m["activeAttempt"].(map[string]any)
		if !ok {
			t.Fatalf("skill-check activeAttempt hilang: %v", m)
		}
		if active["attemptId"] != attemptID ||
			active["answeredCount"].(float64) != 2 ||
			active["questionCount"].(float64) != float64(len(questions)) {
			t.Fatalf("activeAttempt salah: %v", active)
		}
	}
	if !found {
		t.Fatal("skill-check tidak ada di types")
	}
	// Resume (start again) returns the same attempt WITH answers.
	code, resumed, raw := do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "skill-check"}, nil)
	if code != 201 || resumed["attemptId"] != attemptID {
		t.Fatalf("resume = %d %s", code, raw)
	}
	answers, ok := resumed["answers"].(map[string]any)
	if !ok || len(answers) != 2 {
		t.Fatalf("resume answers = %v, want 2 jawaban tersimpan", resumed["answers"])
	}
	for i := 0; i < 2; i++ {
		qid := questions[i].(map[string]any)["id"].(string)
		if _, ok := answers[qid]; !ok {
			t.Fatalf("jawaban %s hilang saat resume: %v", qid, answers)
		}
	}
	// Placement active attempt carries its deadline honestly.
	code, placement, raw := do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "placement"}, nil)
	if code != 201 || placement["deadlineAt"] == nil {
		t.Fatalf("placement start %d %s", code, raw)
	}
	_, types, _ = do(t, ts, "GET", "/v1/assessments/types", access, nil, nil)
	for _, item := range types["items"].([]any) {
		m := item.(map[string]any)
		if m["id"] == "placement" {
			active := m["activeAttempt"].(map[string]any)
			if active["deadlineAt"] == nil || active["deadlineAt"] == "" {
				t.Fatalf("placement activeAttempt tanpa deadline: %v", active)
			}
		}
	}
}

func TestQA34LessonDraftAnswersServerSide(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa34-lesson@example.com")
	// Autosave two answers + step, then "leave".
	for qid, value := range map[string]string{"q-greet-1": "0", "q-greet-2": "1"} {
		code, _, raw := do(t, ts, "PUT",
			"/v1/me/lessons/l-a1-greetings/answers/"+qid, access,
			map[string]any{"value": value}, nil)
		if code != 200 {
			t.Fatalf("save lesson answer %s = %d %s", qid, code, raw)
		}
	}
	do(t, ts, "PUT", "/v1/me/lessons/l-a1-greetings/step", access,
		map[string]any{"step": 2}, nil)
	// Fresh context: lesson payload + start both restore answers.
	code, lesson, raw := do(t, ts, "GET", "/v1/lessons/l-a1-greetings", access, nil, nil)
	if code != 200 {
		t.Fatalf("get lesson %d %s", code, raw)
	}
	draft, ok := lesson["draftAnswers"].(map[string]any)
	if !ok || draft["q-greet-1"] != "0" || draft["q-greet-2"] != "1" {
		t.Fatalf("draftAnswers = %v", lesson["draftAnswers"])
	}
	code, started, raw := do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/start",
		access, map[string]any{}, nil)
	if code != 200 || started["step"].(float64) != 2 {
		t.Fatalf("start resume %d %s", code, raw)
	}
	if started["answers"].(map[string]any)["q-greet-2"] != "1" {
		t.Fatalf("start answers = %v", started["answers"])
	}
	// Validation: foreign question + bad index refused, draft intact.
	code, _, _ = do(t, ts, "PUT", "/v1/me/lessons/l-a1-greetings/answers/q-intro-1",
		access, map[string]any{"value": "0"}, nil)
	if code != 422 {
		t.Fatalf("jawaban soal lesson lain = %d, want 422", code)
	}
	code, _, _ = do(t, ts, "PUT", "/v1/me/lessons/l-a1-greetings/answers/q-greet-1",
		access, map[string]any{"value": "99"}, nil)
	if code != 422 {
		t.Fatalf("indeks jawaban rusak = %d, want 422", code)
	}
	// Locked lesson: no draft through the side door.
	code, _, _ = do(t, ts, "PUT", "/v1/me/lessons/l-a1-food/answers/q-food-1",
		access, map[string]any{"value": "0"}, nil)
	if code != 403 {
		t.Fatalf("draft lesson terkunci = %d, want 403", code)
	}
	// Clear (fresh retry) discards draft + step.
	code, _, raw = do(t, ts, "DELETE", "/v1/me/lessons/l-a1-greetings/answers",
		access, nil, nil)
	if code != 200 {
		t.Fatalf("clear answers %d %s", code, raw)
	}
	_, lesson, _ = do(t, ts, "GET", "/v1/lessons/l-a1-greetings", access, nil, nil)
	if len(lesson["draftAnswers"].(map[string]any)) != 0 {
		t.Fatalf("draft sesudah clear = %v", lesson["draftAnswers"])
	}
	// Complete clears the draft too (revealed answers never restore).
	do(t, ts, "PUT", "/v1/me/lessons/l-a1-greetings/answers/q-greet-1",
		access, map[string]any{"value": "0"}, nil)
	answers := []map[string]any{
		{"questionId": "q-greet-1", "value": "0"}, {"questionId": "q-greet-2", "value": "1"},
		{"questionId": "q-greet-3", "value": "0"}, {"questionId": "q-greet-4", "value": "0"},
		{"questionId": "q-greet-5", "value": "1"},
	}
	code, body, raw := do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/complete",
		access, map[string]any{"answers": answers, "durationSeconds": 300}, nil)
	if code != 200 || body["passed"] != true {
		t.Fatalf("complete %d %s", code, raw)
	}
	_, lesson, _ = do(t, ts, "GET", "/v1/lessons/l-a1-greetings", access, nil, nil)
	if len(lesson["draftAnswers"].(map[string]any)) != 0 {
		t.Fatalf("draft sesudah complete = %v, want kosong", lesson["draftAnswers"])
	}
}
