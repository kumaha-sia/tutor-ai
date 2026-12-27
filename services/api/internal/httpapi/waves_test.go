package httpapi

// Gelombang 0–7 backend tests (docs/bmad/20): every new endpoint,
// honest-refusal paths (no email config, no provider key, budget
// fence), ownership 404s, and idempotency.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/store"
)

func makeAdmin(t *testing.T, ts *httptest.Server) string {
	t.Helper()
	if _, err := store.EnsureAdmin(context.Background(), testPool, testCfg,
		"admin@example.com", "admin-password-1", "Admin"); err != nil {
		t.Fatal(err)
	}
	code, body, raw := do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "admin@example.com", "password": "admin-password-1"}, nil)
	if code != 200 {
		t.Fatalf("admin login %d %s", code, raw)
	}
	return body["accessToken"].(string)
}

func grantPlan(t *testing.T, ts *httptest.Server, adminToken, userID, plan string) {
	t.Helper()
	until := time.Now().UTC().AddDate(0, 0, 365).Format(time.RFC3339)
	code, _, raw := do(t, ts, "POST", "/v1/admin/users/"+userID+"/grant-plan", adminToken,
		map[string]any{"planId": plan, "until": until, "reason": "test grant"}, nil)
	if code != 201 {
		t.Fatalf("grant %s %d %s", plan, code, raw)
	}
}

func TestWave0ContractFixes(t *testing.T) {
	_, ts := reset(t)
	access, _, g6ID := register(t, ts, "g6@example.com")

	// G6: PATCH /me {name, locale} returns UserProfile.
	code, body, raw := do(t, ts, "PATCH", "/v1/me", access,
		map[string]any{"name": "Sari Baru", "locale": "en-US"}, nil)
	if code != 200 || body["name"] != "Sari Baru" || body["locale"] != "en-US" ||
		body["avatarInitials"] != "SB" || body["estimatedLevel"] == nil {
		t.Fatalf("PATCH /me G6 %d %s", code, raw)
	}
	code, body, _ = do(t, ts, "GET", "/v1/me", access, nil, nil)
	if code != 200 || body["locale"] != "en-US" || body["emailVerified"] != false ||
		body["verificationRequired"] != false {
		t.Fatalf("GET /me sesudah patch: %v", body)
	}

	// Onboarding contract shape round-trips (goals/interests/choices).
	code, body, raw = do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"goals": []string{"work", "travel"}, "experience": "intermediate",
		"dailyMinutes": 15, "interests": []string{"Entertainment", "Technology"},
		"notificationsChoice": "enabled", "microphoneChoice": "text-only",
		"completed": true}, nil)
	if code != 200 || body["completed"] != true || body["xpAwarded"].(float64) != 10 {
		t.Fatalf("onboarding kontrak %d %s", code, raw)
	}
	_, body, _ = do(t, ts, "GET", "/v1/me/onboarding", access, nil, nil)
	if fmt.Sprint(body["goals"]) != "[work travel]" ||
		fmt.Sprint(body["interests"]) != "[Entertainment Technology]" ||
		body["notificationsChoice"] != "enabled" || body["microphoneChoice"] != "text-only" {
		t.Fatalf("onboarding tidak utuh sesudah restart: %v", body)
	}
	_, me, _ := do(t, ts, "GET", "/v1/me", access, nil, nil)
	if me["estimatedLevel"] != "B1" {
		t.Fatalf("estimatedLevel dari experience = %v, want B1", me["estimatedLevel"])
	}

	// Preferences deep merge: second learning patch keeps the first.
	do(t, ts, "PATCH", "/v1/me/preferences", access,
		map[string]any{"learning": map[string]any{"dailyGoalMinutes": 20}}, nil)
	code, body, raw = do(t, ts, "PATCH", "/v1/me/preferences", access,
		map[string]any{"learning": map[string]any{"topics": []string{"travel"}}}, nil)
	learning := body["learning"].(map[string]any)
	if code != 200 || learning["dailyGoalMinutes"].(float64) != 20 || learning["topics"] == nil {
		t.Fatalf("deep merge preferences gagal %d %s", code, raw)
	}
	code, body, _ = do(t, ts, "PATCH", "/v1/me/preferences", access,
		map[string]any{"bogus": map[string]any{"x": 1}}, nil)
	if code != 400 || errCode(body) != "VALIDATION_ERROR" {
		t.Fatalf("preferences kunci asing harus 400: %d %v", code, body)
	}

	// False-success class fixed.
	code, _, _ = do(t, ts, "PUT", "/v1/me/saved-vocabulary/v-tidak-ada", access, map[string]any{}, nil)
	if code != 404 {
		t.Fatalf("saved-vocabulary fiktif = %d, want 404", code)
	}
	code, _, _ = do(t, ts, "PUT", "/v1/me/bookmarks/l-tidak-ada", access, map[string]any{}, nil)
	if code != 404 {
		t.Fatalf("bookmark fiktif = %d, want 404", code)
	}
	code, _, _ = do(t, ts, "PUT", "/v1/me/writing-drafts/l-tidak-ada", access,
		map[string]any{"text": "x"}, nil)
	if code != 404 {
		t.Fatalf("draft fiktif = %d, want 404", code)
	}

	// Catalog metadata is real server data.
	_, course, raw := do(t, ts, "GET", "/v1/courses/english-a1-foundations", access, nil, nil)
	if course["outcome"] == "" || course["levelFrom"] != "A1" ||
		len(course["topics"].([]any)) == 0 || len(course["lessonIds"].([]any)) != 7 {
		t.Fatalf("metadata course subset: %s", raw)
	}
	_, lesson, raw := do(t, ts, "GET", "/v1/lessons/l-a1-introduce", access, nil, nil)
	if lesson["kind"] != "speaking" || lesson["skill"] != "speaking" ||
		lesson["durationMinutes"].(float64) != 6 || lesson["locked"] != true ||
		lesson["prerequisiteLessonId"] != "l-a1-greetings" ||
		len(lesson["blocks"].([]any)) != 0 || len(lesson["exercises"].([]any)) != 0 ||
		len(lesson["vocabularyIds"].([]any)) != 1 {
		t.Fatalf("locked lesson must serve metadata only (K1): %s", raw)
	}
	if strings.Contains(raw, "correctIndex") {
		t.Fatalf("answer key bocor di lesson: %s", raw)
	}

	// Lesson start/step persist; complete scores server-side.
	code, body, _ = do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/start", access, map[string]any{}, nil)
	if code != 200 || body["step"].(float64) != 0 {
		t.Fatalf("lesson start: %d %v", code, body)
	}
	do(t, ts, "PUT", "/v1/me/lessons/l-a1-greetings/step", access, map[string]any{"step": 3}, nil)
	_, progress, _ := do(t, ts, "GET", "/v1/me/progress", access, nil, nil)
	if progress["inProgressLessonId"] != "l-a1-greetings" ||
		progress["lessonStep"].(map[string]any)["l-a1-greetings"].(float64) != 3 {
		t.Fatalf("step tidak persisten di progress: %v", progress)
	}
	answers := []map[string]any{
		{"questionId": "q-greet-1", "value": "0"}, {"questionId": "q-greet-2", "value": "1"},
		{"questionId": "q-greet-3", "value": "0"}, {"questionId": "q-greet-4", "value": "0"},
		{"questionId": "q-greet-5", "value": "1"},
	}
	code, body, raw = do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/complete", access,
		map[string]any{"answers": answers, "durationSeconds": 300},
		map[string]string{"Idempotency-Key": "complete-1"})
	if code != 200 || body["scorePercent"].(float64) != 100 || body["xpEarned"].(float64) != 20 ||
		body["firstCompletion"] != true {
		t.Fatalf("lesson complete %d %s", code, raw)
	}
	// Replay: same XP result, no double award.
	_, body, _ = do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/complete", access,
		map[string]any{"answers": answers, "durationSeconds": 300},
		map[string]string{"Idempotency-Key": "complete-1"})
	if body["xpEarned"].(float64) != 20 {
		t.Fatalf("replay complete: %v", body)
	}
	_, progress, _ = do(t, ts, "GET", "/v1/me/progress", access, nil, nil)
	if progress["minutesToday"].(float64) != 5 || progress["xpGoal"].(float64) != 500 ||
		len(progress["skills"].([]any)) != 7 || len(progress["weeklyMinutes"].([]any)) != 7 {
		t.Fatalf("progress terukur salah: %v", progress)
	}
	// Partial complete is rejected unscored (422): it must not
	// reveal correctIndex or record mastery evidence, and does not
	// complete the lesson.
	wrong := []map[string]any{{"questionId": "q-intro-1", "value": "0"}}
	code, body, raw = do(t, ts, "POST", "/v1/me/lessons/l-a1-introduce/complete", access,
		map[string]any{"answers": wrong, "durationSeconds": 60}, nil)
	if code != 422 || errCode(body) != "UNPROCESSABLE" || strings.Contains(raw, "correctIndex") {
		t.Fatalf("complete parsial harus 422 tanpa kunci: %d %s", code, raw)
	}

	// Bookmarks + drafts readable after "restart" (fresh GET).
	do(t, ts, "PUT", "/v1/me/bookmarks/l-a1-greetings", access, map[string]any{}, nil)
	_, bookmarks, _ := do(t, ts, "GET", "/v1/me/bookmarks", access, nil, nil)
	if fmt.Sprint(bookmarks["lessonIds"]) != "[l-a1-greetings]" {
		t.Fatalf("bookmarks GET: %v", bookmarks)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE lessons SET kind='writing' WHERE slug='l-a1-greetings'`); err != nil {
		t.Fatal(err)
	}
	do(t, ts, "PUT", "/v1/me/writing-drafts/l-a1-greetings", access,
		map[string]any{"text": "I would like some rice."}, nil)
	_, draft, _ := do(t, ts, "GET", "/v1/me/writing-drafts/l-a1-greetings", access, nil, nil)
	if draft["text"] != "I would like some rice." {
		t.Fatalf("draft GET: %v", draft)
	}

	expireTrial(t, g6ID) // free sesudah trial
	// Pro gating enforced server-side.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE lessons SET pro_only=true WHERE slug='l-a1-numbers'`); err != nil {
		t.Fatal(err)
	}
	code, body, _ = do(t, ts, "GET", "/v1/lessons/l-a1-numbers", access, nil, nil)
	if code != 403 || errCode(body) != "PRO_REQUIRED" {
		t.Fatalf("lesson Pro untuk free = %d %v, want 403 PRO_REQUIRED", code, body)
	}
	code, _, _ = do(t, ts, "POST", "/v1/me/lessons/l-a1-numbers/start", access, map[string]any{}, nil)
	if code != 403 {
		t.Fatalf("start lesson Pro = %d, want 403", code)
	}

	// History carries real duration/title.
	_, history, _ := do(t, ts, "GET", "/v1/me/history", access, nil, nil)
	found := false
	for _, item := range history["items"].([]any) {
		entry := item.(map[string]any)
		if entry["lessonId"] == "l-a1-greetings" && entry["durationMinutes"].(float64) == 5 {
			found = true
		}
	}
	if !found {
		t.Fatalf("history tanpa durasi nyata: %v", history)
	}
	// Skill detail endpoint.
	code, skill, _ := do(t, ts, "GET", "/v1/me/skills/grammar", access, nil, nil)
	if code != 200 || skill["skill"] != "grammar" || skill["evidence"] == "" {
		t.Fatalf("skill detail %d %v", code, skill)
	}
	code, _, _ = do(t, ts, "GET", "/v1/me/skills/bogus", access, nil, nil)
	if code != 404 {
		t.Fatalf("skill tak dikenal = %d, want 404", code)
	}
	// Welcome notification producer.
	_, notifs, _ := do(t, ts, "GET", "/v1/me/notifications", access, nil, nil)
	if len(notifs["items"].([]any)) == 0 {
		t.Fatal("inbox kosong: produsen notifikasi tidak jalan")
	}
}

func TestWave1CatalogStaticAndMilestones(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "static@example.com")

	code, body, raw := do(t, ts, "GET", "/v1/milestones", access, nil, nil)
	// 7 milestone awal + 2 milestone hari pertama doc 75 (target 1).
	if code != 200 || len(body["items"].([]any)) != 9 {
		t.Fatalf("milestones %d %s", code, raw)
	}
	_, body, _ = do(t, ts, "GET", "/v1/me/milestones", access, nil, nil)
	first := body["items"].([]any)[0].(map[string]any)
	if first["value"].(float64) != 0 || first["achieved"] != false {
		t.Fatalf("milestone pengguna baru harus 0/jujur: %v", first)
	}
	// Milestone hari pertama (doc 75) memimpin daftar, target 1.
	if first["target"].(float64) != 1 {
		t.Fatalf("milestone pertama harus target hari pertama: %v", first)
	}
	// Reach 500 XP through a ledger event -> granted once + notified.
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO xp_ledger(id,user_id,delta,reason,ref) VALUES(gen_random_uuid(),$1,500,'test','m1')`,
		userID); err != nil {
		t.Fatal(err)
	}
	_, body, _ = do(t, ts, "GET", "/v1/me/milestones", access, nil, nil)
	var xp500 map[string]any
	for _, item := range body["items"].([]any) {
		if item.(map[string]any)["id"] == "m-xp-500" {
			xp500 = item.(map[string]any)
		}
	}
	if xp500 == nil || xp500["achieved"] != true || xp500["achievedAt"] == nil || xp500["value"].(float64) != 500 {
		t.Fatalf("milestone 500 XP tidak diberikan: %v", xp500)
	}
	_, notifs, _ := do(t, ts, "GET", "/v1/me/notifications", access, nil, nil)
	count := 0
	for _, item := range notifs["items"].([]any) {
		if strings.Contains(item.(map[string]any)["title"].(string), "Pencapaian") {
			count++
		}
	}
	// Second evaluation must not duplicate.
	do(t, ts, "GET", "/v1/me/milestones", access, nil, nil)
	_, notifs, _ = do(t, ts, "GET", "/v1/me/notifications", access, nil, nil)
	count2 := 0
	for _, item := range notifs["items"].([]any) {
		if strings.Contains(item.(map[string]any)["title"].(string), "Pencapaian") {
			count2++
		}
	}
	if count != 1 || count2 != 1 {
		t.Fatalf("notifikasi milestone dobel: %d lalu %d", count, count2)
	}

	code, body, _ = do(t, ts, "GET", "/v1/faqs", "", nil, nil)
	// 7 FAQ awal + pembayaran Midtrans + trial + streak freeze.
	if code != 200 || len(body["items"].([]any)) != 10 {
		t.Fatalf("faqs publik %d %v", code, body)
	}
	code, body, _ = do(t, ts, "GET", "/v1/legal/terms", "", nil, nil)
	// Legal 0.3-draft: checkout Midtrans Rp49.000 apa adanya +
	// klausul trial, tetap berlabel draf belum final.
	if code != 200 || body["version"].(string) != "0.3-draft" ||
		!strings.Contains(body["body"].(string), "trial") ||
		!strings.Contains(body["body"].(string), "draf") ||
		!strings.Contains(body["body"].(string), "Midtrans") ||
		!strings.Contains(body["body"].(string), "Rp49.000") ||
		strings.Contains(body["body"].(string), "checkout pembayaran belum tersedia") {
		t.Fatalf("legal terms 0.3-draft: %d %v", code, body)
	}
	code, _, _ = do(t, ts, "GET", "/v1/legal/bogus", "", nil, nil)
	if code != 404 {
		t.Fatalf("legal tak dikenal = %d, want 404", code)
	}
	code, body, _ = do(t, ts, "GET", "/v1/pronunciation/phrases", access, nil, nil)
	if code != 200 || len(body["items"].([]any)) != 4 {
		t.Fatalf("pronunciation phrases %d %v", code, body)
	}
}

func TestWave2RecoveryWithoutEmail(t *testing.T) {
	_, ts := reset(t)
	access, refresh, _ := register(t, ts, "manual@example.com")

	// No SMTP: honest 503, no enumeration, no fake send claim.
	for _, email := range []string{"manual@example.com", "tidak-ada@example.com"} {
		code, body, _ := do(t, ts, "POST", "/v1/auth/forgot-password", "",
			map[string]any{"email": email}, nil)
		if code != 503 || errCode(body) != "EMAIL_NOT_CONFIGURED" {
			t.Fatalf("forgot tanpa SMTP (%s) = %d %v", email, code, body)
		}
	}
	code, body, _ := do(t, ts, "POST", "/v1/auth/verify-email/resend", access, map[string]any{}, nil)
	if code != 503 || errCode(body) != "EMAIL_NOT_CONFIGURED" {
		t.Fatalf("resend tanpa SMTP = %d %v", code, body)
	}

	// Operator manual path: adminctl code resets the password and
	// revokes every old session.
	code2, err := store.IssueAuthCode(context.Background(), testPool, testCfg,
		"manual@example.com", "reset")
	if err != nil {
		t.Fatal(err)
	}
	// Code is hashed at rest, audit carries no code.
	var storedHash []byte
	var auditDetail string
	_ = testPool.QueryRow(context.Background(),
		`SELECT code_hash FROM auth_codes ORDER BY created_at DESC LIMIT 1`).Scan(&storedHash)
	_ = testPool.QueryRow(context.Background(),
		`SELECT detail::text FROM audit_log WHERE action='admin.issue_code' ORDER BY created_at DESC LIMIT 1`).Scan(&auditDetail)
	if strings.Contains(string(storedHash), code2) || strings.Contains(auditDetail, code2) {
		t.Fatal("kode bocor plaintext di DB/audit")
	}
	code, _, raw := do(t, ts, "POST", "/v1/auth/reset-password", "", map[string]any{
		"email": "manual@example.com", "code": code2, "newPassword": "sandi-baru-kuat-1"}, nil)
	if code != 204 {
		t.Fatalf("reset via kode operator %d %s", code, raw)
	}
	code, _, _ = do(t, ts, "POST", "/v1/auth/refresh", "",
		map[string]any{"refreshToken": refresh}, nil)
	if code != 401 {
		t.Fatalf("refresh lama sesudah reset = %d, want 401", code)
	}
	// Code is single-use.
	code, _, _ = do(t, ts, "POST", "/v1/auth/reset-password", "", map[string]any{
		"email": "manual@example.com", "code": code2, "newPassword": "sandi-lain-kuat-1"}, nil)
	if code != 400 {
		t.Fatalf("kode reset dipakai ulang = %d, want 400", code)
	}
	code, body, _ = do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "manual@example.com", "password": "sandi-baru-kuat-1"}, nil)
	if code != 200 {
		t.Fatalf("login sandi baru %d %v", code, body)
	}
	access = body["accessToken"].(string)

	// Change password revokes other sessions, current continues.
	_, other, _ := do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "manual@example.com", "password": "sandi-baru-kuat-1"}, nil)
	otherAccess := other["accessToken"].(string)
	code, _, _ = do(t, ts, "POST", "/v1/auth/change-password", access, map[string]any{
		"currentPassword": "sandi-baru-kuat-1", "newPassword": "sandi-final-kuat-1"}, nil)
	if code != 200 {
		t.Fatalf("change-password %d", code)
	}
	code, _, _ = do(t, ts, "GET", "/v1/me", otherAccess, nil, nil)
	if code != 401 {
		t.Fatalf("sesi lain sesudah change-password = %d, want 401", code)
	}
	code, _, _ = do(t, ts, "GET", "/v1/me", access, nil, nil)
	if code != 200 {
		t.Fatalf("sesi saat ini harus lanjut: %d", code)
	}
	// Reauth token.
	code, body, _ = do(t, ts, "POST", "/v1/auth/reauth", access,
		map[string]any{"password": "sandi-final-kuat-1"}, nil)
	if code != 200 || body["reauthToken"] == "" {
		t.Fatalf("reauth %d %v", code, body)
	}
}

func TestWave2RecoveryWithFakeMail(t *testing.T) {
	s, ts := reset(t)
	var mu sync.Mutex
	var sent []struct{ to, subject, body string }
	s.mailSender = func(to, subject, body string) error {
		mu.Lock()
		defer mu.Unlock()
		sent = append(sent, struct{ to, subject, body string }{to, subject, body})
		return nil
	}
	waitMail := func(n int) {
		t.Helper()
		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			mu.Lock()
			got := len(sent)
			mu.Unlock()
			if got >= n {
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
		t.Fatalf("email ke-%d tidak terkirim via outbox async", n)
	}
	codeFromMail := func() string {
		mu.Lock()
		defer mu.Unlock()
		last := sent[len(sent)-1].body
		for _, field := range strings.Fields(last) {
			field = strings.Trim(field, ".")
			if len(field) == 6 {
				if _, err := fmt.Sscanf(field, "%d", new(int)); err == nil {
					return field
				}
			}
		}
		t.Fatalf("kode tidak ada di email: %q", last)
		return ""
	}
	access, _, _ := register(t, ts, "smtp@example.com")
	_, me, _ := do(t, ts, "GET", "/v1/me", access, nil, nil)
	if me["verificationRequired"] != true || me["emailVerified"] != false {
		t.Fatalf("dengan SMTP verificationRequired harus true: %v", me)
	}
	waitMail(1) // outbox sends async; request must not block on SMTP
	// Outbox payload deleted after send. The delete runs in the
	// outbox goroutine after the sender returns, so poll with a
	// deadline instead of racing it (audit 50 H-1).
	payloadDeadline := time.Now().Add(5 * time.Second)
	for {
		var payloadNull bool
		_ = testPool.QueryRow(context.Background(),
			`SELECT payload_ciphertext IS NULL FROM email_outbox ORDER BY created_at DESC LIMIT 1`).Scan(&payloadNull)
		if payloadNull {
			break
		}
		if time.Now().After(payloadDeadline) {
			t.Fatal("payload outbox harus dihapus sesudah terkirim")
		}
		time.Sleep(20 * time.Millisecond)
	}
	verifyCode := codeFromMail()
	code, _, _ := do(t, ts, "POST", "/v1/auth/verify-email", access,
		map[string]any{"code": "000000"}, nil)
	if verifyCode != "000000" && code != 400 {
		t.Fatalf("kode verifikasi salah = %d, want 400", code)
	}
	code, body, _ := do(t, ts, "POST", "/v1/auth/verify-email", access,
		map[string]any{"code": verifyCode}, nil)
	if code != 200 || body["emailVerified"] != true {
		t.Fatalf("verify-email %d %v", code, body)
	}
	// Forgot: generic 202 for known and unknown alike.
	for _, email := range []string{"smtp@example.com", "ghost@example.com"} {
		code, _, _ := do(t, ts, "POST", "/v1/auth/forgot-password", "",
			map[string]any{"email": email}, nil)
		if code != 202 {
			t.Fatalf("forgot SMTP (%s) = %d, want 202 generik", email, code)
		}
	}
	waitMail(2)
	resetCode := codeFromMail()
	code, _, _ = do(t, ts, "POST", "/v1/auth/reset-password", "", map[string]any{
		"email": "smtp@example.com", "code": resetCode, "newPassword": "sandi-reset-kuat-1"}, nil)
	if code != 204 {
		t.Fatalf("reset via email %d", code)
	}
	// Brute force: 5 wrong attempts burn the code.
	access2, _, _ := register(t, ts, "brute@example.com")
	waitMail(3)
	good := codeFromMail()
	for i := 0; i < 5; i++ {
		do(t, ts, "POST", "/v1/auth/verify-email", access2, map[string]any{"code": "999999"}, nil)
	}
	if good != "999999" {
		code, _, _ := do(t, ts, "POST", "/v1/auth/verify-email", access2,
			map[string]any{"code": good}, nil)
		if code != 400 {
			t.Fatalf("kode hangus sesudah 5 percobaan salah, dapat %d", code)
		}
	}
}

// fakeTextProvider is a Gemini generateContent stand-in.
func fakeTextProvider(t *testing.T) (*httptest.Server, *int) {
	t.Helper()
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Header.Get("x-goog-api-key") == "" {
			t.Error("provider dipanggil tanpa api key header")
		}
		var req struct {
			Contents []struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"contents"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		last := ""
		if len(req.Contents) > 0 {
			last = req.Contents[len(req.Contents)-1].Parts[0].Text
		}
		var reply string
		if strings.Contains(last, "My writing:") {
			reply = `{"summary":"Clear invitation.","strengths":["Polite tone"],"suggestions":["Add a specific time."]}`
		} else {
			reply = `{"reply":"Great! What did you do there?","correction":"I went to Bandung yesterday.","explanation":"Use past tense for finished actions."}`
		}
		raw, _ := json.Marshal(map[string]any{
			"candidates": []map[string]any{{"content": map[string]any{
				"parts": []map[string]any{{"text": reply}}}}},
			"usageMetadata": map[string]any{"promptTokenCount": 120, "candidatesTokenCount": 40},
		})
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(raw)
	}))
	t.Cleanup(srv.Close)
	return srv, &calls
}

func TestWave3TextTutorAndWriting(t *testing.T) {
	s, ts := reset(t)
	access, _, userID := register(t, ts, "tutor@example.com")
	admin := makeAdmin(t, ts)

	expireTrial(t, userID) // free sesudah trial
	// Create conversation: opening from scenario, Pro mode gated.
	code, body, _ := do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"modeId": "interview", "scenarioId": "s-interview-1"}}, nil)
	if code != 403 || errCode(body) != "PRO_REQUIRED" {
		t.Fatalf("mode Pro untuk free = %d %v", code, body)
	}
	code, conv, raw := do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"modeId": "roleplay", "scenarioId": "s-role-cafe",
			"difficulty": "A2", "correction": "balanced", "style": "guided",
			"accent": "American", "durationMinutes": 5}},
		map[string]string{"Idempotency-Key": "conv-1"})
	if code != 201 || len(conv["messages"].([]any)) != 1 {
		t.Fatalf("create conversation %d %s", code, raw)
	}
	convID := conv["id"].(string)
	// Idempotent create replay.
	_, conv2, _ := do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"modeId": "roleplay", "scenarioId": "s-role-cafe"}},
		map[string]string{"Idempotency-Key": "conv-1"})
	if conv2["id"] != convID {
		t.Fatal("create conversation idempoten gagal")
	}

	// No consent -> 403; consent but no provider key -> honest 503.
	code, body, _ = do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
		map[string]any{"text": "I go to Bandung yesterday"}, nil)
	if code != 403 || errCode(body) != "CONSENT_REQUIRED" {
		t.Fatalf("tanpa consent AI = %d %v", code, body)
	}
	do(t, ts, "POST", "/v1/me/consents", access, map[string]any{
		"kind": "ai_processing", "granted": true, "policyVersion": aiPolicyVersion}, nil)
	code, body, _ = do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
		map[string]any{"text": "I go to Bandung yesterday"}, nil)
	if code != 503 || errCode(body) != "SERVICE_UNAVAILABLE" {
		t.Fatalf("tanpa key provider harus 503 jujur: %d %v", code, body)
	}

	// Admin sets the encrypted key; fake provider answers.
	fake, calls := fakeTextProvider(t)
	s.textBaseURL = fake.URL
	code, body, raw = do(t, ts, "PUT",
		"/v1/admin/providers/text_generation/gemini_text/api-key", admin,
		map[string]any{"apiKey": "test-gemini-key-1234"}, nil)
	if code != 200 || strings.Contains(raw, "test-gemini-key-1234") {
		t.Fatalf("set api key teks %d %s", code, raw)
	}
	for i := 0; i < 3; i++ {
		code, body, raw = do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
			map[string]any{"text": "I go to Bandung yesterday"},
			map[string]string{"Idempotency-Key": fmt.Sprintf("msg-%d", i)})
		if code != 200 {
			t.Fatalf("pesan tutor %d: %d %s", i, code, raw)
		}
		reply := body["tutorReply"].(map[string]any)
		if reply["text"] == "" || reply["correction"] == "" {
			t.Fatalf("balasan tutor tidak terstruktur: %v", reply)
		}
	}
	if *calls != 3 {
		t.Fatalf("provider dipanggil %d kali, want 3", *calls)
	}
	// Usage recorded with real token counts.
	var usageCount int
	var inTokens int64
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*),COALESCE(SUM(input_tokens),0) FROM ai_usage_events WHERE user_id=$1`, userID).
		Scan(&usageCount, &inTokens)
	if usageCount != 3 || inTokens != 360 {
		t.Fatalf("ai_usage_events = %d/%d, want 3/360", usageCount, inTokens)
	}
	// Other user's conversation is 404.
	other, _, _ := register(t, ts, "other@example.com")
	code, _, _ = do(t, ts, "GET", "/v1/conversations/"+convID, other, nil, nil)
	if code != 404 {
		t.Fatalf("percakapan orang lain = %d, want 404", code)
	}
	// End: XP +20 once (>=3 learner turns), idempotent.
	code, body, _ = do(t, ts, "POST", "/v1/conversations/"+convID+"/end", access, map[string]any{}, nil)
	if code != 200 || body["xpEarned"].(float64) != 20 || body["summary"] == "" {
		t.Fatalf("end conversation %d %v", code, body)
	}
	_, body, _ = do(t, ts, "POST", "/v1/conversations/"+convID+"/end", access, map[string]any{}, nil)
	if body["xpEarned"].(float64) != 20 {
		t.Fatalf("end ulang harus idempoten: %v", body)
	}
	var xpRows int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM xp_ledger WHERE user_id=$1 AND reason='conversation'`, userID).Scan(&xpRows)
	if xpRows != 1 {
		t.Fatalf("XP conversation dobel: %d baris", xpRows)
	}
	// Merged conversation list carries the text conversation.
	_, list, _ := do(t, ts, "GET", "/v1/conversations", access, nil, nil)
	if len(list["items"].([]any)) == 0 {
		t.Fatal("daftar percakapan kosong sesudah tutor teks")
	}

	// Voice Pro mode gated server-side too (after recording consent).
	do(t, ts, "POST", "/v1/me/consents", access, map[string]any{
		"kind": "recording", "granted": true}, nil)
	code, body, _ = do(t, ts, "POST", "/v1/voice/sessions", access, map[string]any{
		"modeId": "interview", "scenarioId": "s-interview-1"},
		map[string]string{"Idempotency-Key": "voice-pro-1"})
	if code != 403 || errCode(body) != "PRO_REQUIRED" {
		t.Fatalf("voice mode Pro untuk free = %d %v", code, body)
	}
	code, body, _ = do(t, ts, "POST", "/v1/voice/sessions", access, map[string]any{
		"scenarioId": "s-tidak-ada"},
		map[string]string{"Idempotency-Key": "voice-bogus-1"})
	if code != 400 {
		t.Fatalf("voice skenario tak dikenal = %d %v", code, body)
	}

	// Writing feedback: structured, server word count, short rejected.
	code, body, raw = do(t, ts, "POST", "/v1/writing/feedback", access, map[string]any{
		"text":   "Hi Ana, would you like to practise English with me this week? We can meet on Saturday morning at the library.",
		"prompt": "Invite a friend to practise English."},
		map[string]string{"Idempotency-Key": "write-1"})
	if code != 200 || body["wordCount"].(float64) != 21 || body["summary"] == "" {
		t.Fatalf("writing feedback %d %s", code, raw)
	}
	code, _, _ = do(t, ts, "POST", "/v1/writing/feedback", access,
		map[string]any{"text": "Too short.", "prompt": "x"}, nil)
	if code != 422 {
		t.Fatalf("writing terlalu pendek = %d, want 422", code)
	}

	// Budget fence: tiny daily budget -> 503 PROVIDER_BUDGET_EXHAUSTED.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE provider_configs SET daily_budget_micro_usd=1
		 WHERE capability='text_generation'`); err != nil {
		t.Fatal(err)
	}
	_, conv3, _ := do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"modeId": "free-talk", "scenarioId": "s-free-day"}}, nil)
	code, body, _ = do(t, ts, "POST",
		"/v1/conversations/"+conv3["id"].(string)+"/messages", access,
		map[string]any{"text": "Hello tutor"}, nil)
	if code != 503 || errCode(body) != "PROVIDER_BUDGET_EXHAUSTED" {
		t.Fatalf("budget habis = %d %v", code, body)
	}
	// Daily quota: 30 free messages used -> 403 (restore budget first).
	if _, err := testPool.Exec(context.Background(),
		`UPDATE provider_configs SET daily_budget_micro_usd=5000000 WHERE capability='text_generation'`); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 30; i++ {
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO ai_usage_events(id,user_id,capability,provider_key,kind)
			 VALUES(gen_random_uuid(),$1,'text_generation','gemini_text','text_message')`, userID); err != nil {
			t.Fatal(err)
		}
	}
	code, body, _ = do(t, ts, "POST",
		"/v1/conversations/"+conv3["id"].(string)+"/messages", access,
		map[string]any{"text": "Hello again"}, nil)
	if code != 403 || errCode(body) != "QUOTA_EXHAUSTED" {
		t.Fatalf("kuota harian teks = %d %v", code, body)
	}
}

func TestWave4Assessments(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "assess@example.com")

	code, body, raw := do(t, ts, "GET", "/v1/assessments/types", access, nil, nil)
	if code != 200 || len(body["items"].([]any)) != 4 {
		t.Fatalf("assessment types %d %s", code, raw)
	}
	code, start, raw := do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "placement"},
		map[string]string{"Idempotency-Key": "place-1"})
	if code != 201 || len(start["questions"].([]any)) != 10 {
		t.Fatalf("start placement %d %s", code, raw)
	}
	for _, leak := range []string{"correctIndex", "acceptedAnswers", "explanation", "\"pairs\""} {
		if strings.Contains(raw, leak) {
			t.Fatalf("answer key %s bocor di attempt: %s", leak, raw)
		}
	}
	if !strings.Contains(raw, "matchingRight") {
		t.Fatal("matching harus dikirim left/right terpisah")
	}
	attemptID := start["attemptId"].(string)
	// Options are shuffled per attempt: answer with the displayed
	// index of the correct option text, like a real client.
	displayedIndex := func(qid, correctText string) string {
		for _, qAny := range start["questions"].([]any) {
			q := qAny.(map[string]any)
			if q["id"] != qid {
				continue
			}
			for i, opt := range q["options"].([]any) {
				if opt == correctText {
					return fmt.Sprintf("%d", i)
				}
			}
		}
		t.Fatalf("opsi %q tidak ada di %s", correctText, qid)
		return ""
	}
	answers := map[string]string{
		"aq1": displayedIndex("aq1", "goes"), "aq2": displayedIndex("aq2", "since"),
		"aq3": "schedule", "aq4": displayedIndex("aq4", "respectful"),
		"aq5":  displayedIndex("aq5", "Platform seven"),
		"aq6":  displayedIndex("aq6", "Leave bags at the front desk"),
		"aq8":  displayedIndex("aq8", "had"),
		"aq7":  `{"deadline":"latest finish time","journey":"travel from place to place","suggest":"offer an idea"}`,
		"aq9":  "Last weekend I went to the beach with my family because the weather was good, and then we ate seafood together after swimming.",
		"aq10": "Hi Ana, would you like to practise English with me this week? We can meet on Saturday because I am free, and then have coffee after.",
	}
	for qid, value := range answers {
		code, _, raw := do(t, ts, "PUT",
			"/v1/assessments/attempts/"+attemptID+"/answers/"+qid, access,
			map[string]any{"value": value}, nil)
		if code != 200 {
			t.Fatalf("autosave %s %d %s", qid, code, raw)
		}
	}
	code, result, raw := do(t, ts, "POST", "/v1/assessments/attempts/"+attemptID+"/submit",
		access, map[string]any{}, map[string]string{"Idempotency-Key": "submit-place-1"})
	if code != 200 || result["scorePercent"].(float64) < 90 ||
		result["xpEarned"].(float64) != 30 || len(result["skillScores"].(map[string]any)) == 0 {
		t.Fatalf("submit placement %d %s", code, raw)
	}
	estimated := result["estimatedLevel"].(string)
	_, me, _ := do(t, ts, "GET", "/v1/me", access, nil, nil)
	if me["estimatedLevel"] != estimated {
		t.Fatalf("estimatedLevel tidak diperbarui: me=%v result=%v", me["estimatedLevel"], estimated)
	}
	// Replay + cooldown + results + review ownership.
	_, replay, _ := do(t, ts, "POST", "/v1/assessments/attempts/"+attemptID+"/submit",
		access, map[string]any{}, map[string]string{"Idempotency-Key": "submit-place-1"})
	if replay["idempotentReplay"] != true {
		t.Fatalf("submit replay: %v", replay)
	}
	code, body, _ = do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "placement"}, nil)
	if code != 409 || errCode(body) != "RETAKE_NOT_ALLOWED" {
		t.Fatalf("retake dalam cooldown = %d %v", code, body)
	}
	if body["error"].(map[string]any)["details"].(map[string]any)["availableAt"] == nil {
		t.Fatal("cooldown tanpa availableAt")
	}
	_, results, _ := do(t, ts, "GET", "/v1/assessments/results", access, nil, nil)
	if len(results["items"].([]any)) != 1 {
		t.Fatalf("results mandiri: %v", results)
	}
	code, review, raw := do(t, ts, "GET", "/v1/assessments/results/"+attemptID+"/review", access, nil, nil)
	if code != 200 || !strings.Contains(raw, "correctIndex") {
		t.Fatalf("review sesudah submit %d %s", code, raw)
	}
	_ = review
	other, _, _ := register(t, ts, "assess-other@example.com")
	code, _, _ = do(t, ts, "GET", "/v1/assessments/results/"+attemptID+"/review", other, nil, nil)
	if code != 404 {
		t.Fatalf("review orang lain = %d, want 404", code)
	}
	code, _, _ = do(t, ts, "GET", "/v1/assessments/results/"+attemptID, other, nil, nil)
	if code != 404 {
		t.Fatalf("result orang lain = %d, want 404", code)
	}
}

func TestWave5SubscriptionCancel(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "sub@example.com")
	admin := makeAdmin(t, ts)

	_, plans, raw := do(t, ts, "GET", "/v1/plans", "", nil, nil)
	foundAnnual := false
	for _, item := range plans["items"].([]any) {
		plan := item.(map[string]any)
		if plan["id"] == "premium-annual" && plan["amountMinor"].(float64) == 399000 && plan["currency"] == "IDR" && plan["priceLabel"] == "Rp399.000" &&
			len(plan["benefits"].([]any)) > 0 {
			foundAnnual = true
		}
	}
	if !foundAnnual {
		t.Fatalf("plan tahunan Rp399.000 tidak ada: %s", raw)
	}
	code, body, _ := do(t, ts, "POST", "/v1/me/subscription/cancel", access,
		map[string]any{"reason": "mahal"}, nil)
	if code != 422 {
		t.Fatalf("cancel saat free = %d %v, want 422", code, body)
	}
	grantPlan(t, ts, admin, userID, "premium-annual")
	_, sub, _ := do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if sub["status"] != "active" || sub["billingSource"] != "Manual grant" ||
		sub["planId"] != "premium-annual" {
		t.Fatalf("subscription tahunan: %v", sub)
	}
	usage := sub["usage"].(map[string]any)
	if usage["voiceMinutesLimit"].(float64) != 300 ||
		usage["textMessagesLimitPerDay"].(float64) != 300 ||
		usage["assessmentsUnlimited"] != false { // QA29 S2: cooldown, never unlimited
		t.Fatalf("usage per fitur salah: %v", usage)
	}
	code, body, _ = do(t, ts, "POST", "/v1/me/subscription/cancel", access,
		map[string]any{"reason": "istirahat dulu"}, nil)
	if code != 200 || body["status"] != "cancelled" || body["accessUntil"] == nil {
		t.Fatalf("cancel grant %d %v", code, body)
	}
	_, sub, _ = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if sub["status"] != "cancelled" || sub["accessUntil"] == nil {
		t.Fatalf("status sesudah cancel: %v", sub)
	}
	// Cancel again idempotent; access continues (Pro mode allowed).
	code, _, _ = do(t, ts, "POST", "/v1/me/subscription/cancel", access, map[string]any{}, nil)
	if code != 200 {
		t.Fatalf("cancel kedua idempoten = %d", code)
	}
	code, _, raw = do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"modeId": "interview", "scenarioId": "s-interview-1"}}, nil)
	if code != 201 {
		t.Fatalf("akses Pro selama masa cancelled harus lanjut: %d %s", code, raw)
	}
	code, body, _ = do(t, ts, "POST", "/v1/me/subscription/uncancel", access, map[string]any{}, nil)
	if code != 200 || body["status"] != "active" {
		t.Fatalf("uncancel %d %v", code, body)
	}
	var reason string
	_ = testPool.QueryRow(context.Background(),
		`SELECT cancel_reason FROM entitlements WHERE user_id=$1 AND plan_slug='premium-annual'`, userID).Scan(&reason)
	// Reason was stored at cancel time, cleared on uncancel.
	if reason != "" {
		t.Fatalf("cancel_reason sesudah uncancel = %q", reason)
	}
}

func TestWave6PrivacyExportDeleteSupport(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "privacy@example.com")
	admin := makeAdmin(t, ts)

	code, _, _ := do(t, ts, "POST", "/v1/me/data-export", access,
		map[string]any{"password": "salah-password"}, nil)
	if code != 401 {
		t.Fatalf("export password salah = %d, want 401", code)
	}
	code, export, raw := do(t, ts, "POST", "/v1/me/data-export", access,
		map[string]any{"password": "kata-sandi-kuat-1"}, nil)
	if code != 202 || export["downloadToken"] == "" {
		t.Fatalf("export %d %s", code, raw)
	}
	requestID := export["requestId"].(string)
	token := export["downloadToken"].(string)
	other, _, _ := register(t, ts, "privacy-other@example.com")
	code, _, _ = do(t, ts, "GET", "/v1/me/data-export/"+requestID, other, nil, nil)
	if code != 404 {
		t.Fatalf("status ekspor orang lain = %d, want 404", code)
	}
	code, bundle, raw := do(t, ts, "GET",
		"/v1/me/data-export/"+requestID+"/download?token="+token, "", nil, nil)
	if code != 200 || bundle["user"].(map[string]any)["email"] != "privacy@example.com" {
		t.Fatalf("download bundle %d %s", code, raw)
	}
	for _, secret := range []string{"password_hash", "passwordHash", "api_key", "refreshToken", "token_hash"} {
		if strings.Contains(raw, secret) {
			t.Fatalf("bundle ekspor mengandung secret %s", secret)
		}
	}
	code, _, _ = do(t, ts, "GET",
		"/v1/me/data-export/"+requestID+"/download?token="+token, "", nil, nil)
	if code != 410 {
		t.Fatalf("unduhan kedua = %d, want 410 sekali pakai", code)
	}
	// One export per day.
	code, _, _ = do(t, ts, "POST", "/v1/me/data-export", access,
		map[string]any{"password": "kata-sandi-kuat-1"}, nil)
	if code != 429 {
		t.Fatalf("ekspor kedua sehari = %d, want 429", code)
	}

	// Support message stored + visible to admin.
	code, support, _ := do(t, ts, "POST", "/v1/support/messages", access,
		map[string]any{"message": "Audio lesson tidak bunyi"}, nil)
	if code != 201 || support["status"] != "received" {
		t.Fatalf("support %d %v", code, support)
	}
	_, list, _ := do(t, ts, "GET", "/v1/admin/support/messages", admin, nil, nil)
	if len(list["items"].([]any)) != 1 {
		t.Fatalf("admin support list: %v", list)
	}
	code, _, _ = do(t, ts, "GET", "/v1/admin/support/messages", access, nil, nil)
	if code != 403 {
		t.Fatalf("support list untuk learner = %d, want 403", code)
	}

	// Delete: wrong password deletes nothing; correct hard-deletes.
	code, _, _ = do(t, ts, "DELETE", "/v1/me", access,
		map[string]any{"password": "salah", "confirm": true}, nil)
	if code != 401 {
		t.Fatalf("delete password salah = %d", code)
	}
	code, _, raw = do(t, ts, "DELETE", "/v1/me", access,
		map[string]any{"password": "kata-sandi-kuat-1", "confirm": true}, nil)
	if code != 204 {
		t.Fatalf("delete akun %d %s", code, raw)
	}
	var remaining int
	_ = testPool.QueryRow(context.Background(), `SELECT
		(SELECT COUNT(*) FROM users WHERE id=$1)+
		(SELECT COUNT(*) FROM learner_profiles WHERE user_id=$1)+
		(SELECT COUNT(*) FROM xp_ledger WHERE user_id=$1)+
		(SELECT COUNT(*) FROM entitlements WHERE user_id=$1)+
		(SELECT COUNT(*) FROM notifications WHERE user_id=$1)`, userID).Scan(&remaining)
	if remaining != 0 {
		t.Fatalf("baris tersisa sesudah hard delete: %d", remaining)
	}
	var tombstone string
	_ = testPool.QueryRow(context.Background(),
		`SELECT target FROM audit_log WHERE action='privacy.account_deleted' ORDER BY created_at DESC LIMIT 1`).Scan(&tombstone)
	if tombstone == "" || strings.Contains(tombstone, "privacy@example.com") || tombstone == userID {
		t.Fatalf("tombstone harus hash tanpa PII: %q", tombstone)
	}
	code, _, _ = do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "privacy@example.com", "password": "kata-sandi-kuat-1"}, nil)
	if code != 401 {
		t.Fatalf("login sesudah hapus = %d, want 401", code)
	}
	// Same email can register again as a fresh empty account.
	code, body, _ := do(t, ts, "POST", "/v1/auth/register", "", map[string]any{
		"name": "Baru", "email": "privacy@example.com", "password": "kata-sandi-kuat-2", "dateOfBirth": "2000-01-01"}, nil)
	if code != 201 || body["user"].(map[string]any)["id"] == userID {
		t.Fatalf("daftar ulang email sama %d %v", code, body)
	}
}
