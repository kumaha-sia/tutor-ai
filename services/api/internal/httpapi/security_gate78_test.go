package httpapi

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// SECURITY_GATE item 5 (docs/bmad/78): endpoint mahal berlimit per
// akun DAN per IP. Provider belum terkonfigurasi di tes ini, jadi
// respons sah adalah 503/422 — yang dibuktikan adalah 429 muncul
// tepat sesudah ambang, bukan sebelumnya.
func TestExpensiveEndpointRateLimits(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "burst@example.com")

	hammer := func(path string, body any, n int) int {
		t.Helper()
		code := 0
		for i := 0; i < n; i++ {
			code, _, _ = do(t, ts, "POST", path, access, body, nil)
		}
		return code
	}
	// TTS: 30/menit per akun; permintaan ke-31 kena 429.
	if code := hammer("/v1/tts/synthesize", map[string]any{"text": "hello"}, 30); code == 429 {
		t.Fatalf("tts request 30 already 429")
	}
	if code := hammer("/v1/tts/synthesize", map[string]any{"text": "hello"}, 1); code != 429 {
		t.Fatalf("tts request 31 = %d, want 429", code)
	}
	// Pronunciation: 20/menit per akun (audio invalid tetap dihitung,
	// limit dicek sebelum decode).
	invalid := map[string]any{"referenceText": "hello", "audioBase64": "AA=="}
	if code := hammer("/v1/pronunciation/assess", invalid, 20); code == 429 {
		t.Fatalf("pron request 20 already 429")
	}
	if code := hammer("/v1/pronunciation/assess", invalid, 1); code != 429 {
		t.Fatalf("pron request 21 = %d, want 429", code)
	}
	// Checkout: 10/menit per akun.
	if code := hammer("/v1/me/subscription/checkout", map[string]any{"planId": "premium"}, 10); code == 429 {
		t.Fatalf("checkout request 10 already 429")
	}
	if code := hammer("/v1/me/subscription/checkout", map[string]any{"planId": "premium"}, 1); code != 429 {
		t.Fatalf("checkout request 11 = %d, want 429", code)
	}
	// Reservasi voice: 20/menit per akun.
	reserve := map[string]any{"capability": "realtime_conversation", "requestedSeconds": 60}
	if code := hammer("/v1/voice/reservations", reserve, 20); code == 429 {
		t.Fatalf("reserve request 20 already 429")
	}
	if code := hammer("/v1/voice/reservations", reserve, 1); code != 429 {
		t.Fatalf("reserve request 21 = %d, want 429", code)
	}
}

// Dimensi IP: banyak akun dari IP yang sama berbagi plafon IP
// (3x plafon akun). TTS plafon IP 90/menit: 3 akun x30 menghabiskan,
// akun keempat langsung 429 walau kuota akunnya masih penuh.
func TestExpensiveRateLimitIPDimension(t *testing.T) {
	_, ts := reset(t)
	for u := 0; u < 3; u++ {
		access, _, _ := register(t, ts, fmt.Sprintf("ipburst%d@example.com", u))
		for i := 0; i < 30; i++ {
			code, _, _ := do(t, ts, "POST", "/v1/tts/synthesize", access,
				map[string]any{"text": "hello"}, nil)
			if code == 429 {
				t.Fatalf("user %d request %d already 429", u, i+1)
			}
		}
	}
	access, _, _ := register(t, ts, "ipburst4@example.com")
	code, body, _ := do(t, ts, "POST", "/v1/tts/synthesize", access,
		map[string]any{"text": "hello"}, nil)
	if code != 429 {
		t.Fatalf("4th account same IP = %d (%v), want 429", code, body)
	}
}

// SECURITY_GATE item 21 (docs/bmad/78): alert overview dari tabel
// nyata — budget habis, webhook order tak dikenal, token reuse,
// signature webhook invalid. DB bersih = alerts kosong (array).
func TestAdminOverviewAlerts(t *testing.T) {
	s, ts := reset(t)
	ctx := context.Background()
	now := time.Now().UTC()
	base := time.Date(now.Year(), now.Month(), now.Day(), 12, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return base }
	admin := makeAdmin(t, ts)

	alertCodes := func() map[string]string {
		t.Helper()
		code, body, raw := do(t, ts, "GET", "/v1/admin/overview", admin, nil, nil)
		if code != 200 {
			t.Fatalf("overview = %d %s", code, raw)
		}
		rawAlerts, ok := body["alerts"].([]any)
		if !ok {
			t.Fatalf("alerts bukan array: %v", body["alerts"])
		}
		out := map[string]string{}
		for _, a := range rawAlerts {
			m := a.(map[string]any)
			out[m["code"].(string)] = m["severity"].(string)
		}
		return out
	}
	if got := alertCodes(); len(got) != 0 {
		t.Fatalf("DB bersih alerts = %v, want kosong", got)
	}

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := testPool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("seed: %v", err)
		}
	}
	today := base.Truncate(24 * time.Hour)
	// Budget provider habis hari ini (spent = budget).
	exec(`UPDATE provider_configs SET daily_budget_micro_usd=1000000, cost_per_minute_micro_usd=1000
	      WHERE capability='realtime_conversation' AND provider_key='gemini_live'`)
	exec(`INSERT INTO provider_daily_spend(spend_date,capability,provider_key,spent_micro_usd)
	      VALUES($1,'realtime_conversation','gemini_live',1000000)`, today)
	// Webhook untuk order tak dikenal.
	exec(`INSERT INTO payment_webhook_events(id,provider,provider_order_id,transaction_status,payload_hash,payload,created_at)
	      VALUES($1,'midtrans','ORDER-ASING','settlement',$2,'{}'::jsonb,$3)`,
		platform.NewUUID(), platform.NewUUID(), base.Add(-time.Hour))
	// Token reuse + 3 signature invalid.
	exec(`INSERT INTO audit_log(id,action,target,created_at) VALUES($1,'auth.token_reuse_detected','x',$2)`,
		platform.NewUUID(), base.Add(-time.Hour))
	for i := 0; i < 3; i++ {
		exec(`INSERT INTO audit_log(id,action,target,created_at) VALUES($1,'payment.webhook_invalid_signature','x',$2)`,
			platform.NewUUID(), base.Add(-time.Hour))
	}

	got := alertCodes()
	want := map[string]string{
		"provider_budget_exhausted":         "critical",
		"payment_webhook_unknown_order":     "warning",
		"auth_token_reuse":                  "critical",
		"payment_webhook_invalid_signature": "warning",
	}
	for code, sev := range want {
		if got[code] != sev {
			t.Fatalf("alert %s = %q, want %q (semua: %v)", code, got[code], sev, got)
		}
	}
}
