package httpapi

// Push + analitik (docs/bmad/63-64): PostgreSQL nyata + fake
// Expo/FCM setia protokol. Registrasi/pindah pemilik/cap, opt-out,
// reminder timezone/dedupe, streak/review, payment/grant -> delivery,
// retry/invalid/not-configured, consent/allowlist/replay analitik,
// funnel/retensi admin, export/delete/purge.

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

type fakePushSender struct {
	mu       sync.Mutex
	sent     []pushMessage
	errs     []error
	receipts map[string]pushReceipt
	seq      int
}

func (f *fakePushSender) Send(_ context.Context, _ pushProviderConfig, msg pushMessage) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.sent = append(f.sent, msg)
	if len(f.errs) > 0 {
		err := f.errs[0]
		f.errs = f.errs[1:]
		return "", err
	}
	f.seq++
	return fmt.Sprintf("ticket-%d", f.seq), nil
}

func (f *fakePushSender) Receipt(_ context.Context, _ pushProviderConfig, ticketID string) (pushReceipt, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if receipt, ok := f.receipts[ticketID]; ok {
		return receipt, nil
	}
	return pushReceipt{Done: true, Detail: "ok"}, nil
}

func (f *fakePushSender) sentCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.sent)
}

func expoToken(n int) string { return fmt.Sprintf("ExponentPushToken[test-token-%d]", n) }

func registerDevice(t *testing.T, ts *httptest.Server, access, token, platformName string) (int, map[string]any, string) {
	t.Helper()
	return do(t, ts, "PUT", "/v1/me/push-devices", access, map[string]any{
		"token": token, "platform": platformName,
	}, nil)
}

func scalarInt(t *testing.T, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := testPool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatalf("scalar %q: %v", sql, err)
	}
	return n
}

func notifyDirect(t *testing.T, s *Server, userID, kind, title, body string) {
	t.Helper()
	ctx := context.Background()
	tx, err := testPool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if err := s.notify(ctx, tx, userID, kind, title, body); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
}

func setPushProviderEnabled(t *testing.T, key string, enabled bool) {
	t.Helper()
	if _, err := testPool.Exec(context.Background(),
		`UPDATE provider_configs SET enabled=$2 WHERE capability='push_notifications' AND provider_key=$1`,
		key, enabled); err != nil {
		t.Fatal(err)
	}
}

func TestPushDeviceLifecycle(t *testing.T) {
	_, ts := reset(t)
	accessA, _, _ := register(t, ts, "push-a@lerivo.test")
	accessB, _, userB := register(t, ts, "push-b@lerivo.test")

	// Validasi: token/platform/provider tidak cocok ditolak.
	for _, body := range []map[string]any{
		{"token": "bukan token!", "platform": "android"},
		{"token": expoToken(1), "platform": "web"},
		{"token": expoToken(1), "provider": "fcm", "platform": "android"},
		{"token": "pendek", "provider": "fcm", "platform": "android"},
		{"token": expoToken(1), "platform": "android", "permission": "maybe"},
	} {
		if code, _, raw := do(t, ts, "PUT", "/v1/me/push-devices", accessA, body, nil); code != 400 {
			t.Fatalf("registrasi invalid %v = %d %s, want 400", body, code, raw)
		}
	}

	code, body, raw := registerDevice(t, ts, accessA, expoToken(1), "android")
	if code != 200 || body["configured"] != false || strings.Contains(raw, expoToken(1)) {
		t.Fatalf("register device = %d %s", code, raw)
	}
	deviceID := body["id"].(string)
	// QA 67: last4 dari isi token, kurung tutup Expo tidak ikut.
	if body["tokenLast4"] != "en-1" {
		t.Fatalf("tokenLast4 = %v, want en-1", body["tokenLast4"])
	}
	_, status, _ := do(t, ts, "GET", "/v1/me/push-status", accessA, nil, nil)
	if status["configured"] != false || len(status["devices"].([]any)) != 1 ||
		len(status["providers"].([]any)) != 0 {
		t.Fatalf("push-status A = %v", status)
	}

	// Token sama pindah pemilik ke login terakhir.
	code, body, _ = registerDevice(t, ts, accessB, expoToken(1), "ios")
	if code != 200 || body["id"] != deviceID {
		t.Fatalf("pindah pemilik = %d %v", code, body)
	}
	_, status, _ = do(t, ts, "GET", "/v1/me/push-status", accessA, nil, nil)
	if len(status["devices"].([]any)) != 0 {
		t.Fatalf("device masih di A: %v", status)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices WHERE user_id=$1`, userB); n != 1 {
		t.Fatalf("device B = %d, want 1", n)
	}

	// Cap 10 aktif: registrasi ke-11 me-revoke tertua.
	for i := 2; i <= 11; i++ {
		if code, _, raw := registerDevice(t, ts, accessB, expoToken(i), "android"); code != 200 {
			t.Fatalf("register cap %d = %d %s", i, code, raw)
		}
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices WHERE user_id=$1 AND status='active'`, userB); n != 10 {
		t.Fatalf("aktif sesudah cap = %d, want 10", n)
	}
	var firstStatus string
	_ = testPool.QueryRow(context.Background(),
		`SELECT status FROM push_devices WHERE id=$1`, deviceID).Scan(&firstStatus)
	if firstStatus != "revoked" {
		t.Fatalf("device tertua status = %s, want revoked", firstStatus)
	}

	// DELETE tanpa oracle: milik orang lain / tidak ada / malformed
	// semua 200 revoked:true, yang bukan miliknya tidak tersentuh.
	var victimID string
	_ = testPool.QueryRow(context.Background(),
		`SELECT id FROM push_devices WHERE user_id=$1 AND status='active' LIMIT 1`, userB).Scan(&victimID)
	for _, id := range []string{victimID, platform.NewUUID(), "bukan-uuid"} {
		code, body, _ = do(t, ts, "DELETE", "/v1/me/push-devices/"+id, accessA, nil, nil)
		if code != 200 || body["revoked"] != true {
			t.Fatalf("delete oracle %s = %d %v", id, code, body)
		}
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices WHERE id=$1 AND status='active'`, victimID); n != 1 {
		t.Fatal("device orang lain ikut tercabut")
	}
	// Pemilik menghapus sendiri.
	if code, _, _ := do(t, ts, "DELETE", "/v1/me/push-devices/"+victimID, accessB, nil, nil); code != 200 {
		t.Fatalf("delete sendiri = %d", code)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices WHERE id=$1 AND status='revoked'`, victimID); n != 1 {
		t.Fatal("delete sendiri tidak merevoke")
	}

	// Permission denied tersimpan enabled=false.
	code, body, _ = do(t, ts, "PUT", "/v1/me/push-devices", accessB, map[string]any{
		"token": expoToken(99), "platform": "android", "permission": "denied",
		"deviceName": "Pixel", "appVersion": "1.2.3", "timezone": "Asia/Jakarta",
	}, nil)
	if code != 200 || body["enabled"] != false || body["deviceName"] != "Pixel" {
		t.Fatalf("permission denied = %d %v", code, body)
	}

	// Logout mencabut device sesi itu.
	_, body, _ = registerDevice(t, ts, accessB, expoToken(100), "android")
	logoutDevice := body["id"].(string)
	if code, _, _ := do(t, ts, "POST", "/v1/auth/logout", accessB, nil, nil); code != 204 {
		t.Fatalf("logout = %d", code)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices WHERE id=$1 AND status='revoked'`, logoutDevice); n != 1 {
		t.Fatal("logout tidak mencabut device sesi")
	}
}

func TestPushDeliveryWorker(t *testing.T) {
	s, ts := reset(t)
	admin := makeAdmin(t, ts)
	access, _, userID := register(t, ts, "worker@lerivo.test")
	fake := &fakePushSender{receipts: map[string]pushReceipt{}}
	s.pushSender = fake
	if code, _, raw := registerDevice(t, ts, access, expoToken(1), "android"); code != 200 {
		t.Fatalf("register device %d %s", code, raw)
	}

	// Belum konfigurasi: grant membuat inbox + delivery skipped.
	grantPlan(t, ts, admin, userID, "premium")
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries
		WHERE user_id=$1 AND status='skipped' AND skip_reason='not_configured'`, userID); n != 1 {
		t.Fatalf("delivery not_configured = %d, want 1", n)
	}
	s.processPushDeliveries(context.Background())
	if fake.sentCount() != 0 {
		t.Fatal("push terkirim padahal belum konfigurasi")
	}

	// Admin enable expo: ready tanpa key, adapter terdaftar; fcm belum.
	code, _, raw := do(t, ts, "PUT", "/v1/admin/providers/push_notifications/expo_push", admin,
		map[string]any{"enabled": true}, nil)
	if code != 200 {
		t.Fatalf("enable expo = %d %s", code, raw)
	}
	_, providers, _ := do(t, ts, "GET", "/v1/admin/providers", admin, nil, nil)
	found := map[string]map[string]any{}
	for _, capAny := range providers["capabilities"].([]any) {
		capMap := capAny.(map[string]any)
		if capMap["capability"] == "push_notifications" {
			for _, pAny := range capMap["providers"].([]any) {
				p := pAny.(map[string]any)
				found[p["providerKey"].(string)] = p
			}
		}
	}
	if found["expo_push"]["ready"] != true || found["expo_push"]["adapterRegistered"] != true ||
		found["fcm"]["ready"] != false || found["fcm"]["adapterRegistered"] != true {
		t.Fatalf("provider push ready = %v", found)
	}
	_, status, _ := do(t, ts, "GET", "/v1/me/push-status", access, nil, nil)
	if status["configured"] != true || len(status["providers"].([]any)) != 1 {
		t.Fatalf("push-status sesudah enable = %v", status)
	}

	// Kirim sukses: ticket + receipt pending.
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	s.processPushDeliveries(context.Background())
	if fake.sentCount() != 1 || fake.sent[0].Token != expoToken(1) {
		t.Fatalf("fake sent = %+v", fake.sent)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries
		WHERE user_id=$1 AND status='sent' AND provider_ticket_id='ticket-1'
		  AND receipt_status='pending'`, userID); n != 1 {
		t.Fatal("delivery sent/ticket tidak tercatat")
	}

	// Opt-out kategori: tidak ada delivery baru.
	if code, _, raw := do(t, ts, "PATCH", "/v1/me/preferences", access, map[string]any{
		"notifications": map[string]any{"subscription": false},
	}, nil); code != 200 {
		t.Fatalf("patch prefs %d %s", code, raw)
	}
	before := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries WHERE user_id=$1`, userID)
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries WHERE user_id=$1`, userID); n != before {
		t.Fatal("delivery dibuat padahal subscription opt-out")
	}
	// Opt-out sesudah enqueue menghentikan kirim di worker.
	if code, _, _ := do(t, ts, "PATCH", "/v1/me/preferences", access, map[string]any{
		"notifications": map[string]any{"subscription": true},
	}, nil); code != 200 {
		t.Fatal("patch prefs on")
	}
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	if code, _, _ := do(t, ts, "PATCH", "/v1/me/preferences", access, map[string]any{
		"notifications": map[string]any{"subscription": false},
	}, nil); code != 200 {
		t.Fatal("patch prefs off lagi")
	}
	s.processPushDeliveries(context.Background())
	if fake.sentCount() != 1 {
		t.Fatal("worker mengirim sesudah opt-out")
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries
		WHERE user_id=$1 AND status='skipped' AND skip_reason='opted_out'`, userID); n != 1 {
		t.Fatal("delivery opted_out tidak tercatat")
	}
	if code, _, _ := do(t, ts, "PATCH", "/v1/me/preferences", access, map[string]any{
		"notifications": map[string]any{"subscription": true},
	}, nil); code != 200 {
		t.Fatal("patch prefs on lagi")
	}

	// Retry backoff lalu sukses.
	fake.errs = []error{&pushSendError{retryable: true, msg: "expo http 503"}}
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	s.processPushDeliveries(context.Background())
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries
		WHERE user_id=$1 AND status='pending' AND attempts=1 AND next_attempt_at>now()`, userID); n != 1 {
		t.Fatal("retry tidak terjadwal backoff")
	}
	_, _ = testPool.Exec(context.Background(),
		`UPDATE push_deliveries SET next_attempt_at=now()-interval '1 minute'
		 WHERE user_id=$1 AND status='pending'`, userID)
	s.processPushDeliveries(context.Background())
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries
		WHERE user_id=$1 AND status='sent' AND attempts=2`, userID); n != 1 {
		t.Fatal("retry kedua tidak terkirim")
	}

	// Token invalid saat kirim: device dinonaktifkan.
	fake.errs = []error{&pushSendError{invalid: true, msg: "expo DeviceNotRegistered"}}
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	s.processPushDeliveries(context.Background())
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices
		WHERE user_id=$1 AND status='invalid' AND enabled=false`, userID); n != 1 {
		t.Fatal("device invalid tidak dinonaktifkan")
	}
	if code, _, _ := registerDevice(t, ts, access, expoToken(1), "android"); code != 200 {
		t.Fatal("re-register sesudah invalid")
	}

	// Receipt DeviceNotRegistered juga menonaktifkan.
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	s.processPushDeliveries(context.Background())
	var ticket string
	_ = testPool.QueryRow(context.Background(), `SELECT provider_ticket_id
		FROM push_deliveries WHERE user_id=$1 AND status='sent'
		ORDER BY created_at DESC LIMIT 1`, userID).Scan(&ticket)
	fake.receipts[ticket] = pushReceipt{Done: true, Invalid: true, Detail: "DeviceNotRegistered"}
	_, _ = testPool.Exec(context.Background(),
		`UPDATE push_deliveries SET sent_at=now()-interval '2 minutes'
		 WHERE provider_ticket_id=$1`, ticket)
	s.processPushReceipts(context.Background())
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices
		WHERE user_id=$1 AND status='invalid'`, userID); n != 1 {
		t.Fatal("receipt invalid tidak menonaktifkan device")
	}
	if code, _, _ := registerDevice(t, ts, access, expoToken(1), "android"); code != 200 {
		t.Fatal("re-register sesudah receipt invalid")
	}

	// Product butuh marketing consent.
	before = scalarInt(t, `SELECT COUNT(*) FROM push_deliveries WHERE user_id=$1`, userID)
	notifyDirect(t, s, userID, "product", "Welcome to LERIVO", "Body")
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries WHERE user_id=$1`, userID); n != before {
		t.Fatal("product push tanpa marketing consent")
	}
	if code, _, raw := do(t, ts, "POST", "/v1/me/consents", access, map[string]any{
		"kind": "marketing", "granted": true,
	}, nil); code != 200 {
		t.Fatalf("marketing consent %d %s", code, raw)
	}
	notifyDirect(t, s, userID, "product", "Welcome to LERIVO", "Body")
	s.processPushDeliveries(context.Background())
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries d
		JOIN notifications n ON n.id=d.notification_id
		WHERE d.user_id=$1 AND n.kind='product' AND d.status='sent'`, userID); n != 1 {
		t.Fatal("product push sesudah marketing consent tidak terkirim")
	}

	// Payment webhook -> notifikasi kind payment + delivery, replay aman.
	fakeGW := fakeMidtrans(t)
	s.cfg.MidtransBaseURL = fakeGW.URL
	defer func() { s.cfg.MidtransBaseURL = "" }()
	if code, _, raw := do(t, ts, "PUT", "/v1/admin/payment-gateway", admin, map[string]any{
		"environment": "sandbox", "enabled": true, "clientKey": "SB-Mid-client-test",
		"serverKey": "SB-Mid-server-test", "signatureSecret": "sig-secret-test-123",
	}, nil); code != 200 {
		t.Fatalf("payment config %d %s", code, raw)
	}
	// Grant premium aktif memblokir checkout baru; pakai pengguna lain.
	access2, _, user2 := register(t, ts, "bayar-push@lerivo.test")
	if code, _, _ := registerDevice(t, ts, access2, expoToken(7), "android"); code != 200 {
		t.Fatal("register device pembayar")
	}
	code, checkout, raw := do(t, ts, "POST", "/v1/me/subscription/checkout", access2,
		map[string]any{"planId": "premium"}, nil)
	if code != 201 {
		t.Fatalf("checkout %d %s", code, raw)
	}
	settle := webhookBody(checkout["providerOrderId"].(string), "settlement", "200",
		"49000.00", "sig-secret-test-123")
	for i := 0; i < 2; i++ {
		if code, _, raw := do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "", settle, nil); code != 200 {
			t.Fatalf("webhook %d %s", code, raw)
		}
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM notifications
		WHERE user_id=$1 AND kind='payment'`, user2); n != 1 {
		t.Fatalf("notifikasi payment = %d, want 1", n)
	}
	s.processPushDeliveries(context.Background())
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries d
		JOIN notifications n ON n.id=d.notification_id
		WHERE d.user_id=$1 AND n.kind='payment' AND d.status='sent'`, user2); n != 1 {
		t.Fatal("delivery payment tidak terkirim tepat sekali")
	}

	// Pagar budget harian: budget = spend hari ini -> skipped.
	_, _ = testPool.Exec(context.Background(), `UPDATE provider_configs
		SET daily_budget_micro_usd=COALESCE((SELECT spent_micro_usd
			FROM provider_daily_spend WHERE capability='push_notifications'
			  AND provider_key='expo_push' AND spend_date=CURRENT_DATE),0)
		WHERE capability='push_notifications' AND provider_key='expo_push'`)
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	s.processPushDeliveries(context.Background())
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries
		WHERE user_id=$1 AND status='skipped' AND skip_reason='budget_exceeded'`, userID); n != 1 {
		t.Fatal("budget_exceeded tidak tercatat")
	}
}

func TestPushSchedulerReminderStreakReview(t *testing.T) {
	s, ts := reset(t)
	jakarta, _ := time.LoadLocation("Asia/Jakarta")
	nowLocal := time.Now().In(jakarta)
	dueTime := nowLocal.Format("15:04")
	today := nowLocal.Format("2006-01-02")
	yesterday := nowLocal.AddDate(0, 0, -1).Format("2006-01-02")
	twoDaysAgo := nowLocal.AddDate(0, 0, -2).Format("2006-01-02")

	setup := func(email, tz, reminderTime string, reminders bool) (string, string) {
		access, _, userID := register(t, ts, email)
		if _, err := testPool.Exec(context.Background(),
			`UPDATE learner_profiles SET timezone=$2 WHERE user_id=$1`, userID, tz); err != nil {
			t.Fatal(err)
		}
		if code, _, raw := do(t, ts, "PATCH", "/v1/me/preferences", access, map[string]any{
			"notifications": map[string]any{"reminders": reminders, "reminderTime": reminderTime},
			"learning":      map[string]any{"dailyGoalMinutes": 20},
		}, nil); code != 200 {
			t.Fatalf("prefs %s %d %s", email, code, raw)
		}
		return access, userID
	}
	kindCount := func(userID, kind string) int {
		return scalarInt(t, `SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND kind=$2`, userID, kind)
	}

	accessReminder, reminderUser := setup("remind@lerivo.test", "Asia/Jakarta", dueTime, true)
	if code, _, _ := registerDevice(t, ts, accessReminder, expoToken(1), "android"); code != 200 {
		t.Fatal("device reminder")
	}
	_, notDueUser := setup("notdue@lerivo.test", "Asia/Jakarta", "23:59", true)
	_, goalUser := setup("goal@lerivo.test", "Asia/Jakarta", dueTime, true)
	_, streakUser := setup("streak@lerivo.test", "Asia/Jakarta", dueTime, true)
	_, reviewUser := setup("review@lerivo.test", "Asia/Jakarta", dueTime, true)
	_, optOutUser := setup("optout@lerivo.test", "Asia/Jakarta", dueTime, false)
	// Timezone yang jam lokalnya belum 19:00.
	otherTZ := "Pacific/Auckland"
	for _, tz := range []string{"Pacific/Auckland", "America/New_York", "Europe/London", "Asia/Tokyo"} {
		loc, _ := time.LoadLocation(tz)
		if time.Now().In(loc).Hour() < 18 {
			otherTZ = tz
			break
		}
	}
	_, tzUser := setup("tz@lerivo.test", otherTZ, "19:00", true)

	ctx := context.Background()
	// Goal tercapai hari ini.
	_, _ = testPool.Exec(ctx, `INSERT INTO learning_activity_events
		(id,user_id,kind,ref,title,duration_seconds)
		VALUES(gen_random_uuid(),$1,'lesson','l1','Lesson',1800)`, goalUser)
	// Streak 2 hari, hari ini belum aktif.
	for _, day := range []string{yesterday, twoDaysAgo} {
		_, _ = testPool.Exec(ctx, `INSERT INTO daily_activity(user_id,activity_date)
			VALUES($1,$2)`, streakUser, day)
	}
	// Review due + goal tercapai (isolasi review saja).
	_, _ = testPool.Exec(ctx, `INSERT INTO learning_activity_events
		(id,user_id,kind,ref,title,duration_seconds)
		VALUES(gen_random_uuid(),$1,'lesson','l1','Lesson',1800)`, reviewUser)
	_, _ = testPool.Exec(ctx, `INSERT INTO saved_vocabulary(user_id,vocabulary_id)
		VALUES($1,'v-confident')`, reviewUser)
	_, _ = testPool.Exec(ctx, `INSERT INTO vocabulary_reviews(user_id,vocabulary_id,due_at)
		VALUES($1,'v-confident',now()-interval '1 hour')`, reviewUser)
	_ = today

	s.schedulePushNotifications(ctx)
	s.schedulePushNotifications(ctx) // tick kedua tidak dobel
	// Lazy inbox read memakai dedupe sama.
	if code, _, raw := do(t, ts, "GET", "/v1/me/notifications", accessReminder, nil, nil); code != 200 {
		t.Fatalf("inbox %d %s", code, raw)
	}

	if n := kindCount(reminderUser, "reminder"); n != 1 {
		t.Fatalf("reminder = %d, want 1", n)
	}
	// Delivery reminder tepat 1; recommendation harian (M4) adalah
	// delivery terpisah yang juga sah untuk pengguna yang sama.
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries d
		JOIN notifications n ON n.id=d.notification_id
		WHERE d.user_id=$1 AND n.kind='reminder'`, reminderUser); n != 1 {
		t.Fatalf("delivery reminder = %d, want 1 (skipped not_configured)", n)
	}
	if n := kindCount(reminderUser, "recommendation"); n != 1 {
		t.Fatalf("recommendation = %d, want 1 per hari", n)
	}
	if nowLocal.Hour() < 23 {
		if n := kindCount(notDueUser, "reminder"); n != 0 {
			t.Fatalf("reminder sebelum jamnya = %d", n)
		}
	}
	if n := kindCount(goalUser, "reminder"); n != 0 {
		t.Fatalf("reminder padahal goal tercapai = %d", n)
	}
	if n := kindCount(streakUser, "streak"); n != 1 {
		t.Fatalf("streak = %d, want 1", n)
	}
	if n := kindCount(streakUser, "reminder"); n != 0 {
		t.Fatalf("streak user juga dapat reminder generik = %d", n)
	}
	if n := kindCount(reviewUser, "review"); n != 1 {
		t.Fatalf("review = %d, want 1", n)
	}
	if n := kindCount(reviewUser, "reminder"); n != 0 {
		t.Fatalf("review user dapat reminder padahal goal tercapai = %d", n)
	}
	if n := kindCount(optOutUser, "reminder"); n != 0 {
		t.Fatalf("reminder padahal opt-out = %d", n)
	}
	if n := kindCount(tzUser, "reminder"); n != 0 {
		t.Fatalf("reminder timezone lain sebelum jam lokal = %d", n)
	}
}

func TestAnalyticsEventsConsentAllowlistReplay(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "analitik@lerivo.test")
	batch := map[string]any{"events": []map[string]any{
		{"idempotencyKey": "k1", "name": "app_opened",
			"properties": map[string]any{"source": "home"}},
		{"eventId": "k2", "eventName": "lesson_completed",
			"properties": map[string]any{
				"lessonId": "l-a1-greetings", "level": "A1",
				"platform": "android", "passed": true,
			}},
	}}
	code, body, raw := do(t, ts, "POST", "/v1/analytics/events", access, batch, nil)
	if code != 403 || errCode(body) != "CONSENT_REQUIRED" {
		t.Fatalf("tanpa consent = %d %s", code, raw)
	}
	if code, _, raw := do(t, ts, "POST", "/v1/me/consents", access, map[string]any{
		"kind": "analytics", "granted": true,
	}, nil); code != 200 {
		t.Fatalf("consent %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "POST", "/v1/analytics/events", access, batch, nil)
	if code != 202 || body["accepted"].(float64) != 2 || body["duplicates"].(float64) != 0 {
		t.Fatalf("batch valid = %d %s", code, raw)
	}
	// Hanya property allowlist yang disimpan (lessonId->lessonSlug).
	// QA 67: kunci terstruktur mobile (platform, passed boolean)
	// ikut disimpan, bukan dibuang diam-diam.
	var propsRaw []byte
	_ = testPool.QueryRow(context.Background(), `SELECT properties FROM analytics_events
		WHERE user_id=$1 AND idempotency_key='k2'`, userID).Scan(&propsRaw)
	var props map[string]any
	_ = json.Unmarshal(propsRaw, &props)
	if props["lessonSlug"] != "l-a1-greetings" || props["level"] != "A1" ||
		props["platform"] != "android" || props["passed"] != "true" {
		t.Fatalf("properties tersimpan = %v", props)
	}
	// Replay dedupe.
	code, body, _ = do(t, ts, "POST", "/v1/analytics/events", access, batch, nil)
	if code != 202 || body["accepted"].(float64) != 0 || body["duplicates"].(float64) != 2 {
		t.Fatalf("replay = %d %v", code, body)
	}
	// Batch invalid ditolak utuh.
	invalid := []map[string]any{
		{"events": []map[string]any{{"idempotencyKey": "x1", "name": "tidak_dikenal"}}},
		{"events": []map[string]any{{"idempotencyKey": "x2", "name": "app_opened",
			"properties": map[string]any{"source": "sari@example.com"}}}},
		{"events": []map[string]any{{"idempotencyKey": "x3", "name": "app_opened",
			"properties": map[string]any{"source": "teks bebas panjang"}}}},
		{"events": []map[string]any{{"idempotencyKey": "x4", "name": "lesson_completed",
			"properties": map[string]any{"level": "XX"}}}},
		{"events": []map[string]any{{"idempotencyKey": "x5", "name": "app_opened", "bebas": "y"}}},
		{"events": []map[string]any{}},
	}
	for _, bad := range invalid {
		if code, _, raw := do(t, ts, "POST", "/v1/analytics/events", access, bad, nil); code != 400 {
			t.Fatalf("batch invalid %v = %d %s, want 400", bad, code, raw)
		}
	}
	many := make([]map[string]any, 51)
	for i := range many {
		many[i] = map[string]any{"idempotencyKey": fmt.Sprintf("m%d", i), "name": "app_opened"}
	}
	if code, _, _ := do(t, ts, "POST", "/v1/analytics/events", access,
		map[string]any{"events": many}, nil); code != 400 {
		t.Fatalf("batch 51 = %d, want 400", code)
	}
	if code, _, _ := do(t, ts, "POST", "/v1/analytics/events", access, map[string]any{
		"events": []map[string]any{{"idempotencyKey": "big", "name": "app_opened",
			"properties": map[string]any{"source": strings.Repeat("a", 70000)}}},
	}, nil); code != 413 {
		t.Fatalf("body >64KiB = %d, want 413", code)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM analytics_events WHERE user_id=$1`, userID); n != 2 {
		t.Fatalf("event tersimpan = %d, want 2", n)
	}
	// Consent dicabut: berhenti diterima.
	if code, _, _ := do(t, ts, "POST", "/v1/me/consents", access, map[string]any{
		"kind": "analytics", "granted": false,
	}, nil); code != 200 {
		t.Fatal("cabut consent")
	}
	if code, _, _ := do(t, ts, "POST", "/v1/analytics/events", access, map[string]any{
		"events": []map[string]any{{"idempotencyKey": "k3", "name": "app_opened"}},
	}, nil); code != 403 {
		t.Fatalf("sesudah cabut consent = %d, want 403", code)
	}
	// Onboarding selesai mencatat onboarding_completed_at.
	if code, _, raw := do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"goals": []string{"work"}, "experience": "beginner", "dailyMinutes": 10,
		"completed": true,
	}, nil); code != 200 {
		t.Fatalf("onboarding %d %s", code, raw)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM learner_profiles
		WHERE user_id=$1 AND onboarding_completed_at IS NOT NULL`, userID); n != 1 {
		t.Fatal("onboarding_completed_at tidak tercatat")
	}
}

func TestAdminAnalyticsFunnelRetention(t *testing.T) {
	_, ts := reset(t)
	admin := makeAdmin(t, ts)
	ctx := context.Background()
	nowUTC := time.Now().UTC()
	created := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day(), 12, 0, 0, 0, time.UTC).
		AddDate(0, 0, -2)
	var userIDs []string
	var learnerAccess string
	for i := 0; i < 6; i++ {
		access, _, userID := register(t, ts, fmt.Sprintf("cohort%d@lerivo.test", i))
		learnerAccess = access
		userIDs = append(userIDs, userID)
		_, _ = testPool.Exec(ctx, `UPDATE users SET created_at=$2 WHERE id=$1`, userID, created)
	}
	for i := 0; i < 4; i++ {
		_, _ = testPool.Exec(ctx, `UPDATE learner_profiles
			SET onboarding_status='selesai',onboarding_completed_at=$2 WHERE user_id=$1`,
			userIDs[i], created.Add(time.Hour))
	}
	for i := 0; i < 2; i++ {
		_, _ = testPool.Exec(ctx, `INSERT INTO lesson_progress
			(user_id,lesson_slug,state,best_score,attempts,completed_at)
			VALUES($1,'l-a1-greetings','selesai',90,1,$2)`,
			userIDs[i], nowUTC.AddDate(0, 0, -1))
	}
	// Voice selesai 1 pengguna.
	var entID string
	_ = testPool.QueryRow(ctx, `SELECT id FROM entitlements WHERE user_id=$1 LIMIT 1`,
		userIDs[0]).Scan(&entID)
	resID, voiceID := platform.NewUUID(), platform.NewUUID()
	_, err := testPool.Exec(ctx, `INSERT INTO quota_reservations
		(id,user_id,entitlement_id,capability,provider_key,reserved_seconds,
		 settled_seconds,spend_date,status,expires_at)
		VALUES($1,$2,$3,'realtime_conversation','gemini_live',120,120,$4,'settled',$5)`,
		resID, userIDs[0], entID, nowUTC.Format("2006-01-02"), nowUTC.Add(time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	_, err = testPool.Exec(ctx, `INSERT INTO voice_sessions
		(id,user_id,reservation_id,provider_key,status,stream_token_hash,
		 stream_token_expires_at,started_at,ended_at,active_seconds,settled_seconds)
		VALUES($1,$2,$3,'gemini_live','ended','\x00',$4,$5,$5,120,120)`,
		voiceID, userIDs[0], resID, nowUTC.Add(time.Hour), nowUTC.AddDate(0, 0, -1))
	if err != nil {
		t.Fatal(err)
	}
	// Premium terbayar + aktif 1 pengguna.
	_, err = testPool.Exec(ctx, `INSERT INTO payment_orders
		(id,user_id,plan_slug,provider_order_id,amount_minor,status,paid_at)
		VALUES($1,$2,'premium','order-cohort-1',49000,'paid',$3)`,
		platform.NewUUID(), userIDs[0], nowUTC.AddDate(0, 0, -1))
	if err != nil {
		t.Fatal(err)
	}
	_, _ = testPool.Exec(ctx, `UPDATE entitlements SET plan_slug='premium',source='midtrans',
		starts_at=$2,ends_at=$3,revoked_at=NULL WHERE id=$1`,
		entID, created, nowUTC.AddDate(0, 1, 0))
	// Retensi D1: 3 dari 6 aktif tepat sehari sesudah daftar.
	d1 := created.AddDate(0, 0, 1).Format("2006-01-02")
	for i := 0; i < 3; i++ {
		_, _ = testPool.Exec(ctx, `INSERT INTO daily_activity(user_id,activity_date)
			VALUES($1,$2)`, userIDs[i], d1)
	}
	// Event + push aggregates.
	for i, name := range []string{"app_opened", "app_opened", "lesson_completed"} {
		_, _ = testPool.Exec(ctx, `INSERT INTO analytics_events
			(id,user_id,event_name,idempotency_key,properties)
			VALUES($1,$2,$3,$4,'{}')`,
			platform.NewUUID(), userIDs[i%2], name, fmt.Sprintf("seed-%d", i))
	}
	deviceID, notifID := platform.NewUUID(), platform.NewUUID()
	_, err = testPool.Exec(ctx, `INSERT INTO push_devices
		(id,user_id,provider,platform,token_ciphertext,token_hash,token_last4)
		VALUES($1,$2,'expo','android','\x01',$3,'abcd')`,
		deviceID, userIDs[0], platform.HashToken("seed-token"))
	if err != nil {
		t.Fatal(err)
	}
	_, _ = testPool.Exec(ctx, `INSERT INTO notifications(id,user_id,title,body,kind)
		VALUES($1,$2,'Premium aktif','Body','payment')`, notifID, userIDs[0])
	_, _ = testPool.Exec(ctx, `INSERT INTO push_deliveries
		(id,notification_id,device_id,user_id,provider,status,dedupe_key,sent_at)
		VALUES($1,$2,$3,$4,'expo','sent',$5,now())`,
		platform.NewUUID(), notifID, deviceID, userIDs[0], notifID+":"+deviceID)
	notif2 := platform.NewUUID()
	_, _ = testPool.Exec(ctx, `INSERT INTO notifications(id,user_id,title,body,kind)
		VALUES($1,$2,'Reminder','Body','reminder')`, notif2, userIDs[0])
	_, _ = testPool.Exec(ctx, `INSERT INTO push_deliveries
		(id,notification_id,device_id,user_id,provider,status,skip_reason,dedupe_key)
		VALUES($1,$2,$3,$4,'expo','skipped','not_configured',$5)`,
		platform.NewUUID(), notif2, deviceID, userIDs[0], notif2+":"+deviceID)

	code, body, raw := do(t, ts, "GET", "/v1/admin/analytics?days=30", admin, nil, nil)
	if code != 200 {
		t.Fatalf("admin analytics %d %s", code, raw)
	}
	funnel := body["funnel"].(map[string]any)
	for key, want := range map[string]float64{
		"registered": 6, "onboardingCompleted": 4, "lessonCompleted": 2,
		"voiceCompleted": 1, "premiumPaid": 1, "premiumActive": 1, "trialActive": 5,
	} {
		if funnel[key].(float64) != want {
			t.Fatalf("funnel %s = %v, want %v (%s)", key, funnel[key], want, raw)
		}
	}
	if len(funnel["steps"].([]any)) != 5 {
		t.Fatalf("funnel steps = %v", funnel["steps"])
	}
	retention := body["retention"].(map[string]any)
	d1Bucket := retention["d1"].(map[string]any)
	if d1Bucket["eligible"].(float64) != 6 || d1Bucket["retained"].(float64) != 3 ||
		d1Bucket["rate"].(float64) != 0.5 || d1Bucket["suppressed"] != false {
		t.Fatalf("retensi d1 = %v", d1Bucket)
	}
	d7 := retention["d7"].(map[string]any)
	if d7["eligible"].(float64) != 0 || d7["rate"] != nil || d7["suppressed"] != true {
		t.Fatalf("retensi d7 harus suppressed = %v", d7)
	}
	events := body["events"].([]any)
	if len(events) != len(analyticsEventNames) {
		t.Fatalf("events len = %d", len(events))
	}
	for _, eAny := range events {
		e := eAny.(map[string]any)
		if e["eventName"] == "app_opened" &&
			(e["count"].(float64) != 2 || e["users"].(float64) != 2) {
			t.Fatalf("app_opened = %v", e)
		}
	}
	daily := body["daily"].([]any)
	if len(daily) != 30 {
		t.Fatalf("daily len = %d, want 30", len(daily))
	}
	registeredSum := 0.0
	for _, dAny := range daily {
		registeredSum += dAny.(map[string]any)["registered"].(float64)
	}
	if registeredSum != 6 {
		t.Fatalf("daily registered sum = %v, want 6", registeredSum)
	}
	push := body["push"].(map[string]any)
	byStatus := push["deliveriesByStatus"].(map[string]any)
	if byStatus["sent"].(float64) != 1 || byStatus["skipped"].(float64) != 1 ||
		push["activeDevices"].(float64) != 1 {
		t.Fatalf("push aggregates = %v", push)
	}
	if push["byKind"].(map[string]any)["payment"].(float64) != 1 {
		t.Fatalf("push byKind = %v", push["byKind"])
	}
	for _, path := range []string{
		"/v1/admin/analytics?days=0", "/v1/admin/analytics?days=366",
		"/v1/admin/analytics?days=abc",
	} {
		if code, _, _ := do(t, ts, "GET", path, admin, nil, nil); code != 400 {
			t.Fatalf("%s = %d, want 400", path, code)
		}
	}
	if code, _, _ := do(t, ts, "GET", "/v1/admin/analytics", learnerAccess, nil, nil); code != 403 {
		t.Fatalf("learner admin analytics = %d, want 403", code)
	}
}

func TestPushExpoFCMProtocol(t *testing.T) {
	s, ts := reset(t)
	admin := makeAdmin(t, ts)
	access, _, userID := register(t, ts, "protokol@lerivo.test")
	ctx := context.Background()

	// --- Expo fake setia protokol ---
	var mu sync.Mutex
	expoMode := "ok"
	var expoAuth string
	var expoPayload []map[string]any
	expoFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		expoAuth = r.Header.Get("Authorization")
		switch r.URL.Path {
		case "/--/api/v2/push/send":
			_ = json.NewDecoder(r.Body).Decode(&expoPayload)
			if expoMode == "invalid" {
				fmt.Fprint(w, `{"data":[{"status":"error","message":"gone","details":{"error":"DeviceNotRegistered"}}]}`)
				return
			}
			fmt.Fprint(w, `{"data":[{"status":"ok","id":"expo-ticket-1"}]}`)
		case "/--/api/v2/push/getReceipts":
			fmt.Fprint(w, `{"data":{"expo-ticket-1":{"status":"error","message":"gone","details":{"error":"DeviceNotRegistered"}}}}`)
		default:
			w.WriteHeader(404)
		}
	}))
	defer expoFake.Close()
	s.cfg.ExpoPushBaseURL = expoFake.URL
	defer func() { s.cfg.ExpoPushBaseURL = "" }()
	setPushProviderEnabled(t, expoProviderKey, true)
	if code, _, raw := do(t, ts, "PUT",
		"/v1/admin/providers/push_notifications/expo_push/api-key", admin,
		map[string]any{"apiKey": "expo-access-token-123"}, nil); code != 200 {
		t.Fatalf("expo api key %d %s", code, raw)
	}
	if code, _, _ := registerDevice(t, ts, access, expoToken(1), "ios"); code != 200 {
		t.Fatal("register expo device")
	}
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	s.processPushDeliveries(ctx)
	mu.Lock()
	if expoAuth != "Bearer expo-access-token-123" || len(expoPayload) != 1 ||
		expoPayload[0]["to"] != expoToken(1) {
		t.Fatalf("expo request auth=%q payload=%v", expoAuth, expoPayload)
	}
	mu.Unlock()
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries
		WHERE user_id=$1 AND status='sent' AND provider_ticket_id='expo-ticket-1'`, userID); n != 1 {
		t.Fatal("expo ticket tidak tercatat")
	}
	_, _ = testPool.Exec(ctx, `UPDATE push_deliveries
		SET sent_at=now()-interval '2 minutes' WHERE user_id=$1`, userID)
	s.processPushReceipts(ctx)
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices
		WHERE user_id=$1 AND status='invalid'`, userID); n != 1 {
		t.Fatal("expo receipt DeviceNotRegistered tidak menonaktifkan")
	}
	// Ticket error DeviceNotRegistered saat kirim.
	mu.Lock()
	expoMode = "invalid"
	mu.Unlock()
	if code, _, _ := registerDevice(t, ts, access, expoToken(1), "ios"); code != 200 {
		t.Fatal("re-register expo")
	}
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	s.processPushDeliveries(ctx)
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices
		WHERE user_id=$1 AND status='invalid'`, userID); n != 1 {
		t.Fatal("expo ticket invalid tidak menonaktifkan")
	}
	setPushProviderEnabled(t, expoProviderKey, false)

	// --- FCM HTTP v1 fake: OAuth JWT RS256 + messages:send ---
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	keyDER, _ := x509.MarshalPKCS8PrivateKey(key)
	keyPEM := string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: keyDER}))
	tokenCalls := 0
	var assertionClaims map[string]any
	tokenFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		tokenCalls++
		_ = r.ParseForm()
		parts := strings.Split(r.Form.Get("assertion"), ".")
		if len(parts) == 3 {
			rawClaims, _ := base64.RawURLEncoding.DecodeString(parts[1])
			_ = json.Unmarshal(rawClaims, &assertionClaims)
		}
		fmt.Fprint(w, `{"access_token":"fcm-access-1","expires_in":3600}`)
	}))
	defer tokenFake.Close()
	fcmMode := "ok"
	var fcmPath, fcmAuth string
	var fcmPayload map[string]any
	fcmFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		fcmPath, fcmAuth = r.URL.Path, r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&fcmPayload)
		if fcmMode == "unregistered" {
			w.WriteHeader(404)
			fmt.Fprint(w, `{"error":{"status":"UNREGISTERED","message":"gone","details":[{"errorCode":"UNREGISTERED"}]}}`)
			return
		}
		fmt.Fprint(w, `{"name":"projects/lerivo-test/messages/123"}`)
	}))
	defer fcmFake.Close()
	s.cfg.FCMBaseURL = fcmFake.URL
	defer func() { s.cfg.FCMBaseURL = "" }()

	// Service account tidak valid ditolak admin.
	if code, _, _ := do(t, ts, "PUT",
		"/v1/admin/providers/push_notifications/fcm/api-key", admin,
		map[string]any{"apiKey": "bukan-json-service-account"}, nil); code != 422 {
		t.Fatalf("fcm key invalid = %d, want 422", code)
	}
	if code, _, raw := do(t, ts, "PUT", "/v1/admin/providers/push_notifications/fcm", admin,
		map[string]any{"enabled": true, "model": "lerivo-test"}, nil); code != 200 {
		t.Fatalf("fcm config %d %s", code, raw)
	}
	saJSON, _ := json.Marshal(map[string]string{
		"client_email": "push@lerivo-test.iam.gserviceaccount.com",
		"private_key":  keyPEM,
		"token_uri":    tokenFake.URL + "/token",
		"project_id":   "lerivo-test",
	})
	if code, _, raw := do(t, ts, "PUT",
		"/v1/admin/providers/push_notifications/fcm/api-key", admin,
		map[string]any{"apiKey": string(saJSON)}, nil); code != 200 {
		t.Fatalf("fcm api key %d %s", code, raw)
	}
	fcmToken := "fcm-token-" + strings.Repeat("a", 40) + ":APA91b"
	if code, _, raw := registerDevice(t, ts, access, fcmToken, "android"); code != 200 {
		t.Fatalf("register fcm device %d %s", code, raw)
	}
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	s.processPushDeliveries(ctx)
	mu.Lock()
	if fcmPath != "/v1/projects/lerivo-test/messages:send" ||
		fcmAuth != "Bearer fcm-access-1" || tokenCalls != 1 ||
		assertionClaims["iss"] != "push@lerivo-test.iam.gserviceaccount.com" ||
		assertionClaims["scope"] != fcmMessagingScope {
		t.Fatalf("fcm request path=%s auth=%s tokenCalls=%d claims=%v",
			fcmPath, fcmAuth, tokenCalls, assertionClaims)
	}
	msg := fcmPayload["message"].(map[string]any)
	if msg["token"] != fcmToken {
		t.Fatalf("fcm payload token = %v", msg["token"])
	}
	mu.Unlock()
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries
		WHERE user_id=$1 AND provider='fcm' AND status='sent'
		  AND provider_ticket_id='projects/lerivo-test/messages/123'
		  AND receipt_status='ok'`, userID); n != 1 {
		t.Fatal("fcm delivery sent tidak tercatat")
	}
	// Access token di-cache: kirim kedua tanpa token call baru.
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	s.processPushDeliveries(ctx)
	mu.Lock()
	if tokenCalls != 1 {
		t.Fatalf("tokenCalls = %d, want cache 1", tokenCalls)
	}
	fcmMode = "unregistered"
	mu.Unlock()
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")
	s.processPushDeliveries(ctx)
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices
		WHERE user_id=$1 AND provider='fcm' AND status='invalid'`, userID); n != 1 {
		t.Fatal("fcm UNREGISTERED tidak menonaktifkan device")
	}
}

func TestPushPrivacyExportDeletePurge(t *testing.T) {
	s, ts := reset(t)
	access, _, userID := register(t, ts, "privasi-push@lerivo.test")
	ctx := context.Background()
	if code, _, _ := registerDevice(t, ts, access, expoToken(3), "android"); code != 200 {
		t.Fatal("register device")
	}
	if code, _, _ := do(t, ts, "POST", "/v1/me/consents", access, map[string]any{
		"kind": "analytics", "granted": true,
	}, nil); code != 200 {
		t.Fatal("consent")
	}
	if code, _, raw := do(t, ts, "POST", "/v1/analytics/events", access, map[string]any{
		"events": []map[string]any{{"idempotencyKey": "p1", "name": "app_opened"}},
	}, nil); code != 202 {
		t.Fatalf("event %d %s", code, raw)
	}
	notifyDirect(t, s, userID, "subscription", "Premium activated", "Body")

	code, body, raw := do(t, ts, "POST", "/v1/me/data-export", access,
		map[string]any{"password": "kata-sandi-kuat-1"}, nil)
	if code != 202 {
		t.Fatalf("export %d %s", code, raw)
	}
	downloadPath := body["downloadPath"].(string) + "?token=" + body["downloadToken"].(string)
	code, _, raw = do(t, ts, "GET", downloadPath, "", nil, nil)
	if code != 200 || !strings.Contains(raw, "pushDevices") ||
		!strings.Contains(raw, "analyticsEvents") ||
		!strings.Contains(raw, "token_last4") ||
		strings.Contains(raw, expoToken(3)) {
		t.Fatalf("bundle export push/analytics salah: %d %.400s", code, raw)
	}

	// Purge retensi: analitik >180, delivery >90, revoked device >30.
	_, _ = testPool.Exec(ctx, `INSERT INTO analytics_events
		(id,user_id,event_name,idempotency_key,properties,created_at)
		VALUES($1,$2,'app_opened','old-1','{}',now()-interval '200 days')`,
		platform.NewUUID(), userID)
	_, _ = testPool.Exec(ctx, `UPDATE push_deliveries
		SET created_at=now()-interval '100 days' WHERE user_id=$1`, userID)
	_, revokedBody, _ := registerDevice(t, ts, access, expoToken(4), "android")
	revokedID := revokedBody["id"].(string)
	if code, _, _ := do(t, ts, "DELETE", "/v1/me/push-devices/"+revokedID, access, nil, nil); code != 200 {
		t.Fatal("delete device purge")
	}
	_, _ = testPool.Exec(ctx, `UPDATE push_devices
		SET revoked_at=now()-interval '40 days' WHERE id=$1`, revokedID)
	s.purgeRetention(ctx)
	if n := scalarInt(t, `SELECT COUNT(*) FROM analytics_events WHERE user_id=$1`, userID); n != 1 {
		t.Fatalf("analytics sesudah purge = %d, want 1 (yang baru)", n)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_deliveries WHERE user_id=$1`, userID); n != 0 {
		t.Fatalf("deliveries sesudah purge = %d, want 0", n)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM push_devices WHERE user_id=$1`, userID); n != 1 {
		t.Fatalf("devices sesudah purge = %d, want 1 (aktif)", n)
	}

	// Hapus akun: FK cascade membersihkan semuanya.
	if code, _, raw := do(t, ts, "DELETE", "/v1/me", access, map[string]any{
		"password": "kata-sandi-kuat-1", "confirm": true,
	}, nil); code != 204 {
		t.Fatalf("delete me %d %s", code, raw)
	}
	for _, table := range []string{"push_devices", "push_deliveries", "analytics_events", "notifications"} {
		if n := scalarInt(t, `SELECT COUNT(*) FROM `+table+` WHERE user_id=$1`, userID); n != 0 {
			t.Fatalf("%s sesudah hapus akun = %d, want 0", table, n)
		}
	}
}
