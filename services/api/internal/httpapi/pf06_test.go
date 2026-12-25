package httpapi

// PF06 Lesson regression: a failed attempt that already consumed
// the day's credited minutes must not swallow the passing attempt's
// activity event — history and skill evidence keep the pass, while
// credited minutes stay capped.

import "testing"

func TestPF06PassAfterFailSameDayRecordsHistory(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "pf06@example.com")
	wrong := []map[string]any{
		{"questionId": "q-greet-1", "value": "1"}, {"questionId": "q-greet-2", "value": "0"},
		{"questionId": "q-greet-3", "value": "2"}, {"questionId": "q-greet-4", "value": "1"},
		{"questionId": "q-greet-5", "value": "0"},
	}
	code, body, raw := do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/complete",
		access, map[string]any{"answers": wrong, "durationSeconds": 300}, nil)
	if code != 200 || body["passed"] != false {
		t.Fatalf("fail complete %d %s", code, raw)
	}
	right := []map[string]any{
		{"questionId": "q-greet-1", "value": "0"}, {"questionId": "q-greet-2", "value": "1"},
		{"questionId": "q-greet-3", "value": "0"}, {"questionId": "q-greet-4", "value": "0"},
		{"questionId": "q-greet-5", "value": "1"},
	}
	code, body, raw = do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/complete",
		access, map[string]any{"answers": right, "durationSeconds": 300}, nil)
	if code != 200 || body["passed"] != true || body["xpEarned"].(float64) != 20 {
		t.Fatalf("pass complete %d %s", code, raw)
	}
	_, hist, raw := do(t, ts, "GET", "/v1/me/history?limit=50", access, nil, nil)
	items := hist["items"].([]any)
	foundPass := false
	for _, it := range items {
		m := it.(map[string]any)
		if m["lessonId"] == "l-a1-greetings" && m["xpEarned"].(float64) == 20 && m["scorePct"].(float64) == 100 {
			foundPass = true
		}
	}
	if !foundPass {
		t.Fatalf("history missing passing attempt: %s", raw)
	}
	_, prog, raw := do(t, ts, "GET", "/v1/me/progress", access, nil, nil)
	if prog["xp"].(float64) != 20 || prog["minutesToday"].(float64) != 5 {
		t.Fatalf("progress xp/minutes = %v/%v, want 20/5 (minutes capped) %s",
			prog["xp"], prog["minutesToday"], raw)
	}
	for _, sk := range prog["skills"].([]any) {
		m := sk.(map[string]any)
		if m["skill"] == "grammar" && m["evidenceCount"].(float64) < 2 {
			t.Fatalf("grammar evidenceCount = %v, want >=2 (fail+pass)", m["evidenceCount"])
		}
	}
}
