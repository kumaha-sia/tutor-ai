package httpapi

// PF10 Writing regression:
// T1 no published writing lesson existed (editor unreachable);
// S1 complete accepted a writing lesson with no draft at all;
// S3 feedback accepted a client prompt for any lesson;
// S4 non-MCQ completion omitted "passed", so the client reported
// failure after XP was awarded.

import (
	"fmt"
	"testing"
)

func TestPF10WritingLessonReachableAndGatedOnDraft(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "pf10@example.com")

	// T1: catalogue carries a writing lesson with a writing block.
	code, body, raw := do(t, ts, "GET", "/v1/lessons?limit=100", access, nil, nil)
	if code != 200 {
		t.Fatalf("lessons %d %s", code, raw)
	}
	found := false
	for _, it := range body["items"].([]any) {
		m := it.(map[string]any)
		if m["id"] == "l-a1-write-day" && m["kind"] == "writing" && m["skill"] == "writing" {
			found = true
		}
	}
	if !found {
		t.Fatalf("writing lesson missing from catalogue: %s", raw)
	}

	// Complete the path up to the writing lesson.
	keys := map[string][]int{
		"l-a1-greetings": {0, 1, 0, 0, 1}, "l-a1-introduce": {1, 0, 1, 0, 1},
		"l-a1-numbers": {1, 0, 1, 0, 0}, "l-a1-family": {0, 1, 1, 1, 0},
		"l-a1-routine": {0, 1, 0, 1, 0}, "l-a1-food": {0, 0, 1, 0, 0},
	}
	order := []string{"l-a1-greetings", "l-a1-introduce", "l-a1-numbers",
		"l-a1-family", "l-a1-routine", "l-a1-food"}
	for _, id := range order {
		_, lesson, _ := do(t, ts, "GET", "/v1/lessons/"+id, access, nil, nil)
		answers := []map[string]any{}
		for i, ex := range lesson["exercises"].([]any) {
			answers = append(answers, map[string]any{
				"questionId": ex.(map[string]any)["id"],
				"value":      fmt.Sprint(keys[id][i]),
			})
		}
		code, _, raw := do(t, ts, "POST", "/v1/me/lessons/"+id+"/complete", access,
			map[string]any{"answers": answers, "durationSeconds": 300}, nil)
		if code != 200 {
			t.Fatalf("complete %s = %d %s", id, code, raw)
		}
	}

	_, lesson, raw := do(t, ts, "GET", "/v1/lessons/l-a1-write-day", access, nil, nil)
	blocks := lesson["blocks"].([]any)
	if len(blocks) != 1 || blocks[0].(map[string]any)["kind"] != "writing" {
		t.Fatalf("writing block missing: %s", raw)
	}

	// S1: no draft -> 422, short draft -> 422.
	code, _, raw = do(t, ts, "POST", "/v1/me/lessons/l-a1-write-day/complete", access,
		map[string]any{"answers": []any{}, "durationSeconds": 480}, nil)
	if code != 422 {
		t.Fatalf("complete without draft = %d, want 422 (%s)", code, raw)
	}
	code, _, _ = do(t, ts, "PUT", "/v1/me/writing-drafts/l-a1-write-day", access,
		map[string]any{"text": "I get up at six."}, nil)
	if code != 200 {
		t.Fatalf("short draft put = %d", code)
	}
	code, _, raw = do(t, ts, "POST", "/v1/me/lessons/l-a1-write-day/complete", access,
		map[string]any{"answers": []any{}, "durationSeconds": 480}, nil)
	if code != 422 {
		t.Fatalf("complete with 5-word draft = %d, want 422 (%s)", code, raw)
	}

	// S3: feedback for a non-writing lesson is refused.
	code, _, raw = do(t, ts, "POST", "/v1/writing/feedback", access, map[string]any{
		"text":     "I get up at six and I eat breakfast with my family every morning.",
		"prompt":   "anything",
		"lessonId": "l-a1-greetings",
	}, map[string]string{"Idempotency-Key": "pf10-fb-nonwriting"})
	if code != 422 {
		t.Fatalf("feedback non-writing = %d, want 422 (%s)", code, raw)
	}

	// Real draft completes, passed=true, XP exactly once (S4).
	code, _, _ = do(t, ts, "PUT", "/v1/me/writing-drafts/l-a1-write-day", access,
		map[string]any{"text": "I get up at six and I eat breakfast with my family. Then I go to work by bus and come home in the evening."}, nil)
	if code != 200 {
		t.Fatalf("draft put = %d", code)
	}
	code, body, raw = do(t, ts, "POST", "/v1/me/lessons/l-a1-write-day/complete", access,
		map[string]any{"answers": []any{}, "durationSeconds": 480}, nil)
	if code != 200 || body["passed"] != true || body["xpEarned"].(float64) != 20 {
		t.Fatalf("writing complete = %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "POST", "/v1/me/lessons/l-a1-write-day/complete", access,
		map[string]any{"answers": []any{}, "durationSeconds": 480}, nil)
	if code != 200 || body["passed"] != true || body["xpEarned"].(float64) != 0 {
		t.Fatalf("writing repeat = %d %s", code, raw)
	}
}
