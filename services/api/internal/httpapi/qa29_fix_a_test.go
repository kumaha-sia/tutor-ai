package httpapi

// Regression tests QA29 batch A (server side): T1 welcome copy,
// T2 level source honesty, K1 locked lesson payload, T6 draft 404
// contract: empty draft is 200 empty, non-writing lesson draft
// must not be created).

import (
	"strings"
	"testing"
)

// T1+T2: register -> welcome notification must not claim onboarding
// is unfinished; onboarding selfLevel C2 must surface as a
// provisional self-estimate (levelSource), not a verified level.
func TestQA29WelcomeCopyAndLevelSource(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa29a@example.com")

	code, body, raw := do(t, ts, "GET", "/v1/me/notifications", access, nil, nil)
	if code != 200 {
		t.Fatalf("notifications %d %s", code, raw)
	}
	items, _ := body["items"].([]any)
	for _, it := range items {
		n, _ := it.(map[string]any)
		text := strings.ToLower(n["title"].(string) + " " + n["body"].(string))
		if strings.Contains(text, "finish onboarding") {
			t.Fatalf("welcome notification claims onboarding unfinished: %v", n)
		}
	}

	code, _, raw = do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"goals": []string{"work"}, "experience": "advanced", "selfLevel": "C2",
		"dailyMinutes": 20, "interests": []string{"Career"}, "completed": true,
	}, nil)
	if code != 200 {
		t.Fatalf("onboarding %d %s", code, raw)
	}
	code, me, raw := do(t, ts, "GET", "/v1/me", access, nil, nil)
	if code != 200 {
		t.Fatalf("me %d %s", code, raw)
	}
	if me["levelSource"] != "self-estimate" {
		t.Fatalf("levelSource = %v, want self-estimate (estimatedLevel=%v)", me["levelSource"], me["estimatedLevel"])
	}
	if me["selfLevel"] != "C2" {
		t.Fatalf("selfLevel = %v, want C2", me["selfLevel"])
	}
}

// K1: locked lesson payload carries locked+prerequisite and no
// blocks (client must render the lock, never the player).
func TestQA29LockedLessonPayload(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa29k1@example.com")
	code, body, raw := do(t, ts, "GET", "/v1/lessons/l-a1-food", access, nil, nil)
	if code != 200 {
		t.Fatalf("get locked lesson %d %s", code, raw)
	}
	if body["locked"] != true {
		t.Fatalf("locked = %v, want true", body["locked"])
	}
	if body["prerequisiteLessonId"] == nil || body["prerequisiteLessonId"] == "" {
		t.Fatalf("prerequisiteLessonId missing: %v", body)
	}
	if blocks, _ := body["blocks"].([]any); len(blocks) != 0 {
		t.Fatalf("locked lesson leaked %d blocks", len(blocks))
	}
	// Course detail lessons carry the same lock state.
	code, course, raw := do(t, ts, "GET", "/v1/courses/english-a1-foundations", access, nil, nil)
	if code != 200 {
		t.Fatalf("course %d %s", code, raw)
	}
	found := false
	for _, m := range course["modules"].([]any) {
		for _, l := range m.(map[string]any)["lessons"].([]any) {
			lesson := l.(map[string]any)
			if lesson["id"] == "l-a1-food" {
				found = true
				if lesson["locked"] != true {
					t.Fatalf("course lesson locked = %v", lesson["locked"])
				}
			}
		}
	}
	if !found {
		t.Fatal("l-a1-food not in course detail")
	}
}

// T6: writing draft for a non-writing lesson must be rejected, and
// a missing draft is a clean 404 the client renders as empty.
func TestQA29WritingDraftNonWritingLesson(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa29t6@example.com")
	code, _, raw := do(t, ts, "PUT", "/v1/me/writing-drafts/l-a1-introduce", access,
		map[string]any{"text": "Hello world"}, nil)
	if code != 422 {
		t.Fatalf("draft for speaking lesson = %d %s, want 422", code, raw)
	}
	code, draft, raw := do(t, ts, "GET", "/v1/me/writing-drafts/l-a1-introduce", access, nil, nil)
	if code != 200 || draft["text"] != "" {
		t.Fatalf("missing draft = %d %s, want 200 empty (not an error)", code, raw)
	}
}
