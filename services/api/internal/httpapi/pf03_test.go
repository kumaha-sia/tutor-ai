package httpapi

// PF03 Auth regression: all-whitespace password rejected on register
// (and shared by reset/change), email over 254 chars rejected.

import (
	"strings"
	"testing"
)

func TestPF03WhitespacePasswordAndLongEmailRejected(t *testing.T) {
	_, ts := reset(t)

	code, body, raw := do(t, ts, "POST", "/v1/auth/register", "",
		map[string]any{"name": "Spasi", "email": "pf03-spasi@example.com", "password": "          "}, nil)
	if code != 400 || !strings.Contains(fieldMsg(t, body, "password"), "only spaces") {
		t.Fatalf("whitespace password = %d %s", code, raw)
	}

	longEmail := strings.Repeat("a", 250) + "@example.com" // 262 chars
	code, body, raw = do(t, ts, "POST", "/v1/auth/register", "",
		map[string]any{"name": "Panjang", "email": longEmail, "password": "kata-sandi-kuat-1"}, nil)
	if code != 400 || fieldMsg(t, body, "email") == "" {
		t.Fatalf("long email = %d %s", code, raw)
	}

	// A passphrase with inner spaces stays valid.
	code, _, raw = do(t, ts, "POST", "/v1/auth/register", "",
		map[string]any{"name": "Frasa", "email": "pf03-frasa@example.com", "password": "kuda makan rumput", "dateOfBirth": "2000-01-01"}, nil)
	if code != 201 {
		t.Fatalf("passphrase register = %d %s", code, raw)
	}
	if msg := newPasswordError("          "); msg == "" {
		t.Fatal("newPasswordError must reject all-whitespace")
	}
	if msg := newPasswordError("kuda makan rumput"); msg != "" {
		t.Fatalf("newPasswordError passphrase = %q", msg)
	}
}
