package httpapi

// Regresi audit push/profile/analitik (H1, M1-M4, L1-L4): kontrak
// deepLink payload, default notifikasi satu sumber, kind system
// transaksional, copy/enum analitik, produsen recommendation,
// rotasi scheduler, timezone kosong, bahasa welcome.

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// H1: setiap kind punya deepLink allowlist dan payload Expo+FCM
// membawanya di data (kontrak parseNotificationPayload mobile).
func TestPushPayloadDeepLinkContract(t *testing.T) {
	want := map[string]string{
		"reminder": "home", "streak": "home", "recommendation": "home",
		"review": "review", "subscription": "subscription",
		"payment": "subscription", "product": "inbox", "system": "inbox",
	}
	for kind, link := range want {
		if got := deepLinkForKind(kind); got != link {
			t.Fatalf("deepLinkForKind(%q) = %q, want %q", kind, got, link)
		}
		msg := pushMessage{
			Token: "tok", Title: "t", Body: "b", Kind: kind,
			NotificationID: "n-1", DeepLink: deepLinkForKind(kind),
		}
		expo := expoPushPayload(msg)
		data, ok := expo[0]["data"].(map[string]string)
		if !ok || data["deepLink"] != link || data["kind"] != kind ||
			data["notificationId"] != "n-1" {
			t.Fatalf("expo payload %s data = %v", kind, expo[0]["data"])
		}
		fcm := fcmPushPayload(msg)["message"].(map[string]any)
		fdata, ok := fcm["data"].(map[string]string)
		if !ok || fdata["deepLink"] != link || fdata["kind"] != kind {
			t.Fatalf("fcm payload %s data = %v", kind, fcm["data"])
		}
	}
	// DeepLink kosong tetap terisi dari kind (tidak pernah hilang).
	if got := pushData(pushMessage{Kind: "review"})["deepLink"]; got != "review" {
		t.Fatalf("pushData fallback deepLink = %q", got)
	}
}

// M1: default server = default UI (19:00, productUpdates off).
func TestDefaultNotificationPrefsMatchUI(t *testing.T) {
	p := defaultNotificationPrefs()
	if p.ReminderTime != "19:00" || p.ProductUpdates ||
		!p.Reminders || !p.Recommendations || !p.Subscription {
		t.Fatalf("default prefs = %+v", p)
	}
}

// M2: system tidak digerbangi marketing/preferensi; product tetap.
func TestPushCategorySystemTransactional(t *testing.T) {
	off := notificationPrefs{} // semua kategori mati
	if !pushCategoryAllowed("system", off, false) {
		t.Fatal("system harus lolos tanpa marketing consent")
	}
	if pushCategoryAllowed("product", off, false) {
		t.Fatal("product tanpa consent/pref harus tertahan")
	}
	on := defaultNotificationPrefs()
	on.ProductUpdates = true
	if pushCategoryAllowed("product", on, false) {
		t.Fatal("product tanpa marketing consent harus tertahan")
	}
	if !pushCategoryAllowed("product", on, true) {
		t.Fatal("product dengan pref+consent harus lolos")
	}
}

// M3: enum property source/surface/kind/deepLink terkunci.
func TestAnalyticsEnumProperties(t *testing.T) {
	valid := analyticsEventReq{
		Name: "notification_opened", IdempotencyKey: "k1",
		Properties: map[string]json.RawMessage{
			"source":   json.RawMessage(`"notification"`),
			"surface":  json.RawMessage(`"notifications"`),
			"kind":     json.RawMessage(`"system"`),
			"deepLink": json.RawMessage(`"inbox"`),
		},
	}
	if _, _, props, bad := valid.normalized(); len(bad) != 0 || len(props) != 4 {
		t.Fatalf("enum valid ditolak: props=%v bad=%v", props, bad)
	}
	for key, value := range map[string]string{
		"source": "sari", "surface": "bebas", "kind": "promo",
		"deepLink": "https://evil.example",
	} {
		ev := analyticsEventReq{
			Name: "app_opened", IdempotencyKey: "k2",
			Properties: map[string]json.RawMessage{
				key: json.RawMessage(`"` + value + `"`),
			},
		}
		if _, _, _, bad := ev.normalized(); len(bad) != 1 {
			t.Fatalf("enum %s=%q harus ditolak", key, value)
		}
	}
}

// M2/M3: copy consent jujur (pseudonim, menyebut push) + ID/EN.
func TestConsentPolicyCopyHonest(t *testing.T) {
	for _, text := range []string{analyticsPolicyText, analyticsPolicyTextID} {
		if strings.Contains(text, "Anonymous usage") ||
			strings.Contains(text, "penggunaan anonim") {
			t.Fatalf("copy analitik masih mengklaim anonim: %q", text)
		}
	}
	if !strings.Contains(analyticsPolicyText, "pseudonymous") ||
		!strings.Contains(analyticsPolicyTextID, "pseudonim") {
		t.Fatal("copy analitik wajib menyebut pseudonim terikat akun")
	}
	if !strings.Contains(marketingPolicyText, "push") ||
		!strings.Contains(marketingPolicyTextID, "push") {
		t.Fatal("copy marketing wajib menyebut push, bukan hanya email")
	}
	if analyticsPolicyVersion == "analytics-v1" ||
		marketingPolicyVersion == "marketing-v1" {
		t.Fatal("perubahan scope copy wajib menaikkan policy version")
	}
}

// M2+L4: welcome kind system dalam bahasa Accept-Language, dan
// delivery system tidak butuh marketing consent.
func TestWelcomeSystemKindAndLanguage(t *testing.T) {
	s, ts := reset(t)
	code, body, raw := do(t, ts, "POST", "/v1/auth/register", "",
		map[string]any{
			"name": "Sari", "email": "welcome-en@lerivo.test",
			"password": "kata-sandi-kuat-1", "dateOfBirth": "2000-01-01",
		}, map[string]string{"Accept-Language": "en-US,en;q=0.9"})
	if code != 201 {
		t.Fatalf("register en %d %s", code, raw)
	}
	userEN := body["user"].(map[string]any)["id"].(string)
	var kind, title string
	if err := testPool.QueryRow(context.Background(),
		`SELECT kind,title FROM notifications WHERE user_id=$1
		 ORDER BY created_at LIMIT 1`, userEN).Scan(&kind, &title); err != nil {
		t.Fatal(err)
	}
	if kind != "system" || title != "Welcome to LERIVO" {
		t.Fatalf("welcome EN = %q %q, want system/Welcome to LERIVO", kind, title)
	}

	code, body, raw = do(t, ts, "POST", "/v1/auth/register", "",
		map[string]any{
			"name": "Sari", "email": "welcome-id@lerivo.test",
			"password": "kata-sandi-kuat-1", "dateOfBirth": "2000-01-01",
		}, map[string]string{"Accept-Language": "id-ID,id;q=0.9"})
	if code != 201 {
		t.Fatalf("register id %d %s", code, raw)
	}
	userID := body["user"].(map[string]any)["id"].(string)
	if err := testPool.QueryRow(context.Background(),
		`SELECT kind,title FROM notifications WHERE user_id=$1
		 ORDER BY created_at LIMIT 1`, userID).Scan(&kind, &title); err != nil {
		t.Fatal(err)
	}
	if kind != "system" || title != "Selamat datang di LERIVO" {
		t.Fatalf("welcome ID = %q %q", kind, title)
	}
	_ = s
}

// L3+M4: timezone kosong = tidak ada reminder/recommendation UTC;
// sesudah timezone terisi, recommendation adaptive dibuat sekali
// per hari lokal.
func TestReminderWaitsForTimezoneAndRecommendationProducer(t *testing.T) {
	s, ts := reset(t)
	access, _, userID := register(t, ts, "tz-kosong@lerivo.test")
	ctx := context.Background()
	// ReminderTime sudah lewat di zona mana pun hari ini (00:00).
	if code, _, raw := do(t, ts, "PATCH", "/v1/me/preferences", access,
		map[string]any{"notifications": map[string]any{
			"reminders": true, "recommendations": true, "reminderTime": "00:00",
		}}, nil); code != 200 {
		t.Fatalf("prefs %d %s", code, raw)
	}
	if _, err := testPool.Exec(ctx,
		`UPDATE learner_profiles SET timezone='' WHERE user_id=$1`,
		userID); err != nil {
		t.Fatal(err)
	}
	if err := s.evaluateReminderNudges(ctx, userID); err != nil {
		t.Fatal(err)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM notifications
		WHERE user_id=$1 AND kind IN ('reminder','streak','review','recommendation')`,
		userID); n != 0 {
		t.Fatalf("nudge tanpa timezone = %d, want 0", n)
	}
	// Timezone terisi: recommendation dari adaptive recommendation.
	if _, err := testPool.Exec(ctx,
		`UPDATE learner_profiles SET timezone='Asia/Jakarta' WHERE user_id=$1`,
		userID); err != nil {
		t.Fatal(err)
	}
	if err := s.evaluateReminderNudges(ctx, userID); err != nil {
		t.Fatal(err)
	}
	if err := s.evaluateReminderNudges(ctx, userID); err != nil {
		t.Fatal(err)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM notifications
		WHERE user_id=$1 AND kind='recommendation'`, userID); n != 1 {
		t.Fatalf("recommendation = %d, want tepat 1 per hari", n)
	}
	var body string
	if err := testPool.QueryRow(ctx, `SELECT body FROM notifications
		WHERE user_id=$1 AND kind='recommendation'`, userID).Scan(&body); err != nil {
		t.Fatal(err)
	}
	if body == "" {
		t.Fatal("body recommendation kosong")
	}
}

// L2: kandidat scheduler berotasi keyset, bukan selalu batch pertama.
func TestPushSchedulerCandidatesRotate(t *testing.T) {
	s, ts := reset(t)
	ctx := context.Background()
	var ids []string
	for _, email := range []string{
		"rot-a@lerivo.test", "rot-b@lerivo.test", "rot-c@lerivo.test",
	} {
		_, _, id := register(t, ts, email)
		ids = append(ids, id)
	}
	first, err := s.pushSchedulerCandidates(ctx, "", 2)
	if err != nil || len(first) != 2 {
		t.Fatalf("batch pertama = %v err=%v", first, err)
	}
	rest, err := s.pushSchedulerCandidates(ctx, first[len(first)-1], 2)
	if err != nil || len(rest) != 1 {
		t.Fatalf("batch lanjutan = %v err=%v, want sisa 1", rest, err)
	}
	seen := map[string]bool{}
	for _, id := range append(first, rest...) {
		if seen[id] {
			t.Fatalf("kandidat dobel dalam rotasi: %v", append(first, rest...))
		}
		seen[id] = true
	}
	for _, id := range ids {
		if !seen[id] {
			t.Fatalf("pengguna %s tidak terjangkau rotasi", id)
		}
	}
}
