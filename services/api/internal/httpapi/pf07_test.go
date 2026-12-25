package httpapi

// PF07 Assessment regression:
// T1 matching pipe format scored 0 even when fully correct,
// T2 review showed canonical indices against shuffled options,
// T3 listening shipped without audio or transcript (pure guess),
// S1 retake-anytime XP farming (30/submit, empty included),
// S2 malformed UUID path -> 500 instead of 404.

import (
	"strings"
	"testing"
)

func TestPF07MatchingPipeScoresAndReviewDisplayed(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "pf07@example.com")

	code, body, raw := do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "skill-check"}, nil)
	if code != 201 {
		t.Fatalf("start skill-check %d %s", code, raw)
	}
	attemptID := body["attemptId"].(string)
	questions := body["questions"].([]any)
	var politeDisplayed = -1
	for _, qv := range questions {
		q := qv.(map[string]any)
		if q["id"] == "aq4" {
			for i, ov := range q["options"].([]any) {
				if ov == "respectful" {
					politeDisplayed = i
				}
			}
		}
	}
	if politeDisplayed < 0 {
		t.Fatalf("aq4 respectful option missing: %s", raw)
	}
	// Correct matching in the client's pipe format + correct MCQ.
	code, _, raw = do(t, ts, "PUT",
		"/v1/assessments/attempts/"+attemptID+"/answers/aq7", access,
		map[string]any{"value": "latest finish time|travel from place to place|offer an idea"}, nil)
	if code != 200 {
		t.Fatalf("save matching %d %s", code, raw)
	}
	code, _, raw = do(t, ts, "PUT",
		"/v1/assessments/attempts/"+attemptID+"/answers/aq4", access,
		map[string]any{"value": string(rune('0' + politeDisplayed))}, nil)
	if code != 200 {
		t.Fatalf("save mcq %d %s", code, raw)
	}
	// Empty MCQ value clears instead of 400 (submit re-sends all).
	code, _, raw = do(t, ts, "PUT",
		"/v1/assessments/attempts/"+attemptID+"/answers/aq1", access,
		map[string]any{"value": ""}, nil)
	if code != 200 {
		t.Fatalf("save empty mcq %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "POST",
		"/v1/assessments/attempts/"+attemptID+"/submit", access,
		map[string]any{}, nil)
	if code != 200 || body["xpEarned"].(float64) != 30 {
		t.Fatalf("submit %d xp=%v %s", code, body["xpEarned"], raw)
	}
	for _, av := range body["answers"].([]any) {
		a := av.(map[string]any)
		if a["questionId"] == "aq7" && (a["pointsEarned"].(float64) != 15 || a["correct"] != true) {
			t.Fatalf("matching scored %v, want 15/correct", a)
		}
	}
	// Review: yourAnswer/correctIndex index into displayed options.
	code, body, raw = do(t, ts, "GET",
		"/v1/assessments/results/"+attemptID+"/review", access, nil, nil)
	if code != 200 {
		t.Fatalf("review %d %s", code, raw)
	}
	for _, iv := range body["items"].([]any) {
		item := iv.(map[string]any)
		q := item["question"].(map[string]any)
		if q["id"] != "aq4" {
			continue
		}
		opts := q["options"].([]any)
		your := item["yourAnswer"].(string)
		if len(your) != 1 || opts[your[0]-'0'] != "respectful" {
			t.Fatalf("review yourAnswer %q -> %v, want respectful", your, opts)
		}
		ci := int(item["correctIndex"].(float64))
		if opts[ci] != "respectful" {
			t.Fatalf("review correctIndex %d -> %v, want respectful", ci, opts)
		}
	}
	// S1: same type again same day earns no XP.
	code, body, raw = do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "skill-check"}, nil)
	if code != 201 {
		t.Fatalf("restart skill-check %d %s", code, raw)
	}
	attempt2 := body["attemptId"].(string)
	_, _, _ = do(t, ts, "PUT",
		"/v1/assessments/attempts/"+attempt2+"/answers/aq4", access,
		map[string]any{"value": "0"}, nil)
	code, body, raw = do(t, ts, "POST",
		"/v1/assessments/attempts/"+attempt2+"/submit", access,
		map[string]any{}, nil)
	if code != 200 || body["xpEarned"].(float64) != 0 {
		t.Fatalf("second submit xp=%v want 0: %d %s", body["xpEarned"], code, raw)
	}
	// Empty attempt earns no XP either.
	code, body, raw = do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "lesson-quiz"}, nil)
	if code != 201 {
		t.Fatalf("start lesson-quiz %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "POST",
		"/v1/assessments/attempts/"+body["attemptId"].(string)+"/submit",
		access, map[string]any{}, nil)
	if code != 200 || body["xpEarned"].(float64) != 0 {
		t.Fatalf("empty submit xp=%v want 0: %d %s", body["xpEarned"], code, raw)
	}
}

func TestPF07ListeningTranscriptAndBogusUUID(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "pf07b@example.com")
	code, body, raw := do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "placement"}, nil)
	if code != 201 {
		t.Fatalf("start placement %d %s", code, raw)
	}
	found := false
	for _, qv := range body["questions"].([]any) {
		q := qv.(map[string]any)
		if q["kind"] == "listening" {
			found = true
			tr, _ := q["transcript"].(string)
			if !strings.Contains(tr, "platform seven") {
				t.Fatalf("listening transcript missing: %v", q)
			}
			if q["audioAvailable"] != false {
				t.Fatalf("audioAvailable must stay honest false: %v", q)
			}
		}
	}
	if !found {
		t.Fatalf("no listening question: %s", raw)
	}
	for _, path := range []string{
		"/v1/assessments/results/bogus-id",
		"/v1/assessments/results/bogus-id/review",
	} {
		code, _, raw = do(t, ts, "GET", path, access, nil, nil)
		if code != 404 {
			t.Fatalf("GET %s = %d want 404: %s", path, code, raw)
		}
	}
	code, _, raw = do(t, ts, "POST", "/v1/assessments/attempts/bogus-id/submit",
		access, map[string]any{}, nil)
	if code != 404 {
		t.Fatalf("bogus submit = %d want 404: %s", code, raw)
	}
}
