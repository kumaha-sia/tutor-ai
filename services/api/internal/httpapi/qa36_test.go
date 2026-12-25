package httpapi

// QA36 putaran-4 regression tests (doc 36 -> 37):
// R1 name limit is runes (whole emoji fit, >100 runes rejected),
// R2 support/text validation separates empty from too-long wording.

import (
	"strings"
	"testing"
)

func fieldMsg(t *testing.T, body map[string]any, field string) string {
	t.Helper()
	errObj, ok := body["error"].(map[string]any)
	if !ok {
		t.Fatalf("no error object: %v", body)
	}
	details, ok := errObj["details"].(map[string]any)
	if !ok {
		t.Fatalf("no error details: %v", body)
	}
	fields, ok := details["fields"].(map[string]any)
	if !ok {
		t.Fatalf("no error fields: %v", body)
	}
	msg, _ := fields[field].(string)
	return msg
}

func TestQA36SupportEmptyVsTooLongWording(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa36-support@example.com")

	code, body, raw := do(t, ts, "POST", "/v1/support/messages", access,
		map[string]any{"message": "   "}, nil)
	if code != 400 || !strings.Contains(fieldMsg(t, body, "message"), "wajib diisi") {
		t.Fatalf("empty support = %d %s", code, raw)
	}

	code, body, raw = do(t, ts, "POST", "/v1/support/messages", access,
		map[string]any{"message": strings.Repeat("x", 4001)}, nil)
	msg := fieldMsg(t, body, "message")
	if code != 400 || !strings.Contains(msg, "terlalu panjang") ||
		!strings.Contains(msg, "4000") || strings.Contains(msg, "wajib") {
		t.Fatalf("huge support = %d %q %s", code, msg, raw)
	}

	// Boundary in runes: 4000 emoji fit exactly.
	code, _, raw = do(t, ts, "POST", "/v1/support/messages", access,
		map[string]any{"message": strings.Repeat("😀", 4000)}, nil)
	if code != 201 {
		t.Fatalf("4000-emoji support = %d %s", code, raw)
	}
}

func TestQA36NameEmojiRunesNotUTF16(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa36-name@example.com")

	// 60 whole emoji = 120 UTF-16 units but 60 runes: accepted
	// whole, stored without a replacement character.
	name := "A" + strings.Repeat("😀", 59)
	code, me, raw := do(t, ts, "PATCH", "/v1/me", access,
		map[string]any{"name": name}, nil)
	if code != 200 {
		t.Fatalf("emoji name patch = %d %s", code, raw)
	}
	if got, _ := me["name"].(string); got != name || strings.Contains(got, "�") {
		t.Fatalf("stored name mangled: %q", got)
	}

	// 101 runes is too long regardless of emoji width.
	code, body, raw := do(t, ts, "PATCH", "/v1/me", access,
		map[string]any{"name": "A" + strings.Repeat("😀", 100)}, nil)
	if code != 400 || !strings.Contains(fieldMsg(t, body, "name"), "terlalu panjang") {
		t.Fatalf("101-rune name = %d %s", code, raw)
	}
}
