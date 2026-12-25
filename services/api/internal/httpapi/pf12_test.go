package httpapi

// PF12 Progress/milestones regression:
// S1 writing completion recorded as generic lesson activity, so the
// History writing filter was dead and writing showed no evidence;
// R1 "Based on 1 scored activities"; R3 monthly buckets labelled as
// equal weeks while the last folds days 22..month-end.

import (
	"strings"
	"testing"
)

func TestPF12WritingActivityAndProgressLabels(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "pf12@example.com")

	// Complete the path to the writing lesson.
	keys := map[string][]string{
		"l-a1-greetings": {"0", "1", "0", "0", "1"}, "l-a1-introduce": {"1", "0", "1", "0", "1"},
		"l-a1-numbers": {"1", "0", "1", "0", "0"}, "l-a1-family": {"0", "1", "1", "1", "0"},
		"l-a1-routine": {"0", "1", "0", "1", "0"}, "l-a1-food": {"0", "0", "1", "0", "0"},
	}
	for _, id := range []string{"l-a1-greetings", "l-a1-introduce", "l-a1-numbers",
		"l-a1-family", "l-a1-routine", "l-a1-food"} {
		_, lesson, _ := do(t, ts, "GET", "/v1/lessons/"+id, access, nil, nil)
		answers := []map[string]any{}
		for i, ex := range lesson["exercises"].([]any) {
			answers = append(answers, map[string]any{
				"questionId": ex.(map[string]any)["id"], "value": keys[id][i]})
		}
		code, _, raw := do(t, ts, "POST", "/v1/me/lessons/"+id+"/complete", access,
			map[string]any{"answers": answers, "durationSeconds": 300}, nil)
		if code != 200 {
			t.Fatalf("complete %s = %d %s", id, code, raw)
		}
	}
	code, _, _ := do(t, ts, "PUT", "/v1/me/writing-drafts/l-a1-write-day", access,
		map[string]any{"text": "I get up at six and I eat breakfast with my family every morning."}, nil)
	if code != 200 {
		t.Fatalf("draft = %d", code)
	}
	code, body, raw := do(t, ts, "POST", "/v1/me/lessons/l-a1-write-day/complete", access,
		map[string]any{"answers": []any{}, "durationSeconds": 480}, nil)
	if code != 200 || body["passed"] != true {
		t.Fatalf("writing complete = %d %s", code, raw)
	}

	// History carries a writing entry with the lesson title.
	_, hist, raw := do(t, ts, "GET", "/v1/me/history?limit=50", access, nil, nil)
	foundWriting := false
	for _, it := range hist["items"].([]any) {
		m := it.(map[string]any)
		if m["type"] == "writing" && strings.Contains(m["title"].(string), "Write about your day") {
			foundWriting = true
		}
	}
	if !foundWriting {
		t.Fatalf("history missing writing entry: %s", raw)
	}

	// Progress: writing evidence is honest, monthly labels are ranges.
	_, prog, raw := do(t, ts, "GET", "/v1/me/progress", access, nil, nil)
	for _, sk := range prog["skills"].([]any) {
		m := sk.(map[string]any)
		if m["skill"] == "writing" &&
			!strings.Contains(m["evidence"].(string), "Sudah berlatih 1 kali") {
			t.Fatalf("writing evidence = %v (%s)", m["evidence"], raw)
		}
		// Singular evidence must use the singular form (default
		// language Indonesian, docs/bmad/52).
		if strings.Contains(m["evidence"].(string), "1 scored") {
			t.Fatalf("plural bug: %v", m["evidence"])
		}
	}
	monthly := prog["monthlyMinutes"].([]any)
	if monthly[3].(map[string]any)["week"] != "22–end" {
		t.Fatalf("monthly last bucket = %v", monthly[3])
	}
	if prog["xp"].(float64) != 140 || prog["minutesToday"].(float64) != 38 {
		t.Fatalf("xp/minutes = %v/%v, want 140/38", prog["xp"], prog["minutesToday"])
	}
}
