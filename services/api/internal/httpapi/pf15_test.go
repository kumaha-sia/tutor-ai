package httpapi

// PF15 Notifications/support/legal regression: FAQ copy names
// Premium + voice minutes, unknown legal doc 404s, notification
// mark-read/mark-all persist, support messages are stored once
// per idempotency key.

import (
	"strings"
	"testing"
)

func TestPF15FaqLegalNotificationsSupport(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "pf15@example.com")

	_, faqs, raw := do(t, ts, "GET", "/v1/faqs", "", nil, nil)
	for _, item := range faqs["items"].([]any) {
		f := item.(map[string]any)
		if strings.Contains(f["question"].(string), "cancel Pro") ||
			strings.Contains(f["question"].(string), "tutor minutes") {
			t.Fatalf("FAQ copy stale: %s", raw)
		}
	}

	code, _, _ := do(t, ts, "GET", "/v1/legal/sampah", "", nil, nil)
	if code != 404 {
		t.Fatalf("legal sampah = %d, want 404", code)
	}
	for _, doc := range []string{"terms", "privacy"} {
		code, body, _ := do(t, ts, "GET", "/v1/legal/"+doc, "", nil, nil)
		if code != 200 || body["body"] == "" || body["version"] == "" {
			t.Fatalf("legal %s = %d %v", doc, code, body)
		}
	}

	_, notifs, _ := do(t, ts, "GET", "/v1/me/notifications", access, nil, nil)
	items := notifs["items"].([]any)
	if len(items) == 0 {
		t.Fatal("welcome notification missing")
	}
	id := items[0].(map[string]any)["id"].(string)
	code, _, _ = do(t, ts, "POST", "/v1/me/notifications/"+id+"/read", access, map[string]any{}, nil)
	if code != 200 {
		t.Fatalf("mark read = %d", code)
	}
	code, _, _ = do(t, ts, "POST", "/v1/me/notifications/read-all", access, map[string]any{}, nil)
	if code != 200 {
		t.Fatalf("mark all = %d", code)
	}
	_, notifs, _ = do(t, ts, "GET", "/v1/me/notifications", access, nil, nil)
	for _, n := range notifs["items"].([]any) {
		if n.(map[string]any)["read"] != true {
			t.Fatalf("notification still unread: %v", n)
		}
	}

	hdr := map[string]string{"Idempotency-Key": "pf15-support-1"}
	code, first, _ := do(t, ts, "POST", "/v1/support/messages", access,
		map[string]any{"message": "Report a content issue: lesson X example 3"}, hdr)
	if code != 201 && code != 200 {
		t.Fatalf("support send = %d %v", code, first)
	}
	code, second, _ := do(t, ts, "POST", "/v1/support/messages", access,
		map[string]any{"message": "Report a content issue: lesson X example 3"}, hdr)
	if code != 201 && code != 200 {
		t.Fatalf("support replay = %d %v", code, second)
	}
	if first["id"] != second["id"] {
		t.Fatalf("idempotent replay created a second row: %v vs %v", first["id"], second["id"])
	}
}
