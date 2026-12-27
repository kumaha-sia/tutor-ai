package httpapi

// Regression tests for audit 47/48/50 fixes: age gate, relative
// estimatedLevel, voice replay bounds, grant idempotency/duration,
// IDR pricing, provider guards, rate limits, audit IP/UA, retention.

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/fakegemini"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

func TestAudit47AgeGateUnit(t *testing.T) {
	now := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
	cases := []struct {
		dob string
		ok  bool
	}{
		{"2010-12-26", true},  // exactly 16 today
		{"2010-12-27", false}, // 16 tomorrow
		{"2015-01-01", false},
		{"2000-01-01", true},
		{"", false},
		{"26-12-2010", false},
		{"2010-13-01", false},
		{"2999-01-01", false},
		{"1800-01-01", false},
	}
	for _, c := range cases {
		if got := dateOfBirthError(c.dob, now) == ""; got != c.ok {
			t.Fatalf("dateOfBirthError(%q) ok=%v, want %v", c.dob, got, c.ok)
		}
	}
	if msg := newPasswordError(strings.Repeat("a", 129)); msg == "" {
		t.Fatal("password 129 karakter harus ditolak")
	}
	if msg := newPasswordError(strings.Repeat("a", 128)); msg != "" {
		t.Fatalf("password 128 karakter harus diterima: %s", msg)
	}
}

func TestAudit48EstimatedLevelRelative(t *testing.T) {
	cases := []struct {
		typ   string
		score int
		want  string
	}{
		{"level-a1", 100, "A1"}, // never B2/C1 from an A1 bank
		{"level-a1", 70, "A1"},
		{"level-a1", 69, "Pre-A1"},
		{"level-a1", 10, "Pre-A1"},
		{"level-b1", 90, "B1"},
		{"level-b1", 55, "A2"},
		{"level-b1", 30, "A1"},
		{"level-c1", 100, "C1"},
		{"level-c1", 60, "B2"},
		{"placement", 95, "B2"}, // mixed bank keeps absolute map
		{"periodic-review", 40, "A1"},
	}
	for _, c := range cases {
		if got := estimatedLevelFor(c.typ, c.score); got != c.want {
			t.Fatalf("estimatedLevelFor(%s,%d)=%s, want %s", c.typ, c.score, got, c.want)
		}
	}
}

func TestAudit47PriceLabelIDR(t *testing.T) {
	if got := priceLabel("IDR", 49000); got != "Rp49.000" {
		t.Fatalf("priceLabel IDR 49000 = %q", got)
	}
	if got := priceLabel("IDR", 399000); got != "Rp399.000" {
		t.Fatalf("priceLabel IDR 399000 = %q", got)
	}
	if got := priceLabel("IDR", 0); got != "Rp0" {
		t.Fatalf("priceLabel IDR 0 = %q", got)
	}
	if got := priceLabel("USD", 499); got != "$4.99" {
		t.Fatalf("priceLabel USD = %q", got)
	}
}

func TestAudit47RegisterAgeGate(t *testing.T) {
	_, ts := reset(t)
	under := time.Now().UTC().AddDate(-15, 0, 0).Format("2006-01-02")
	code, body, raw := do(t, ts, "POST", "/v1/auth/register", "", map[string]any{
		"name": "Muda", "email": "muda@example.com",
		"password": "kata-sandi-kuat-1", "dateOfBirth": under}, nil)
	if code != 400 || !strings.Contains(raw, "dateOfBirth") {
		t.Fatalf("register <16 harus 400 dateOfBirth, dapat %d %s", code, raw)
	}
	_ = body
	code, _, raw = do(t, ts, "POST", "/v1/auth/register", "", map[string]any{
		"name": "Tanpa", "email": "tanpa@example.com",
		"password": "kata-sandi-kuat-1"}, nil)
	if code != 400 || !strings.Contains(raw, "dateOfBirth") {
		t.Fatalf("register tanpa DOB harus 400, dapat %d %s", code, raw)
	}
	exact := time.Now().UTC().AddDate(-16, 0, 0).Format("2006-01-02")
	code, body, raw = do(t, ts, "POST", "/v1/auth/register", "", map[string]any{
		"name": "Pas", "email": "pas@example.com",
		"password": "kata-sandi-kuat-1", "dateOfBirth": exact}, nil)
	if code != 201 {
		t.Fatalf("register tepat 16 harus 201, dapat %d %s", code, raw)
	}
	if body["user"].(map[string]any)["dateOfBirth"] != exact {
		t.Fatalf("dateOfBirth tidak tersimpan/terkirim: %v", body["user"])
	}
}

func TestAudit47GrantIdempotentAndDuration(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "grant47@example.com")
	admin := adminToken(t, ts)
	until := time.Now().UTC().AddDate(0, 0, 365).Format(time.RFC3339)
	grant := func(until string, headers map[string]string) (int, map[string]any, string) {
		return do(t, ts, "POST", "/v1/admin/users/"+userID+"/grant-plan", admin,
			map[string]any{"planId": "premium", "until": until, "reason": "audit47"}, headers)
	}
	// until beyond 366 days is refused.
	code, _, raw := grant(time.Now().UTC().AddDate(0, 0, 400).Format(time.RFC3339), nil)
	if code != 422 {
		t.Fatalf("grant until >366 hari harus 422, dapat %d %s", code, raw)
	}
	code, body, raw := grant(until, map[string]string{"Idempotency-Key": "grant-47"})
	if code != 201 || body["grantedSeconds"].(float64) != 18000 {
		t.Fatalf("grant 365 hari plan bulanan %d %s", code, raw)
	}
	// Identical retry (double-click) replays without double grant.
	code, body, raw = grant(until, map[string]string{"Idempotency-Key": "grant-47"})
	if code != 200 || body["idempotentReplay"] != true || body["grantedSeconds"].(float64) != 0 {
		t.Fatalf("grant replay harus 200 tanpa detik baru, dapat %d %s", code, raw)
	}
	var ents, grants int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM entitlements WHERE user_id=$1 AND plan_slug='premium' AND source='manual_grant'`, userID).Scan(&ents)
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM quota_ledger q JOIN entitlements e ON e.id=q.entitlement_id WHERE q.user_id=$1 AND q.kind='grant' AND q.seconds=18000 AND e.source='manual_grant'`, userID).Scan(&grants)
	if ents != 1 || grants != 1 {
		t.Fatalf("entitlements=%d grants=%d, want 1/1", ents, grants)
	}
	// A different overlapping grant conflicts instead of stacking.
	code, _, raw = grant(time.Now().UTC().AddDate(0, 0, 30).Format(time.RFC3339), nil)
	if code != 409 {
		t.Fatalf("grant tumpang-tindih beda harus 409, dapat %d %s", code, raw)
	}
	// Subscription copy is honest: manual grant never auto-renews,
	// and the 365-day monthly-plan grant refills monthly.
	_, sub, _ := do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if sub["renewalDate"] != nil || sub["autoRenew"] != false || sub["accessUntil"] == nil {
		t.Fatalf("renewal manual grant tidak jujur: %v", sub)
	}
	nextMonth := time.Date(time.Now().UTC().Year(), time.Now().UTC().Month(), 1, 0, 0, 0, 0, time.UTC).
		AddDate(0, 1, 0).Format("2006-01-02")
	if sub["resetDate"] != nextMonth {
		t.Fatalf("resetDate grant panjang = %v, want refill bulanan %s", sub["resetDate"], nextMonth)
	}
	if sub["invoicesNote"] == nil || sub["invoicesNote"] == "" {
		t.Fatalf("invoicesNote harus jujur: %v", sub)
	}
	// Audit row carries IP/UA.
	_, auditBody, _ := do(t, ts, "GET", "/v1/admin/audit-log?limit=10", admin, nil, nil)
	found := false
	for _, item := range auditBody["items"].([]any) {
		m := item.(map[string]any)
		if m["action"] == "entitlement.grant" && m["ipAddress"] != "" {
			found = true
		}
	}
	if !found {
		t.Fatalf("audit entitlement.grant tanpa ipAddress: %v", auditBody)
	}
}

func TestAudit47VoiceReplayBounded(t *testing.T) {
	s, ts, _ := setupVoice(t, fakegemini.ModeNormal)
	access, _, userID := register(t, ts, "replay47@example.com")
	grantConsent(t, ts, access)
	code, body, raw := createSession(t, ts, access, "replay-47",
		map[string]any{"requestedSeconds": 120})
	if code != 201 {
		t.Fatalf("create %d %s", code, raw)
	}
	var resExpires time.Time
	_ = testPool.QueryRow(context.Background(),
		`SELECT expires_at FROM quota_reservations WHERE id=$1`,
		body["reservationId"].(string)).Scan(&resExpires)
	// Replay must not extend the reservation deadline.
	code, body2, raw := createSession(t, ts, access, "replay-47", nil)
	if code != 200 || body2["idempotentReplay"] != true || body2["status"] != "reserved" {
		t.Fatalf("replay %d %s", code, raw)
	}
	var resExpires2 time.Time
	_ = testPool.QueryRow(context.Background(),
		`SELECT expires_at FROM quota_reservations WHERE id=$1`,
		body["reservationId"].(string)).Scan(&resExpires2)
	if !resExpires2.Equal(resExpires) {
		t.Fatalf("replay memperpanjang reservasi: %v -> %v", resExpires, resExpires2)
	}
	if body2["streamTokenExpiresAt"].(string) > resExpires.UTC().Format(time.RFC3339) {
		t.Fatalf("token replay melewati deadline reservasi: %v > %v",
			body2["streamTokenExpiresAt"], resExpires)
	}
	// Revoked consent blocks replay token reissue.
	code, _, raw = do(t, ts, "POST", "/v1/me/consents", access,
		map[string]any{"kind": "recording", "granted": false}, nil)
	if code != 200 {
		t.Fatalf("revoke consent %d %s", code, raw)
	}
	code, body3, _ := createSession(t, ts, access, "replay-47", nil)
	if code != 403 || errCode(body3) != "CONSENT_REQUIRED" {
		t.Fatalf("replay sesudah consent dicabut harus 403, dapat %d %v", code, body3)
	}
	_ = s
	_ = userID
}

func TestAudit47ProviderGuardsAndSeed(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "guard47@example.com")
	// Generic reservation for adapter-less capability: 503, no debit.
	code, body, _ := do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"capability": "pronunciation_assessment", "requestedSeconds": 120}, nil)
	if code != 503 {
		t.Fatalf("reservasi pronunciation tanpa adapter harus 503, dapat %d %v", code, body)
	}
	// Seed: fallback/speech providers disabled, Gemini rows enabled.
	rows, err := testPool.Query(context.Background(),
		`SELECT provider_key,enabled FROM provider_configs`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	enabled := map[string]bool{}
	for rows.Next() {
		var key string
		var en bool
		if err := rows.Scan(&key, &en); err != nil {
			t.Fatal(err)
		}
		enabled[key] = en
	}
	for _, key := range []string{"openai_realtime_mini", "azure_pronunciation", "cartesia_tts"} {
		if enabled[key] {
			t.Fatalf("provider fallback/speech %s harus seed disabled sampai admin enable+key", key)
		}
	}
	if !enabled["gemini_live"] || !enabled["gemini_text"] {
		t.Fatalf("provider gemini harus enabled: %v", enabled)
	}
	// Plans are IDR.
	_, plans, _ := do(t, ts, "GET", "/v1/plans", "", nil, nil)
	for _, item := range plans["items"].([]any) {
		p := item.(map[string]any)
		if p["id"] == "premium" &&
			(p["amountMinor"].(float64) != 49000 || p["currency"] != "IDR" || p["priceLabel"] != "Rp49.000") {
			t.Fatalf("plan premium bukan Rp49.000: %v", p)
		}
	}
}

func TestAudit47RetentionPurge(t *testing.T) {
	s, ts := reset(t)
	_, _, userID := register(t, ts, "purge47@example.com")
	ctx := context.Background()
	old := time.Now().AddDate(0, 0, -100)
	if _, err := testPool.Exec(ctx, `INSERT INTO webhook_events(external_event_id,provider_key,seconds,created_at)
		VALUES('old-ev','gemini_live',1,$1),('new-ev','gemini_live',1,now())`, old); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO auth_codes(id,user_id,kind,code_hash,expires_at,created_at)
		VALUES($3,$1,'verify','\x00',$2,$2)`, userID, old, platform.NewUUID()); err != nil {
		t.Fatal(err)
	}
	s.purgeRetention(ctx)
	var webhooks, codes int
	_ = testPool.QueryRow(ctx, `SELECT COUNT(*) FROM webhook_events`).Scan(&webhooks)
	_ = testPool.QueryRow(ctx, `SELECT COUNT(*) FROM auth_codes WHERE user_id=$1`, userID).Scan(&codes)
	if webhooks != 1 || codes != 0 {
		t.Fatalf("purge: webhook_events=%d auth_codes=%d, want 1/0", webhooks, codes)
	}
}

func TestAudit47PublicRateLimit(t *testing.T) {
	_, ts := reset(t)
	// 120/min public bucket: the 121st plans request is limited.
	limited := false
	for i := 0; i < 130; i++ {
		code, _, _ := do(t, ts, "GET", "/v1/plans", "", nil, nil)
		if code == 429 {
			limited = true
			break
		}
		if code != 200 {
			t.Fatalf("plans ke-%d = %d", i, code)
		}
	}
	if !limited {
		t.Fatal("endpoint publik /v1/plans tidak kena rate limit")
	}
}
