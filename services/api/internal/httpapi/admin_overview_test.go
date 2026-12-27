package httpapi

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// Admin overview + user directory: aggregates must come from seeded
// rows exactly (no invented numbers), with the settle/cost/premium
// semantics documented in admin_overview.go.
func TestAdminOverviewAndUsers(t *testing.T) {
	s, ts := reset(t)
	ctx := context.Background()
	realToday := time.Now().UTC()
	base := time.Date(realToday.Year(), realToday.Month(), realToday.Day(), 12, 0, 0, 0, time.UTC)
	today := base.Truncate(24 * time.Hour)
	s.now = func() time.Time { return base }

	learner, _, learnerID := register(t, ts, "learner@example.com")
	admin := makeAdmin(t, ts)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := testPool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("seed %s: %v", sql, err)
		}
	}
	// Learner/admin rows were created with DB now(); pin them to the
	// frozen clock so ordering/newUsers are deterministic.
	exec(`UPDATE users SET created_at=$2 WHERE id=$1`, learnerID, base.Add(-2*time.Hour))
	exec(`UPDATE users SET created_at=$1 WHERE email='admin@example.com'`, base.Add(-time.Hour))

	// Seed users: A premium-annual aktif, B premium kedaluwarsa,
	// C premium cancelled tapi belum berakhir, D premium masa depan,
	// E free tanpa profil (fallback users.name) + email ber-%.
	type seedUser struct{ id, entID string }
	mkUser := func(email, name, display string, created time.Time, withProfile bool) seedUser {
		u := seedUser{id: platform.NewUUID(), entID: platform.NewUUID()}
		exec(`INSERT INTO users(id,email,password_hash,name,created_at) VALUES($1,$2,'x',$3,$4)`,
			u.id, email, name, created)
		if withProfile {
			exec(`INSERT INTO learner_profiles(user_id,display_name) VALUES($1,$2)`, u.id, display)
		}
		return u
	}
	a := mkUser("a@example.com", "A", "Premium %_User", base.AddDate(0, 0, -1), true)
	b := mkUser("b@example.com", "B", "Budi Expired", base.AddDate(0, 0, -10), true)
	c := mkUser("c@example.com", "C", "Citra Cancelled", base.AddDate(0, 0, -2), true)
	d := mkUser("d@example.com", "D", "Dodi Future", base.Add(-3*time.Hour), true)
	e := mkUser("weird%pct@example.com", "Weird Name", "", base.AddDate(0, 0, -5), false)
	ent := func(u seedUser, plan string, starts, ends time.Time, cancelled, revoked bool) {
		var cancelledAt, revokedAt any
		if cancelled {
			cancelledAt = base.AddDate(0, 0, -1)
		}
		if revoked {
			revokedAt = base.AddDate(0, 0, -1)
		}
		exec(`INSERT INTO entitlements(id,user_id,plan_slug,source,starts_at,ends_at,cancelled_at,revoked_at)
			VALUES($1,$2,$3,'manual_grant',$4,$5,$6,$7)`,
			u.entID, u.id, plan, starts, ends, cancelledAt, revokedAt)
	}
	ent(a, "premium-annual", base.AddDate(0, 0, -10), base.AddDate(0, 0, 20), false, false)
	ent(b, "premium", base.AddDate(0, 0, -40), base.AddDate(0, 0, -1), false, false)
	ent(c, "premium", base.AddDate(0, 0, -10), base.AddDate(0, 0, 5), true, false)
	ent(d, "premium", base.AddDate(0, 0, 1), base.AddDate(0, 0, 31), false, false)
	ent(e, "free", base.AddDate(0, 0, -5), base.AddDate(0, 1, 0), false, false)

	// Activity: A+C hari ini, A+B 3 hari lalu.
	for _, act := range []struct {
		u    seedUser
		days int
	}{{a, 0}, {c, 0}, {a, -3}, {b, -3}} {
		exec(`INSERT INTO daily_activity(user_id,activity_date) VALUES($1,$2)`,
			act.u.id, today.AddDate(0, 0, act.days))
	}
	// A punya sesi auth; B tidak (lastActiveAt null).
	exec(`INSERT INTO auth_sessions(id,user_id,last_active_at) VALUES($1,$2,$3)`,
		platform.NewUUID(), a.id, base.Add(-time.Hour))

	// Voice settle: A 180dtk hari ini, 90dtk -3 hari, 120dtk -10 hari
	// (realtime); A 600dtk pronunciation hari ini (bukan voice);
	// B sesi reserved tak pernah mulai, settle 0.
	settle := func(u seedUser, capability string, spendDays, seconds int, session bool, started bool) {
		resID := platform.NewUUID()
		exec(`INSERT INTO quota_reservations(id,user_id,entitlement_id,capability,provider_key,
			reserved_seconds,settled_seconds,spend_date,status,expires_at)
			VALUES($1,$2,$3,$4,'gemini_live',$5,$5,$6,'settled',$7)`,
			resID, u.id, u.entID, capability, seconds, today.AddDate(0, 0, spendDays), base)
		exec(`INSERT INTO quota_ledger(id,user_id,entitlement_id,reservation_id,kind,seconds,idempotency_key)
			VALUES($1,$2,$3,$4,'settle',$5,$6)`,
			platform.NewUUID(), u.id, u.entID, resID, seconds, "settle:"+resID)
		if session {
			var startedAt any
			status := "expired"
			if started {
				startedAt = base.Add(-time.Hour)
				status = "ended"
			}
			exec(`INSERT INTO voice_sessions(id,user_id,reservation_id,provider_key,status,
				stream_token_hash,stream_token_expires_at,started_at,settled_seconds)
				VALUES($1,$2,$3,'gemini_live',$4,'\x00',$5,$6,$7)`,
				platform.NewUUID(), u.id, resID, status, base, startedAt, seconds)
		}
	}
	settle(a, "realtime_conversation", 0, 180, true, true)
	settle(a, "realtime_conversation", -3, 90, true, true)
	settle(a, "realtime_conversation", -10, 120, true, true)
	settle(a, "pronunciation_assessment", 0, 600, false, false)
	settle(b, "realtime_conversation", 0, 0, true, false)

	// Biaya provider: hari ini 1000+250 (reserved 5000 tidak dihitung),
	// -3 hari 700, -10 hari 9999.
	for _, spend := range []struct {
		days     int
		cap, key string
		spent    int64
		reserved int64
	}{
		{0, "realtime_conversation", "gemini_live", 1000, 5000},
		{0, "text_generation", "gemini_text", 250, 0},
		{-3, "realtime_conversation", "gemini_live", 700, 0},
		{-10, "realtime_conversation", "gemini_live", 9999, 0},
	} {
		exec(`INSERT INTO provider_daily_spend(spend_date,capability,provider_key,spent_micro_usd,reserved_micro_usd)
			VALUES($1,$2,$3,$4,$5)`, today.AddDate(0, 0, spend.days), spend.cap, spend.key, spend.spent, spend.reserved)
	}

	// Non-admin 403, tanpa token 401, di kedua endpoint.
	for _, path := range []string{"/v1/admin/overview", "/v1/admin/users"} {
		if code, _, raw := do(t, ts, "GET", path, learner, nil, nil); code != 403 {
			t.Fatalf("learner GET %s = %d, mau 403: %s", path, code, raw)
		}
		if code, _, raw := do(t, ts, "GET", path, "", nil, nil); code != 401 {
			t.Fatalf("anon GET %s = %d, mau 401: %s", path, code, raw)
		}
	}

	// Overview default days=14.
	code, body, raw := do(t, ts, "GET", "/v1/admin/overview", admin, nil, nil)
	if code != 200 {
		t.Fatalf("overview %d: %s", code, raw)
	}
	if body["days"].(float64) != 14 || body["generatedAt"] != base.Format(time.RFC3339) {
		t.Fatalf("overview header salah: %v", body)
	}
	totals := body["totals"].(map[string]any)
	wantTotals := map[string]float64{
		"totalUsers": 7, "activeUsersToday": 2, "activeUsers7d": 3,
		"premiumUsers": 2, "trialUsers": 1, "voiceMinutesToday": 3, "voiceMinutes7d": 4.5,
		"voiceSessionsToday": 1, "voiceSessions7d": 2,
		"estCostTodayMicroUsd": 1250, "estCost7dMicroUsd": 1950,
	}
	for k, want := range wantTotals {
		if totals[k].(float64) != want {
			t.Errorf("totals.%s = %v, mau %v", k, totals[k], want)
		}
	}
	daily := body["daily"].([]any)
	if len(daily) != 14 {
		t.Fatalf("daily len = %d, mau 14", len(daily))
	}
	day := func(offset int) map[string]any {
		wantDate := today.AddDate(0, 0, offset).Format("2006-01-02")
		for _, row := range daily {
			if row.(map[string]any)["date"] == wantDate {
				return row.(map[string]any)
			}
		}
		t.Fatalf("daily tanpa tanggal %s", wantDate)
		return nil
	}
	if daily[0].(map[string]any)["date"] != today.AddDate(0, 0, -13).Format("2006-01-02") ||
		daily[13].(map[string]any)["date"] != today.Format("2006-01-02") {
		t.Fatalf("daily tidak urut naik penuh: %v .. %v", daily[0], daily[13])
	}
	checkDay := func(offset int, active, newUsers, minutes, sessions, cost float64) {
		row := day(offset)
		got := []float64{row["activeUsers"].(float64), row["newUsers"].(float64),
			row["voiceMinutes"].(float64), row["voiceSessions"].(float64),
			row["estCostMicroUsd"].(float64)}
		want := []float64{active, newUsers, minutes, sessions, cost}
		for i := range want {
			if got[i] != want[i] {
				t.Errorf("daily[%d] = %v, mau %v", offset, got, want)
				return
			}
		}
	}
	checkDay(0, 2, 3, 3, 1, 1250)   // admin+learner+D baru hari ini
	checkDay(-1, 0, 1, 0, 0, 0)     // A baru
	checkDay(-3, 2, 0, 1.5, 1, 700) // A+B aktif
	checkDay(-10, 0, 1, 2, 1, 9999) // B baru + voice lama
	checkDay(-13, 0, 0, 0, 0, 0)    // hari kosong = nol
	recent := body["recentUsers"].([]any)
	if len(recent) != 7 || recent[0].(map[string]any)["email"] != "admin@example.com" {
		t.Fatalf("recentUsers salah: %v", recent)
	}
	byEmail := map[string]map[string]any{}
	for _, row := range recent {
		m := row.(map[string]any)
		byEmail[m["email"].(string)] = m
	}
	if byEmail["a@example.com"]["plan"] != "premium" ||
		byEmail["b@example.com"]["plan"] != "free" ||
		byEmail["c@example.com"]["plan"] != "premium" ||
		byEmail["d@example.com"]["plan"] != "free" ||
		byEmail["learner@example.com"]["plan"] != "trial" {
		t.Errorf("plan recentUsers salah: %v", byEmail)
	}
	if byEmail["b@example.com"]["lastActiveAt"] != nil {
		t.Errorf("lastActiveAt B harus null: %v", byEmail["b@example.com"])
	}
	if byEmail["a@example.com"]["lastActiveAt"] == nil {
		t.Errorf("lastActiveAt A harus terisi: %v", byEmail["a@example.com"])
	}

	// days=7 memotong deret, totals 7d tidak berubah.
	code, body, raw = do(t, ts, "GET", "/v1/admin/overview?days=7", admin, nil, nil)
	if code != 200 || len(body["daily"].([]any)) != 7 ||
		body["daily"].([]any)[0].(map[string]any)["date"] != today.AddDate(0, 0, -6).Format("2006-01-02") {
		t.Fatalf("overview days=7 %d: %s", code, raw)
	}
	for _, bad := range []string{"0", "91", "-1", "abc", "1.5"} {
		if code, _, raw := do(t, ts, "GET", "/v1/admin/overview?days="+bad, admin, nil, nil); code != 422 {
			t.Errorf("days=%s = %d, mau 422: %s", bad, code, raw)
		}
	}

	// Users: filter plan, search, pagination.
	users := func(path string) (map[string]any, []any) {
		t.Helper()
		code, body, raw := do(t, ts, "GET", path, admin, nil, nil)
		if code != 200 {
			t.Fatalf("GET %s = %d: %s", path, code, raw)
		}
		return body, body["users"].([]any)
	}
	body, rows := users("/v1/admin/users")
	if body["total"].(float64) != 7 || body["limit"].(float64) != 25 || body["offset"].(float64) != 0 || len(rows) != 7 {
		t.Fatalf("users default salah: %v", body)
	}
	if rows[0].(map[string]any)["email"] != "admin@example.com" {
		t.Fatalf("users tidak urut createdAt desc: %v", rows[0])
	}
	if _, rows = users("/v1/admin/users?plan=premium"); len(rows) != 2 {
		t.Fatalf("plan=premium len = %d, mau 2: %v", len(rows), rows)
	}
	// Learner terdaftar masuk trial: bukan premium berbayar, bukan free.
	if body, rows = users("/v1/admin/users?plan=free"); body["total"].(float64) != 4 || len(rows) != 4 {
		t.Fatalf("plan=free salah: %v", body)
	}
	if body, rows = users("/v1/admin/users?plan=trial"); body["total"].(float64) != 1 || len(rows) != 1 ||
		rows[0].(map[string]any)["email"] != "learner@example.com" {
		t.Fatalf("plan=trial salah: %v", body)
	}
	// Search case-insensitive di displayName dan email.
	if _, rows = users("/v1/admin/users?q=PREMIUM"); len(rows) != 1 ||
		rows[0].(map[string]any)["email"] != "a@example.com" {
		t.Fatalf("q=PREMIUM salah: %v", rows)
	}
	if _, rows = users("/v1/admin/users?q=EXAMPLE.COM"); len(rows) != 7 {
		t.Fatalf("q=EXAMPLE.COM len = %d, mau 7", len(rows))
	}
	// Wildcard LIKE ter-escape: % hanya cocok literal (A+E), _ hanya A.
	if _, rows = users("/v1/admin/users?q=%25"); len(rows) != 2 {
		t.Fatalf("q=%% len = %d, mau 2 (wildcard tidak ter-escape?): %v", len(rows), rows)
	}
	if _, rows = users("/v1/admin/users?q=_"); len(rows) != 1 ||
		rows[0].(map[string]any)["email"] != "a@example.com" {
		t.Fatalf("q=_ salah: %v", rows)
	}
	// voiceMinutesTotal A = (180+90+120)/60 = 6.5, pronunciation tak ikut.
	_, rows = users("/v1/admin/users?q=a@example.com")
	if len(rows) != 1 || rows[0].(map[string]any)["voiceMinutesTotal"].(float64) != 6.5 {
		t.Fatalf("voiceMinutesTotal A salah: %v", rows)
	}
	// Fallback displayName dari users.name bila profil tidak ada.
	_, rows = users("/v1/admin/users?q=weird")
	if len(rows) != 1 || rows[0].(map[string]any)["displayName"] != "Weird Name" {
		t.Fatalf("displayName fallback salah: %v", rows)
	}
	// Pagination: halaman 2/2/2/1 tanpa tumpang tindih, total tetap 7.
	seen := map[string]bool{}
	for offset, wantLen := range map[int]int{0: 2, 2: 2, 4: 2, 6: 1, 7: 0} {
		body, rows = users(fmt.Sprintf("/v1/admin/users?limit=2&offset=%d", offset))
		if body["total"].(float64) != 7 || len(rows) != wantLen {
			t.Fatalf("limit=2 offset=%d salah: %v", offset, body)
		}
		for _, row := range rows {
			id := row.(map[string]any)["id"].(string)
			if seen[id] {
				t.Fatalf("pagination tumpang tindih di %s", id)
			}
			seen[id] = true
		}
	}
	if len(seen) != 7 {
		t.Fatalf("pagination menjangkau %d user, mau 7", len(seen))
	}
	for _, bad := range []string{
		"/v1/admin/users?plan=pro", "/v1/admin/users?plan=",
		"/v1/admin/users?limit=0", "/v1/admin/users?limit=101",
		"/v1/admin/users?limit=abc", "/v1/admin/users?offset=-1",
		"/v1/admin/users?offset=abc",
	} {
		code, _, raw := do(t, ts, "GET", bad, admin, nil, nil)
		want := 422
		if bad == "/v1/admin/users?plan=" {
			want = 200 // plan kosong = all
		}
		if code != want {
			t.Errorf("GET %s = %d, mau %d: %s", bad, code, want, raw)
		}
	}
}
