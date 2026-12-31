package httpapi

import (
	"context"
	"testing"
)

// Audit 2026-12-24: every route mobile fetchBootstrap calls right
// after register must answer 200 for a brand-new learner — a 404
// here surfaced as an "endpoint tidak ditemukan" toast on
// create-account even though sign-in succeeded.
func TestBootstrapEndpointsAfterRegister(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "bootstrap@example.com")

	gets := []string{
		"/v1/me/preferences",
		"/v1/me/saved-vocabulary?limit=100",
		"/v1/me/notifications?limit=100",
		"/v1/me/history?limit=100",
		"/v1/assessments/results?limit=100",
		"/v1/conversations?limit=100",
		"/v1/auth/sessions",
		"/v1/vocabulary?limit=100",
		"/v1/vocabulary/v-confident",
	}
	for _, path := range gets {
		code, _, raw := do(t, ts, "GET", path, access, nil, nil)
		if code != 200 {
			t.Fatalf("GET %s = %d %s, want 200", path, code, raw)
		}
	}

	// Preferences round-trip with top-level merge.
	code, body, raw := do(t, ts, "PATCH", "/v1/me/preferences", access,
		map[string]any{"themeMode": "dark"}, nil)
	if code != 200 || body["themeMode"] != "dark" {
		t.Fatalf("patch preferences %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "GET", "/v1/me/preferences", access, nil, nil)
	if code != 200 || body["themeMode"] != "dark" {
		t.Fatalf("get preferences %d %s", code, raw)
	}

	// Saved vocabulary round-trip.
	code, _, raw = do(t, ts, "PUT", "/v1/me/saved-vocabulary/v-polite", access,
		map[string]any{}, nil)
	if code != 200 {
		t.Fatalf("save vocabulary %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "GET", "/v1/me/saved-vocabulary", access, nil, nil)
	items, _ := body["items"].([]any)
	if code != 200 || len(items) != 1 {
		t.Fatalf("list saved vocabulary %d %s", code, raw)
	}
	code, _, raw = do(t, ts, "DELETE", "/v1/me/saved-vocabulary/v-polite", access, nil, nil)
	if code != 200 {
		t.Fatalf("unsave vocabulary %d %s", code, raw)
	}

	// Sessions list marks the current session; revoking it is refused.
	code, body, raw = do(t, ts, "GET", "/v1/auth/sessions", access, nil, nil)
	items, _ = body["items"].([]any)
	if code != 200 || len(items) != 1 {
		t.Fatalf("list sessions %d %s", code, raw)
	}
	currentID, _ := items[0].(map[string]any)["id"].(string)
	if items[0].(map[string]any)["current"] != true {
		t.Fatalf("current session not marked: %s", raw)
	}
	code, _, raw = do(t, ts, "DELETE", "/v1/auth/sessions/"+currentID, access, nil, nil)
	if code != 422 {
		t.Fatalf("revoke current session = %d %s, want 422", code, raw)
	}

	// Writing drafts only exist for writing lessons (QA29 T6).
	publishLessonKindAsNewVersion(t, "l-a1-greetings", "writing")

	// Same-class write endpoints mobile already calls.
	for _, tc := range []struct {
		method, path string
		body         any
		want         int
	}{
		{"PUT", "/v1/me/bookmarks/l-a1-greetings", map[string]any{}, 200},
		{"DELETE", "/v1/me/bookmarks/l-a1-greetings", nil, 200},
		{"PUT", "/v1/me/writing-drafts/l-a1-greetings", map[string]any{"text": "Hello"}, 200},
		{"POST", "/v1/reports", map[string]any{"targetType": "content", "targetId": "x", "reason": "test"}, 201},
		{"POST", "/v1/me/notifications/read-all", map[string]any{}, 200},
	} {
		code, _, raw = do(t, ts, tc.method, tc.path, access, tc.body, nil)
		if code != tc.want {
			t.Fatalf("%s %s = %d %s, want %d", tc.method, tc.path, code, raw, tc.want)
		}
	}
}

// publishLessonKindAsNewVersion republishes a lesson with a new
// kind the item-20 way: archive the published version, insert the
// next version — never UPDATE published content in place.
func publishLessonKindAsNewVersion(t *testing.T, slug, kind string) {
	t.Helper()
	ctx := context.Background()
	if _, err := testPool.Exec(ctx, `UPDATE lessons SET status='archived'
		WHERE slug=$1 AND status='published'`, slug); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO lessons
		(slug,version,course_slug,module_slug,title,objective,level,sort_order,
		 kind,skill,duration_minutes,xp_reward,vocabulary_ids,pro_only,status)
		SELECT slug,version+1,course_slug,module_slug,title,objective,level,
			sort_order,$2,skill,duration_minutes,xp_reward,vocabulary_ids,
			pro_only,'published'
		FROM lessons WHERE slug=$1 ORDER BY version DESC LIMIT 1`,
		slug, kind); err != nil {
		t.Fatal(err)
	}
}
