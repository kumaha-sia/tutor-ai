package httpapi

// Aktivasi (keputusan Juragan 27 Des 2026): trial Premium 7 hari
// sekali seumur akun, free-once 20 menit sesudah trial tanpa
// refill, streak freeze Premium 1/bulan otomatis, speaking tetap
// harus daftar (401 tanpa auth).

import (
	"context"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// expireTrial memindahkan akhir trial ke masa lalu (baris marker
// trial:<user> tetap ada, termasuk bila sudah dibeli di tengah
// trial sehingga source bukan 'trial' lagi).
func expireTrial(t *testing.T, userID string) {
	t.Helper()
	expireTrialAt(t, userID, time.Now().UTC().Add(-time.Hour))
}

func expireTrialAt(t *testing.T, userID string, ends time.Time) {
	t.Helper()
	tag, err := testPool.Exec(context.Background(), `UPDATE entitlements
		SET starts_at=$2, ends_at=$3 WHERE grant_idempotency_key=$1`,
		"trial:"+userID, ends.Add(-trialDuration), ends)
	if err != nil || tag.RowsAffected() != 1 {
		t.Fatalf("expireTrial %s: tag=%v err=%v", userID, tag, err)
	}
}

func TestTrialRegisterOnceExpiryFreeOnce(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "trial@lerivo.test")

	sub := subscription(t, ts, access)
	if sub["planId"] != "premium" || sub["status"] != "trial" || sub["isTrial"] != true ||
		sub["trialDaysLeft"].(float64) != 7 || availableSeconds(sub) != 18000 {
		t.Fatalf("subscription trial salah: %v", sub)
	}
	usage := sub["usage"].(map[string]any)
	if usage["voiceQuotaKind"] != "trial" || usage["resetDate"] == nil {
		t.Fatalf("usage trial salah: %v", usage)
	}
	freeze := sub["streakFreeze"].(map[string]any)
	if freeze["available"] != true || freeze["usedThisMonth"] != false || freeze["usedOn"] != nil {
		t.Fatalf("streakFreeze trial salah: %v", freeze)
	}
	// Trial tepat 7x24 jam, marker sekali, grant Premium penuh.
	var starts, ends time.Time
	if err := testPool.QueryRow(context.Background(), `SELECT starts_at,ends_at
		FROM entitlements WHERE grant_idempotency_key=$1`, "trial:"+userID).
		Scan(&starts, &ends); err != nil {
		t.Fatal(err)
	}
	if ends.Sub(starts) != trialDuration {
		t.Fatalf("durasi trial = %v, mau %v", ends.Sub(starts), trialDuration)
	}
	// Ensure berulang tidak menerbitkan trial/grant kedua.
	_ = subscription(t, ts, access)
	if n := scalarInt(t, `SELECT COUNT(*) FROM entitlements
		WHERE user_id=$1 AND grant_idempotency_key=$2`, userID, "trial:"+userID); n != 1 {
		t.Fatalf("baris trial = %d, mau 1", n)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM quota_ledger
		WHERE user_id=$1 AND kind='grant' AND seconds=18000`, userID); n != 1 {
		t.Fatalf("grant trial = %d, mau 1", n)
	}
	// Cancel trial ditolak jujur: tidak ada tagihan.
	code, _, raw := do(t, ts, "POST", "/v1/me/subscription/cancel", access,
		map[string]any{"reason": "tes"}, nil)
	if code != 422 {
		t.Fatalf("cancel trial = %d %s, mau 422", code, raw)
	}

	// Trial berakhir -> free-once 1200 sekali, tanpa resetDate.
	expireTrial(t, userID)
	sub = subscription(t, ts, access)
	usage = sub["usage"].(map[string]any)
	if sub["planId"] != "free" || sub["status"] != "free" || sub["isTrial"] != false ||
		availableSeconds(sub) != 1200 || usage["voiceQuotaKind"] != "one-time" ||
		usage["resetDate"] != nil || sub["resetDate"] != nil {
		t.Fatalf("subscription free-once salah: %v", sub)
	}
	if sub["streakFreeze"].(map[string]any)["available"] != false {
		t.Fatalf("free tidak boleh punya streak freeze: %v", sub["streakFreeze"])
	}
	var freeStarts, freeEnds time.Time
	if err := testPool.QueryRow(context.Background(), `SELECT starts_at,ends_at
		FROM entitlements WHERE grant_idempotency_key=$1`, "free-once:"+userID).
		Scan(&freeStarts, &freeEnds); err != nil {
		t.Fatal(err)
	}
	if freeEnds.Year() != 9999 {
		t.Fatalf("free-once ends_at = %v, mau 9999", freeEnds)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM quota_ledger
		WHERE user_id=$1 AND kind='grant' AND seconds=1200
		  AND idempotency_key=$2`, userID, "free-once:"+userID); n != 1 {
		t.Fatalf("grant free-once = %d, mau 1", n)
	}
	// Ganti bulan tidak refill dan trial tidak terbit ulang:
	// ensure 40 hari kemudian tetap free-once 1200 yang sama.
	ctx := context.Background()
	tx, err := testPool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	ent, err := ensureEntitlement(ctx, tx, userID, time.Now().UTC().AddDate(0, 0, 40))
	if err != nil {
		t.Fatal(err)
	}
	q, err := quotaOf(ctx, tx, ent.ID)
	if err != nil {
		t.Fatal(err)
	}
	_ = tx.Rollback(ctx)
	if !ent.isFreeOnce() || q.Available != 1200 {
		t.Fatalf("40 hari kemudian ent=%+v available=%d, mau free-once 1200", ent, q.Available)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM entitlements WHERE user_id=$1`, userID); n != 2 {
		t.Fatalf("entitlement total = %d, mau 2 (trial + free-once)", n)
	}
}

func TestTrialBuyDuringTrialRefundRestores(t *testing.T) {
	s, ts := reset(t)
	fake := (&fakeGateway{}).server(t)
	setupGateway(t, s, ts, fake.URL)
	access, _, userID := register(t, ts, "beli-trial@lerivo.test")
	trialEnd := periodEnd(t, subscription(t, ts, access))

	orderID, providerOrderID := buyAndSettle(t, ts, access, "premium")
	_ = orderID
	sub := subscription(t, ts, access)
	if sub["planId"] != "premium" || sub["status"] != "active" || sub["isTrial"] != false {
		t.Fatalf("beli saat trial: %v", sub)
	}
	// Perpanjangan dari akhir trial, kuota bulan ini tidak digandakan.
	if got := periodEnd(t, sub); !got.After(trialEnd.AddDate(0, 0, 27)) {
		t.Fatalf("periodEnd beli saat trial = %v, trialEnd %v", got, trialEnd)
	}
	if availableSeconds(sub) != 18000 {
		t.Fatalf("kuota beli saat trial digandakan: %v", availableSeconds(sub))
	}
	// Marker trial tetap ada walau source sekarang midtrans.
	if n := scalarInt(t, `SELECT COUNT(*) FROM entitlements
		WHERE grant_idempotency_key=$1 AND source='midtrans'`, "trial:"+userID); n != 1 {
		t.Fatalf("marker trial sesudah beli = %d, mau 1", n)
	}
	// Refund penuh memulihkan trial persis seperti semula.
	webhook(t, ts, providerOrderID, "refund", "200", "49000.00",
		map[string]any{"refund_amount": "49000.00"})
	sub = subscription(t, ts, access)
	if sub["status"] != "trial" || sub["isTrial"] != true ||
		!periodEnd(t, sub).Equal(trialEnd) {
		t.Fatalf("refund tidak memulihkan trial: %v (trialEnd %v)", sub, trialEnd)
	}
	// Sesudah trial berakhir: free-once, bukan trial kedua.
	expireTrial(t, userID)
	sub = subscription(t, ts, access)
	if sub["planId"] != "free" || availableSeconds(sub) != 1200 {
		t.Fatalf("sesudah refund+trial berakhir: %v", sub)
	}
}

func TestAdminGrantDuringTrial(t *testing.T) {
	_, ts := reset(t)
	admin := makeAdmin(t, ts)
	access, _, userID := register(t, ts, "grant-trial@lerivo.test")
	until := time.Now().UTC().AddDate(0, 0, 30).Format(time.RFC3339)
	code, _, raw := do(t, ts, "POST", "/v1/admin/users/"+userID+"/grant-plan", admin,
		map[string]any{"planId": "premium", "until": until, "reason": "kompensasi"}, nil)
	if code != 201 {
		t.Fatalf("grant saat trial = %d %s, mau 201 (bukan 409)", code, raw)
	}
	sub := subscription(t, ts, access)
	if sub["status"] != "active" || sub["source"] != "manual_grant" || sub["isTrial"] != false {
		t.Fatalf("subscription sesudah grant manual: %v", sub)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM entitlements
		WHERE grant_idempotency_key=$1 AND revoked_at IS NOT NULL`, "trial:"+userID); n != 1 {
		t.Fatalf("trial harus tercabut oleh grant manual, count=%d", n)
	}
	// Grant berakhir -> free-once; trial tidak terbit ulang.
	if _, err := testPool.Exec(context.Background(), `UPDATE entitlements
		SET ends_at=now()-interval '1 hour'
		WHERE user_id=$1 AND source='manual_grant'`, userID); err != nil {
		t.Fatal(err)
	}
	sub = subscription(t, ts, access)
	if sub["planId"] != "free" || availableSeconds(sub) != 1200 {
		t.Fatalf("sesudah grant manual berakhir: %v", sub)
	}
}

func TestLegacyLazyTrialPaidAndAdmin(t *testing.T) {
	_, ts := reset(t)
	ctx := context.Background()
	wipe := func(userID string) {
		t.Helper()
		for _, stmt := range []string{
			`DELETE FROM quota_ledger WHERE user_id=$1`,
			`DELETE FROM entitlements WHERE user_id=$1`,
		} {
			if _, err := testPool.Exec(ctx, stmt, userID); err != nil {
				t.Fatal(err)
			}
		}
	}

	// Pengguna lama learner (legacy free bulanan aktif, belum pernah
	// trial/bayar): trial lazy pada ensure pertama.
	access, _, userID := register(t, ts, "lama@lerivo.test")
	wipe(userID)
	legacyID := platform.NewUUID()
	now := time.Now().UTC()
	monthStart := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	if _, err := testPool.Exec(ctx, `INSERT INTO entitlements
		(id,user_id,plan_slug,source,starts_at,ends_at) VALUES($1,$2,'free','auto',$3,$4)`,
		legacyID, userID, monthStart, monthStart.AddDate(0, 1, 0)); err != nil {
		t.Fatal(err)
	}
	sub := subscription(t, ts, access)
	if sub["status"] != "trial" || availableSeconds(sub) != 18000 {
		t.Fatalf("trial lazy pengguna lama: %v", sub)
	}

	// Premium manual aktif tidak ditumpuk trial; sesudah berakhir
	// barulah trial lazy mulai.
	access2, _, user2 := register(t, ts, "manual-dulu@lerivo.test")
	wipe(user2)
	if _, err := testPool.Exec(ctx, `INSERT INTO entitlements
		(id,user_id,plan_slug,source,starts_at,ends_at)
		VALUES($1,$2,'premium','manual_grant',now()-interval '1 day',now()+interval '10 days')`,
		platform.NewUUID(), user2); err != nil {
		t.Fatal(err)
	}
	sub = subscription(t, ts, access2)
	if sub["status"] != "active" || sub["source"] != "manual_grant" {
		t.Fatalf("premium aktif ditumpuk trial: %v", sub)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM entitlements
		WHERE grant_idempotency_key=$1`, "trial:"+user2); n != 0 {
		t.Fatalf("trial terbit saat premium aktif, count=%d", n)
	}
	if _, err := testPool.Exec(ctx, `UPDATE entitlements
		SET ends_at=now()-interval '1 hour' WHERE user_id=$1`, user2); err != nil {
		t.Fatal(err)
	}
	if sub = subscription(t, ts, access2); sub["status"] != "trial" {
		t.Fatalf("trial lazy sesudah manual berakhir: %v", sub)
	}

	// Pernah membayar: tidak dapat trial, langsung free-once.
	access3, _, user3 := register(t, ts, "pernah-bayar@lerivo.test")
	wipe(user3)
	if _, err := testPool.Exec(ctx, `INSERT INTO payment_orders
		(id,user_id,plan_slug,provider_order_id,amount_minor,status,paid_at)
		VALUES($1,$2,'premium','LRV-legacy-paid',49000,'paid',now()-interval '40 days')`,
		platform.NewUUID(), user3); err != nil {
		t.Fatal(err)
	}
	sub = subscription(t, ts, access3)
	if sub["planId"] != "free" || sub["isTrial"] != false || availableSeconds(sub) != 1200 {
		t.Fatalf("pernah bayar harus free-once tanpa trial: %v", sub)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM entitlements
		WHERE grant_idempotency_key=$1`, "trial:"+user3); n != 0 {
		t.Fatalf("pembayar dapat trial, count=%d", n)
	}

	// Admin tidak dapat trial: legacy free bulanan.
	admin := makeAdmin(t, ts)
	sub = subscription(t, ts, admin)
	usage := sub["usage"].(map[string]any)
	if sub["planId"] != "free" || usage["voiceQuotaKind"] != "monthly" || usage["resetDate"] == nil {
		t.Fatalf("admin harus legacy free bulanan: %v", sub)
	}
	var adminID string
	if err := testPool.QueryRow(ctx, `SELECT id FROM users WHERE email='admin@example.com'`).
		Scan(&adminID); err != nil {
		t.Fatal(err)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM entitlements
		WHERE grant_idempotency_key=$1`, "trial:"+adminID); n != 0 {
		t.Fatalf("admin dapat trial, count=%d", n)
	}
}

// freezeUser mendaftarkan learner dengan timezone + aktivitas pada
// tanggal-tanggal lokal tertentu, trial dibackdate supaya mencakup
// hari terlewat (trial nyata mulai saat daftar, sebelum hari itu).
func freezeUser(t *testing.T, ts *httptest.Server, email, tz string,
	trialStarts, trialEnds time.Time, activityDays ...string) (string, string) {
	t.Helper()
	access, _, userID := register(t, ts, email)
	ctx := context.Background()
	if _, err := testPool.Exec(ctx, `UPDATE learner_profiles SET timezone=$2 WHERE user_id=$1`,
		userID, tz); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `UPDATE entitlements SET starts_at=$2,ends_at=$3
		WHERE grant_idempotency_key=$1`, "trial:"+userID, trialStarts, trialEnds); err != nil {
		t.Fatal(err)
	}
	for _, day := range activityDays {
		if _, err := testPool.Exec(ctx, `INSERT INTO daily_activity(user_id,activity_date)
			VALUES($1,$2::date) ON CONFLICT DO NOTHING`, userID, day); err != nil {
			t.Fatal(err)
		}
	}
	return access, userID
}

func progress(t *testing.T, ts *httptest.Server, access string) map[string]any {
	t.Helper()
	code, body, raw := do(t, ts, "GET", "/v1/me/progress", access, nil, nil)
	if code != 200 {
		t.Fatalf("progress = %d %s", code, raw)
	}
	return body
}

func TestStreakFreezePremiumCapFreeGap(t *testing.T) {
	s, ts := reset(t)
	// 27 Des 2026 10:00 UTC = 17:00 Jakarta. Kemarin 26, sebelumnya 25.
	s.now = func() time.Time { return time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC) }
	trialStarts := time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC)
	trialEnds := time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC)

	// Trial: aktivitas 24+25, kemarin 26 kosong -> freeze, streak 3.
	access, userID := freezeUser(t, ts, "freeze@lerivo.test", "Asia/Jakarta",
		trialStarts, trialEnds, "2026-12-24", "2026-12-25")
	body := progress(t, ts, access)
	if body["streakDays"].(float64) != 3 {
		t.Fatalf("streak dengan freeze = %v, mau 3", body["streakDays"])
	}
	freeze := body["streakFreeze"].(map[string]any)
	if freeze["usedThisMonth"] != true || freeze["usedOn"] != "2026-12-26" ||
		freeze["available"] != false || freeze["resetDate"] != "2027-01-01" {
		t.Fatalf("streakFreeze sesudah pakai: %v", freeze)
	}
	// Tidak ada daily_activity palsu; notifikasi dedupe sekali.
	if n := scalarInt(t, `SELECT COUNT(*) FROM daily_activity
		WHERE user_id=$1 AND activity_date='2026-12-26'`, userID); n != 0 {
		t.Fatal("freeze menulis daily_activity palsu")
	}
	_ = progress(t, ts, access)
	if n := scalarInt(t, `SELECT COUNT(*) FROM streak_freezes WHERE user_id=$1`, userID); n != 1 {
		t.Fatalf("freeze rows = %d, mau 1", n)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM notifications
		WHERE user_id=$1 AND kind='streak' AND dedupe_key='freeze:2026-12-26'`, userID); n != 1 {
		t.Fatalf("notifikasi freeze = %d, mau 1", n)
	}
	var title string
	if err := testPool.QueryRow(context.Background(), `SELECT title FROM notifications
		WHERE user_id=$1 AND dedupe_key='freeze:2026-12-26'`, userID).Scan(&title); err != nil {
		t.Fatal(err)
	}
	if title != "Streak-mu aman" {
		t.Fatalf("judul notifikasi freeze = %q, mau Streak-mu aman", title)
	}

	// Cap 1/bulan: freeze Desember sudah terpakai -> tidak ada lagi.
	access2, user2 := freezeUser(t, ts, "freeze-cap@lerivo.test", "Asia/Jakarta",
		trialStarts, trialEnds, "2026-12-25")
	var ent2 string
	if err := testPool.QueryRow(context.Background(), `SELECT id FROM entitlements
		WHERE grant_idempotency_key=$1`, "trial:"+user2).Scan(&ent2); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(context.Background(), `INSERT INTO streak_freezes
		(user_id,freeze_date,month_key,entitlement_id) VALUES($1,'2026-12-10','2026-12',$2)`,
		user2, ent2); err != nil {
		t.Fatal(err)
	}
	if body = progress(t, ts, access2); body["streakDays"].(float64) != 0 {
		t.Fatalf("cap freeze dilanggar, streak=%v", body["streakDays"])
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM streak_freezes WHERE user_id=$1`, user2); n != 1 {
		t.Fatalf("freeze cap rows = %d, mau 1", n)
	}

	// Free (trial berakhir): tidak dapat freeze.
	access3, user3 := freezeUser(t, ts, "freeze-free@lerivo.test", "Asia/Jakarta",
		trialStarts, trialEnds, "2026-12-25")
	expireTrialAt(t, user3, time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC))
	if body = progress(t, ts, access3); body["streakDays"].(float64) != 0 {
		t.Fatalf("free dapat freeze, streak=%v", body["streakDays"])
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM streak_freezes WHERE user_id=$1`, user3); n != 0 {
		t.Fatalf("free freeze rows = %d, mau 0", n)
	}

	// Gap 2 hari (25+26 kosong): freeze tidak dikonsumsi.
	access4, user4 := freezeUser(t, ts, "freeze-gap@lerivo.test", "Asia/Jakarta",
		trialStarts, trialEnds, "2026-12-24")
	if body = progress(t, ts, access4); body["streakDays"].(float64) != 0 {
		t.Fatalf("gap2 streak=%v, mau 0", body["streakDays"])
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM streak_freezes WHERE user_id=$1`, user4); n != 0 {
		t.Fatalf("gap2 mengonsumsi freeze, rows=%d", n)
	}

	// Cancelled Premium belum berakhir tetap berhak freeze.
	access5, user5 := freezeUser(t, ts, "freeze-cancel@lerivo.test", "Asia/Jakarta",
		trialStarts, trialEnds, "2026-12-25")
	if _, err := testPool.Exec(context.Background(), `UPDATE entitlements
		SET source='manual_grant',cancelled_at=$2 WHERE grant_idempotency_key=$1`,
		"trial:"+user5, s.now()); err != nil {
		t.Fatal(err)
	}
	if body = progress(t, ts, access5); body["streakDays"].(float64) != 2 {
		t.Fatalf("cancelled premium freeze streak=%v, mau 2", body["streakDays"])
	}
}

func TestStreakFreezeMonthBoundaryConcurrentSchedulerMilestone(t *testing.T) {
	s, ts := reset(t)
	ctx := context.Background()
	// 1 Jan 2027 10:00 UTC = 17:00 Jakarta. Kemarin 31 Des 2026.
	s.now = func() time.Time { return time.Date(2027, 1, 1, 10, 0, 0, 0, time.UTC) }
	trialStarts := time.Date(2026, 12, 27, 0, 0, 0, 0, time.UTC)
	trialEnds := time.Date(2027, 1, 3, 0, 0, 0, 0, time.UTC)

	// Freeze untuk 31 Des dihitung ke Desember: Januari masih
	// tersedia (usedThisMonth false, available true).
	access, userID := freezeUser(t, ts, "freeze-batas@lerivo.test", "Asia/Jakarta",
		trialStarts, trialEnds, "2026-12-30")
	body := progress(t, ts, access)
	freeze := body["streakFreeze"].(map[string]any)
	if body["streakDays"].(float64) != 2 || freeze["usedThisMonth"] != false ||
		freeze["available"] != true || freeze["resetDate"] != "2027-02-01" {
		t.Fatalf("batas bulan: streak=%v freeze=%v", body["streakDays"], freeze)
	}
	var monthKey string
	if err := testPool.QueryRow(ctx, `SELECT month_key FROM streak_freezes WHERE user_id=$1`,
		userID).Scan(&monthKey); err != nil || monthKey != "2026-12" {
		t.Fatalf("month_key freeze 31 Des = %q err=%v, mau 2026-12", monthKey, err)
	}

	// Konkuren: 8 progress bersamaan -> tepat 1 freeze + 1 notifikasi.
	s.now = func() time.Time { return time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC) }
	access2, user2 := freezeUser(t, ts, "freeze-konkuren@lerivo.test", "Asia/Jakarta",
		time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC),
		time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC), "2026-12-25")
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _, _ = do(t, ts, "GET", "/v1/me/progress", access2, nil, nil)
		}()
	}
	wg.Wait()
	if n := scalarInt(t, `SELECT COUNT(*) FROM streak_freezes WHERE user_id=$1`, user2); n != 1 {
		t.Fatalf("freeze konkuren rows=%d, mau 1", n)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM notifications
		WHERE user_id=$1 AND dedupe_key='freeze:2026-12-26'`, user2); n != 1 {
		t.Fatalf("notifikasi freeze konkuren=%d, mau 1", n)
	}

	// Scheduler reminder menerapkan freeze (20:00 Jakarta > 19:00).
	s.now = func() time.Time { return time.Date(2026, 12, 27, 13, 0, 0, 0, time.UTC) }
	_, user3 := freezeUser(t, ts, "freeze-scheduler@lerivo.test", "Asia/Jakarta",
		time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC),
		time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC), "2026-12-25")
	if err := s.evaluateReminderNudges(ctx, user3); err != nil {
		t.Fatal(err)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM streak_freezes WHERE user_id=$1`, user3); n != 1 {
		t.Fatalf("freeze scheduler rows=%d, mau 1", n)
	}

	// milestoneValues menerapkan freeze + menghitungnya.
	s.now = func() time.Time { return time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC) }
	_, user4 := freezeUser(t, ts, "freeze-milestone@lerivo.test", "Asia/Jakarta",
		time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC),
		time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC), "2026-12-24", "2026-12-25")
	tx, err := testPool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	vals, err := s.milestoneValues(ctx, tx, user4)
	if err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if vals["streak"] != 3 {
		t.Fatalf("milestone streak dengan freeze=%d, mau 3", vals["streak"])
	}
}

func TestSpeakingRequiresAuth(t *testing.T) {
	_, ts := reset(t)
	for _, tc := range []struct{ method, path string }{
		{"POST", "/v1/voice/sessions"},
		{"POST", "/v1/voice/reservations"},
		{"GET", "/v1/voice/availability"},
		{"POST", "/v1/pronunciation/assess"},
		{"POST", "/v1/tts/synthesize"},
	} {
		code, body, raw := do(t, ts, tc.method, tc.path, "", map[string]any{}, nil)
		if code != 401 || errCode(body) != "UNAUTHENTICATED" {
			t.Errorf("%s %s tanpa auth = %d %s, mau 401 UNAUTHENTICATED",
				tc.method, tc.path, code, raw)
		}
	}
}

func TestTrialAnalyticsConsentGated(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "analitik-trial@lerivo.test")
	// Tanpa consent analytics: trial_started tidak dicatat server.
	if n := scalarInt(t, `SELECT COUNT(*) FROM analytics_events
		WHERE user_id=$1 AND event_name='trial_started'`, userID); n != 0 {
		t.Fatalf("trial_started tanpa consent tercatat, count=%d", n)
	}
	code, _, raw := do(t, ts, "POST", "/v1/me/consents", access, map[string]any{
		"kind": "analytics", "granted": true, "policyVersion": analyticsPolicyVersion,
	}, nil)
	if code != 200 {
		t.Fatalf("consent analytics = %d %s", code, raw)
	}
	// Allowlist client menerima event aktivasi.
	code, body, raw := do(t, ts, "POST", "/v1/analytics/events", access, map[string]any{
		"events": []map[string]any{
			{"idempotencyKey": "client-trial-1", "name": "trial_started"},
		},
	}, nil)
	if code != 202 || body["accepted"].(float64) != 1 {
		t.Fatalf("event trial_started client = %d %s", code, raw)
	}
	// Dengan consent, trial_ended dicatat server tepat sekali.
	expireTrial(t, userID)
	_ = subscription(t, ts, access)
	_ = subscription(t, ts, access)
	if n := scalarInt(t, `SELECT COUNT(*) FROM analytics_events
		WHERE user_id=$1 AND event_name='trial_ended'`, userID); n != 1 {
		t.Fatalf("trial_ended server = %d, mau 1", n)
	}
}
