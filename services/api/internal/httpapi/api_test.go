package httpapi

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/store"
)

var (
	testPool *pgxpool.Pool
	testCfg  *platform.Config
)

func TestMain(m *testing.M) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		fmt.Println("TEST_DATABASE_URL kosong: tes integrasi dilewati (unit tetap jalan)")
		os.Exit(m.Run())
	}
	os.Setenv("DATABASE_URL", url)
	os.Setenv("ARGON_FAST", "1")
	os.Setenv("WEBHOOK_SECRET", "test-webhook-secret")
	os.Setenv("ENCRYPTION_MASTER_KEY", "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	cfg, err := platform.LoadConfig()
	if err != nil {
		panic(err)
	}
	testCfg = cfg
	pool, err := store.Open(context.Background(), url)
	if err != nil {
		panic(err)
	}
	testPool = pool
	os.Exit(m.Run())
}

func reset(t *testing.T) (*Server, *httptest.Server) {
	t.Helper()
	if testPool == nil {
		t.Skip("TEST_DATABASE_URL tidak diset")
	}
	ctx := context.Background()
	if _, err := testPool.Exec(ctx, `DROP SCHEMA public CASCADE; CREATE SCHEMA public`); err != nil {
		t.Fatal(err)
	}
	if err := store.Migrate(ctx, testPool, "up"); err != nil {
		t.Fatal(err)
	}
	if err := store.Seed(ctx, testPool); err != nil {
		t.Fatal(err)
	}
	// Seed twice must be a no-op (idempotent, PRD epic 0.2/3.2).
	if err := store.Seed(ctx, testPool); err != nil {
		t.Fatal(err)
	}
	var courses, modules, lessons, exercises int
	err := testPool.QueryRow(ctx, `SELECT (SELECT COUNT(*) FROM courses),(SELECT COUNT(*) FROM modules),
		(SELECT COUNT(*) FROM lessons),(SELECT COUNT(*) FROM exercises)`).
		Scan(&courses, &modules, &lessons, &exercises)
	if err != nil || courses != 1 || modules != 2 || lessons != 7 || exercises != 30 {
		t.Fatalf("seed counts = %d/%d/%d/%d err=%v, want 1/2/7/30", courses, modules, lessons, exercises, err)
	}
	s := New(testCfg, testPool)
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	return s, ts
}

func do(t *testing.T, ts *httptest.Server, method, path, token string, body any, headers map[string]string) (int, map[string]any, string) {
	t.Helper()
	var rd io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		rd = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, ts.URL+path, rd)
	if err != nil {
		t.Fatal(err)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	out := map[string]any{}
	_ = json.Unmarshal(raw, &out)
	return resp.StatusCode, out, string(raw)
}

func register(t *testing.T, ts *httptest.Server, email string) (access, refresh, userID string) {
	t.Helper()
	code, body, raw := do(t, ts, "POST", "/v1/auth/register", "", map[string]any{
		"name": "Sari", "email": email, "password": "kata-sandi-kuat-1",
		"dateOfBirth": "2000-01-01"}, nil)
	if code != 201 {
		t.Fatalf("register %d: %s", code, raw)
	}
	return body["accessToken"].(string), body["refreshToken"].(string),
		body["user"].(map[string]any)["id"].(string)
}

func errCode(body map[string]any) string {
	if e, ok := body["error"].(map[string]any); ok {
		return e["code"].(string)
	}
	return ""
}

func TestE2EFlow(t *testing.T) {
	_, ts := reset(t)
	access, _, sariID := register(t, ts, "sari@example.com")

	// Onboarding bertahap: sedang -> selesai (+10 XP sekali).
	code, body, raw := do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{"goal": "daily"}, nil)
	if code != 200 || body["onboardingStatus"] != "in_progress" {
		t.Fatalf("onboarding partial %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"displayName": "Sari", "selfLevel": "A1", "dailyTargetMinutes": 10,
		"timezone": "Asia/Jakarta", "uiLanguage": "id", "completed": true}, nil)
	if code != 200 || body["onboardingStatus"] != "completed" || body["xpAwarded"].(float64) != 10 {
		t.Fatalf("onboarding complete %d %s", code, raw)
	}
	_, body, _ = do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{"completed": true}, nil)
	if body["xpAwarded"].(float64) != 0 {
		t.Fatalf("onboarding XP ganda: %v", body)
	}
	// Partial PATCH tidak mengosongkan field lain.
	_, body, _ = do(t, ts, "PATCH", "/v1/me", access, map[string]any{"goal": "work"}, nil)
	prof := body["profile"].(map[string]any)
	if prof["goal"] != "work" || prof["timezone"] != "Asia/Jakarta" || prof["displayName"] != "Sari" {
		t.Fatalf("partial patch merusak field lain: %v", prof)
	}
	code, _, _ = do(t, ts, "PATCH", "/v1/me", access, map[string]any{"timezone": "Bukan/Zona"}, nil)
	if code != 422 {
		t.Fatalf("timezone invalid harus 422, dapat %d", code)
	}

	// Katalog tanpa answer key di mana pun.
	for _, path := range []string{"/v1/courses", "/v1/courses/english-a1-foundations",
		"/v1/lessons", "/v1/lessons/l-a1-greetings"} {
		code, _, raw = do(t, ts, "GET", path, access, nil, nil)
		if code != 200 {
			t.Fatalf("GET %s = %d %s", path, code, raw)
		}
		if strings.Contains(raw, "correctIndex") || strings.Contains(raw, "correct_index") ||
			strings.Contains(raw, "explanation") {
			t.Fatalf("answer key bocor di %s: %s", path, raw)
		}
	}

	// Attempt: mulai dua kali = attempt aktif yang sama.
	_, a1, _ := do(t, ts, "POST", "/v1/lessons/l-a1-greetings/attempts", access, nil, nil)
	_, a2, _ := do(t, ts, "POST", "/v1/lessons/l-a1-greetings/attempts", access, nil, nil)
	if a1["attemptId"] != a2["attemptId"] {
		t.Fatalf("attempt aktif dobel: %v vs %v", a1["attemptId"], a2["attemptId"])
	}
	attemptID := a1["attemptId"].(string)
	answers := []map[string]any{
		{"exerciseId": "q-greet-1", "selectedIndex": 0},
		{"exerciseId": "q-greet-2", "selectedIndex": 1},
		{"exerciseId": "q-greet-3", "selectedIndex": 0},
		{"exerciseId": "q-greet-4", "selectedIndex": 0},
		{"exerciseId": "q-greet-5", "selectedIndex": 1},
	}
	code, body, raw = do(t, ts, "POST", "/v1/attempts/"+attemptID+"/submit", access,
		map[string]any{"answers": answers}, map[string]string{"Idempotency-Key": "submit-1"})
	if code != 200 || body["scorePercent"].(float64) != 100 || body["xpAwarded"].(float64) != 20 {
		t.Fatalf("submit 5/5 %d %s", code, raw)
	}
	// Replay idempoten: hasil sama, tanpa XP ganda.
	code, body, _ = do(t, ts, "POST", "/v1/attempts/"+attemptID+"/submit", access,
		map[string]any{"answers": answers}, map[string]string{"Idempotency-Key": "submit-1"})
	if code != 200 || body["idempotentReplay"] != true {
		t.Fatalf("replay idempoten gagal: %d %v", code, body)
	}
	// Klaim XP dari klien ditolak (unknown field).
	_, a3, _ := do(t, ts, "POST", "/v1/lessons/l-a1-greetings/attempts", access, nil, nil)
	code, _, _ = do(t, ts, "POST", "/v1/attempts/"+a3["attemptId"].(string)+"/submit", access,
		map[string]any{"answers": answers, "xp": 9999, "activeMinutes": 60}, nil)
	if code != 400 {
		t.Fatalf("klaim xp klien harus ditolak 400, dapat %d", code)
	}
	// Attempt kedua 3/5 = 60, tidak lulus, best score tetap 100.
	answers[0]["selectedIndex"] = 1
	answers[1]["selectedIndex"] = 0
	code, body, raw = do(t, ts, "POST", "/v1/attempts/"+a3["attemptId"].(string)+"/submit", access,
		map[string]any{"answers": answers}, map[string]string{"Idempotency-Key": "submit-2"})
	if code != 200 || body["scorePercent"].(float64) != 60 || body["passed"] != false {
		t.Fatalf("submit 3/5 %d %s", code, raw)
	}
	_, body, _ = do(t, ts, "GET", "/v1/me/progress", access, nil, nil)
	if body["xp"].(float64) != 30 || body["lessonsCompleted"].(float64) != 1 ||
		body["streakDays"].(float64) != 1 || body["activeToday"] != true {
		t.Fatalf("progress salah: %v", body)
	}
	lessons := body["lessons"].([]any)
	if lessons[0].(map[string]any)["bestScore"].(float64) != 100 {
		t.Fatalf("best score turun: %v", lessons)
	}

	// Akun baru trial Premium penuh; sesudah trial free-once 1200:
	// reserve 900 (cap sesi), kedua ditolak, heartbeat, settle 420 -> sisa 780.
	_, body, raw = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if body["status"] != "trial" || body["quota"].(map[string]any)["availableSeconds"].(float64) != 18000 {
		t.Fatalf("subscription trial salah: %s", raw)
	}
	expireTrial(t, sariID)
	_, body, raw = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	quota := body["quota"].(map[string]any)
	if body["planId"] != "free" || quota["availableSeconds"].(float64) != 1200 {
		t.Fatalf("subscription free-once salah: %s", raw)
	}
	code, body, raw = do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"requestedSeconds": 900}, map[string]string{"Idempotency-Key": "res-1"})
	if code != 201 || body["reservedSeconds"].(float64) != 900 || body["providerKey"] != "gemini_live" {
		t.Fatalf("reserve %d %s", code, raw)
	}
	resID := body["id"].(string)
	code, body, _ = do(t, ts, "POST", "/v1/voice/reservations", access, map[string]any{}, nil)
	if code != 409 || errCode(body) != "SESSION_ALREADY_ACTIVE" {
		t.Fatalf("reservasi kedua harus 409, dapat %d %v", code, body)
	}
	code, _, raw = do(t, ts, "POST", "/v1/voice/reservations/"+resID+"/heartbeat", access, nil, nil)
	if code != 200 {
		t.Fatalf("heartbeat %d %s", code, raw)
	}
	// Settle is bounded by server evidence (audit H-1): simulate 420s
	// of elapsed reservation time, then claim 420.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE quota_reservations SET created_at=now()-interval '420 seconds',
		 heartbeat_at=now() WHERE id=$1`, resID); err != nil {
		t.Fatal(err)
	}
	code, body, raw = do(t, ts, "POST", "/v1/voice/reservations/"+resID+"/settle", access,
		map[string]any{"usedSeconds": 420}, nil)
	if code != 200 || body["releasedSeconds"].(float64) != 480 ||
		body["quota"].(map[string]any)["availableSeconds"].(float64) != 780 {
		t.Fatalf("settle 420 %d %s", code, raw)
	}
	_, body, _ = do(t, ts, "GET", "/v1/me/quota/ledger?limit=10", access, nil, nil)
	kinds := []string{}
	for _, it := range body["items"].([]any) {
		kinds = append(kinds, it.(map[string]any)["kind"].(string))
	}
	joined := strings.Join(kinds, ",")
	for _, want := range []string{"grant", "reserve", "settle", "release"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("ledger kehilangan %s: %s", want, joined)
		}
	}
}

func TestAuthRotationReuseAndGuards(t *testing.T) {
	_, ts := reset(t)
	access, refresh1, _ := register(t, ts, "budi@example.com")

	code, _, _ := do(t, ts, "GET", "/v1/me", "", nil, nil)
	if code != 401 {
		t.Fatalf("tanpa token harus 401, dapat %d", code)
	}
	code, _, _ = do(t, ts, "GET", "/v1/admin/providers", access, nil, nil)
	if code != 403 {
		t.Fatalf("learner ke admin harus 403, dapat %d", code)
	}
	// Login gagal: kode sama untuk email tak dikenal & password salah.
	_, b1, _ := do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "tidakada@example.com", "password": "kata-sandi-kuat-1"}, nil)
	_, b2, _ := do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "budi@example.com", "password": "salah-total-123"}, nil)
	if errCode(b1) != "INVALID_CREDENTIALS" || errCode(b1) != errCode(b2) {
		t.Fatalf("login gagal membocorkan sebab: %v vs %v", b1, b2)
	}
	// Password tidak tersimpan plaintext.
	var hash string
	if err := testPool.QueryRow(context.Background(),
		`SELECT password_hash FROM users WHERE email='budi@example.com'`).Scan(&hash); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(hash, "$argon2id$") || strings.Contains(hash, "kata-sandi") {
		t.Fatalf("password hash salah: %s", hash)
	}
	// Rotasi: refresh lama mati, reuse mencabut seluruh keluarga.
	code, body, raw := do(t, ts, "POST", "/v1/auth/refresh", "", map[string]any{"refreshToken": refresh1}, nil)
	if code != 200 {
		t.Fatalf("refresh %d %s", code, raw)
	}
	refresh2 := body["refreshToken"].(string)
	code, body, _ = do(t, ts, "POST", "/v1/auth/refresh", "", map[string]any{"refreshToken": refresh1}, nil)
	if code != 401 || errCode(body) != "TOKEN_REUSE_DETECTED" {
		t.Fatalf("reuse harus terdeteksi: %d %v", code, body)
	}
	code, _, _ = do(t, ts, "POST", "/v1/auth/refresh", "", map[string]any{"refreshToken": refresh2}, nil)
	if code != 401 {
		t.Fatalf("refresh terbaru harus ikut tercabut, dapat %d", code)
	}
	// Logout mencabut sesi server-side.
	code, body, _ = do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "budi@example.com", "password": "kata-sandi-kuat-1"}, nil)
	if code != 200 {
		t.Fatalf("login ulang %d", code)
	}
	access2, refresh3 := body["accessToken"].(string), body["refreshToken"].(string)
	code, _, _ = do(t, ts, "POST", "/v1/auth/logout", access2, nil, nil)
	if code != 204 {
		t.Fatalf("logout %d", code)
	}
	code, _, _ = do(t, ts, "POST", "/v1/auth/refresh", "", map[string]any{"refreshToken": refresh3}, nil)
	if code != 401 {
		t.Fatalf("refresh sesudah logout harus 401, dapat %d", code)
	}
	code, _, _ = do(t, ts, "GET", "/v1/me", access2, nil, nil)
	if code != 401 {
		t.Fatalf("access token sesi tercabut harus 401, dapat %d", code)
	}
}

func TestQuotaConcurrency(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "konkuren@example.com")
	const n = 20
	codes := make([]int, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			req, _ := http.NewRequest("POST", ts.URL+"/v1/voice/reservations",
				strings.NewReader(`{"requestedSeconds":600}`))
			req.Header.Set("Authorization", "Bearer "+access)
			req.Header.Set("Idempotency-Key", fmt.Sprintf("conc-%d", i))
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				codes[i] = -1
				return
			}
			resp.Body.Close()
			codes[i] = resp.StatusCode
		}(i)
	}
	wg.Wait()
	created, conflict := 0, 0
	for _, c := range codes {
		switch c {
		case 201:
			created++
		case 409:
			conflict++
		}
	}
	if created != 1 || conflict != n-1 {
		t.Fatalf("konkurensi reservasi: created=%d conflict=%d codes=%v", created, conflict, codes)
	}
	var reservedSum, grantSum int
	err := testPool.QueryRow(context.Background(), `SELECT
		COALESCE(SUM(seconds) FILTER (WHERE kind='reserve'),0),
		COALESCE(SUM(seconds) FILTER (WHERE kind='grant'),0)
		FROM quota_ledger WHERE user_id=$1`, userID).Scan(&reservedSum, &grantSum)
	if err != nil || reservedSum > grantSum {
		t.Fatalf("ledger melebihi grant: reserve=%d grant=%d err=%v", reservedSum, grantSum, err)
	}
}

func TestAdminProviderBudgetKeyAndGrant(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "learner@example.com")
	if _, err := store.EnsureAdmin(context.Background(), testPool, testCfg,
		"admin@example.com", "admin-kuat-12345", "Admin"); err != nil {
		t.Fatal(err)
	}
	_, body, _ := do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "admin@example.com", "password": "admin-kuat-12345"}, nil)
	admin := body["accessToken"].(string)

	// API key: write-only, ter-mask, ciphertext di DB, tidak di audit.
	secret := "sk-test-provider-key-abcdef1234"
	code, body, raw := do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/gemini_live/api-key",
		admin, map[string]any{"apiKey": secret}, nil)
	if code != 200 || strings.Contains(raw, secret) || body["apiKeyMasked"] != "••••1234" {
		t.Fatalf("put api key %d %s", code, raw)
	}
	_, _, raw = do(t, ts, "GET", "/v1/admin/providers", admin, nil, nil)
	if strings.Contains(raw, secret) || !strings.Contains(raw, "••••1234") {
		t.Fatalf("key bocor / mask hilang: %s", raw)
	}
	var ct []byte
	if err := testPool.QueryRow(context.Background(), `SELECT api_key_ciphertext FROM provider_configs
		WHERE capability='realtime_conversation' AND provider_key='gemini_live'`).Scan(&ct); err != nil {
		t.Fatal(err)
	}
	if string(ct) == secret || strings.Contains(string(ct), secret) {
		t.Fatal("api key tersimpan plaintext")
	}
	if dec, err := testCfg.DecryptSecret(ct); err != nil || dec != secret {
		t.Fatalf("dekripsi key gagal: %v", err)
	}

	// OpenAI seeds disabled; admin enables it and sets its key for
	// this fallback exercise (routing refuses keyless providers).
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/openai_realtime_mini/api-key",
		admin, map[string]any{"apiKey": "fake-openai-key-1234"}, nil)
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/openai_realtime_mini",
		admin, map[string]any{"enabled": true}, nil)
	// Pagar biaya: gemini budget 1 micro -> fallback openai.
	code, _, raw = do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/gemini_live",
		admin, map[string]any{"dailyBudgetMicroUsd": 1}, nil)
	if code != 200 {
		t.Fatalf("put provider %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"requestedSeconds": 120}, nil)
	if code != 201 || body["providerKey"] != "openai_realtime_mini" {
		t.Fatalf("fallback budget gagal %d %s", code, raw)
	}
	resID := body["id"].(string)
	do(t, ts, "POST", "/v1/voice/reservations/"+resID+"/settle", access, map[string]any{"usedSeconds": 60}, nil)

	// Semua provider di atas pagar -> 503, tanpa entri reserve baru.
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/openai_realtime_mini",
		admin, map[string]any{"dailyBudgetMicroUsd": 1}, nil)
	var before int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM quota_ledger WHERE kind='reserve'`).Scan(&before)
	code, body, _ = do(t, ts, "POST", "/v1/voice/reservations", access, map[string]any{}, nil)
	if code != 503 || errCode(body) != "PROVIDER_BUDGET_EXHAUSTED" {
		t.Fatalf("budget habis harus 503: %d %v", code, body)
	}
	var after int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM quota_ledger WHERE kind='reserve'`).Scan(&after)
	if after != before {
		t.Fatal("reservasi ditolak tapi ledger reserve tertulis")
	}

	// Paksa pindah provider tanpa deploy/restart: priority dibalik.
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/gemini_live",
		admin, map[string]any{"dailyBudgetMicroUsd": 50000000, "priority": 2}, nil)
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/openai_realtime_mini",
		admin, map[string]any{"dailyBudgetMicroUsd": 50000000, "priority": 1}, nil)
	code, body, raw = do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"requestedSeconds": 60}, nil)
	if code != 201 || body["providerKey"] != "openai_realtime_mini" {
		t.Fatalf("paksa pindah gagal %d %s", code, raw)
	}
	resID = body["id"].(string)

	// Kill switch: nonaktifkan keduanya -> reservasi aktif cutoff, baru ditolak.
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/openai_realtime_mini",
		admin, map[string]any{"enabled": false}, nil)
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/gemini_live",
		admin, map[string]any{"enabled": false}, nil)
	var status string
	_ = testPool.QueryRow(context.Background(),
		`SELECT status FROM quota_reservations WHERE id=$1`, resID).Scan(&status)
	if status != "cutoff" {
		t.Fatalf("kill switch tidak cutoff reservasi aktif: %s", status)
	}
	code, body, _ = do(t, ts, "POST", "/v1/voice/reservations", access, map[string]any{}, nil)
	if code != 503 || errCode(body) != "SERVICE_UNAVAILABLE" {
		t.Fatalf("kill switch harus menolak reservasi: %d %v", code, body)
	}
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/gemini_live",
		admin, map[string]any{"enabled": true, "priority": 1}, nil)

	// Grant premium: alasan wajib; learner tidak bisa grant diri sendiri.
	code, _, _ = do(t, ts, "POST", "/v1/admin/users/"+userID+"/grant-plan", access,
		map[string]any{"planId": "premium", "until": "2027-01-31T00:00:00Z", "reason": "x"}, nil)
	if code != 403 {
		t.Fatalf("learner grant diri harus 403, dapat %d", code)
	}
	code, _, _ = do(t, ts, "POST", "/v1/admin/users/"+userID+"/grant-plan", admin,
		map[string]any{"planId": "premium", "until": "2027-01-31T00:00:00Z"}, nil)
	if code != 422 {
		t.Fatalf("grant tanpa alasan harus 422, dapat %d", code)
	}
	code, _, raw = do(t, ts, "POST", "/v1/admin/users/"+userID+"/grant-plan", admin,
		map[string]any{"planId": "premium", "until": "2027-01-31T00:00:00Z", "reason": "beta tertutup"}, nil)
	if code != 201 {
		t.Fatalf("grant premium %d %s", code, raw)
	}
	_, body, _ = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if body["planId"] != "premium" ||
		body["quota"].(map[string]any)["availableSeconds"].(float64) != 18000 {
		t.Fatalf("premium tidak aktif: %v", body)
	}
	code, _, _ = do(t, ts, "POST", "/v1/admin/users/"+userID+"/revoke-plan", admin,
		map[string]any{"reason": "beta selesai"}, nil)
	if code != 200 {
		t.Fatalf("revoke %d", code)
	}
	_, body, _ = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if body["planId"] != "free" {
		t.Fatalf("sesudah revoke harus free: %v", body)
	}

	// Audit log: ada aksi admin, tanpa rahasia.
	_, _, raw = do(t, ts, "GET", "/v1/admin/audit-log?limit=50", admin, nil, nil)
	for _, want := range []string{"provider.update", "provider.api_key.rotate", "entitlement.grant"} {
		if !strings.Contains(raw, want) {
			t.Fatalf("audit kehilangan %s: %s", want, raw)
		}
	}
	if strings.Contains(raw, secret) {
		t.Fatal("rahasia bocor ke audit log")
	}
}

func TestWebhookSettleAndHeartbeatExpiry(t *testing.T) {
	s, ts := reset(t)
	access, _, webhookUserID := register(t, ts, "webhook@example.com")
	expireTrial(t, webhookUserID)
	_, body, _ := do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"requestedSeconds": 600}, nil)
	resID := body["id"].(string)
	payload := fmt.Sprintf(`{"eventId":"evt-1","reservationId":%q,"usedSeconds":100}`, resID)
	// Tanda tangan salah: 401, ledger tidak berubah.
	req, _ := http.NewRequest("POST", ts.URL+"/v1/webhooks/voice/gemini_live", strings.NewReader(payload))
	req.Header.Set("X-Signature", "deadbeef")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != 401 {
		t.Fatalf("webhook sig salah harus 401, dapat %d", resp.StatusCode)
	}
	mac := hmac.New(sha256.New, []byte("test-webhook-secret"))
	mac.Write([]byte(payload))
	sig := hex.EncodeToString(mac.Sum(nil))
	for i, wantDup := range []bool{false, true} {
		req, _ = http.NewRequest("POST", ts.URL+"/v1/webhooks/voice/gemini_live", strings.NewReader(payload))
		req.Header.Set("X-Signature", sig)
		resp, err = http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		var out map[string]any
		_ = json.Unmarshal(raw, &out)
		if resp.StatusCode != 200 || out["duplicate"] != wantDup {
			t.Fatalf("webhook ke-%d: %d %s", i, resp.StatusCode, raw)
		}
	}
	_, body, _ = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if body["quota"].(map[string]any)["availableSeconds"].(float64) != 1100 {
		t.Fatalf("settle webhook dobel/salah: %v", body["quota"])
	}

	// Heartbeat lewat TTL -> cutoff, sisa kembali.
	_, body, _ = do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"requestedSeconds": 300}, nil)
	resID = body["id"].(string)
	realNow := s.now
	base := time.Now()
	s.now = func() time.Time { return base.Add(10 * time.Minute) }
	defer func() { s.now = realNow }()
	code, body, _ := do(t, ts, "POST", "/v1/voice/reservations/"+resID+"/heartbeat", access, nil, nil)
	if code != 410 || errCode(body) != "SESSION_EXPIRED" {
		t.Fatalf("heartbeat kedaluwarsa harus 410: %d %v", code, body)
	}
	s.now = realNow
	_, body, _ = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if body["quota"].(map[string]any)["availableSeconds"].(float64) != 1100 {
		t.Fatalf("sisa reservasi kedaluwarsa tidak kembali: %v", body["quota"])
	}
}

func TestStreakTimezones(t *testing.T) {
	jakarta, _ := time.LoadLocation("Asia/Jakarta")
	newYork, _ := time.LoadLocation("America/New_York")
	// 2026-12-23T20:00Z = 24 Des 03:00 Jakarta, 23 Des 15:00 New York.
	now := time.Date(2026, 12, 23, 20, 0, 0, 0, time.UTC)
	activity := map[string]bool{"2026-12-24": true, "2026-12-23": true, "2026-12-22": true}
	if got := streakDays(activity, now, jakarta); got != 3 {
		t.Fatalf("streak Jakarta = %d, want 3", got)
	}
	if got := streakDays(activity, now, newYork); got != 2 {
		t.Fatalf("streak New York = %d, want 2", got)
	}
	gap := map[string]bool{"2026-12-24": true, "2026-12-22": true}
	if got := streakDays(gap, now, jakarta); got != 1 {
		t.Fatalf("hari kosong harus memutus streak: %d", got)
	}
}

func TestOpenAPIContractCoversRoutes(t *testing.T) {
	raw, err := os.ReadFile("../../openapi/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	serverSrc, err := os.ReadFile("server.go")
	if err != nil {
		t.Fatal(err)
	}
	// Every registered route must be documented, and no path may be
	// defined twice (audit M-20).
	routeRe := regexp.MustCompile(`"(?:GET|POST|PUT|PATCH|DELETE) ([^"]+)"`)
	routes := map[string]bool{}
	for _, m := range routeRe.FindAllStringSubmatch(string(serverSrc), -1) {
		routes[m[1]] = true
	}
	pathRe := regexp.MustCompile("(?m)^  (/[^:\\s]+):$")
	seen := map[string]int{}
	for _, m := range pathRe.FindAllStringSubmatch(string(raw), -1) {
		seen[m[1]]++
	}
	for route := range routes {
		if seen[route] == 0 {
			t.Fatalf("openapi.yaml kehilangan route %s", route)
		}
	}
	for path, n := range seen {
		if n > 1 {
			t.Fatalf("openapi.yaml path duplikat %s (%dx)", path, n)
		}
		if !routes[path] {
			t.Fatalf("openapi.yaml mendokumentasikan %s yang tidak ada route-nya", path)
		}
	}
	if strings.Contains(string(raw), "correctIndex") {
		t.Fatal("openapi tidak boleh menjanjikan correctIndex di payload soal")
	}
}

// Regression (QA 07): the mobile client logs in with the contract 04 §3
// body {email,password,deviceName,platform}; DisallowUnknownFields must
// not reject it, or returning users can never sign in from the app.
func TestLoginAcceptsMobileContractBody(t *testing.T) {
	_, ts := reset(t)
	register(t, ts, "mobile@example.com")
	code, body, raw := do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "mobile@example.com", "password": "kata-sandi-kuat-1",
		"deviceName": "LERIVO mobile", "platform": "mobile"}, nil)
	if code != 200 || body["accessToken"] == nil {
		t.Fatalf("login bentuk mobile %d: %s", code, raw)
	}
	if _, ok := body["onboardingCompleted"]; !ok {
		t.Fatalf("respons sesi tanpa onboardingCompleted: %s", raw)
	}
	var device string
	if err := testPool.QueryRow(context.Background(),
		`SELECT device_name FROM auth_sessions ORDER BY created_at DESC LIMIT 1`).Scan(&device); err != nil {
		t.Fatal(err)
	}
	if device != "LERIVO mobile (mobile)" {
		t.Fatalf("device label = %q", device)
	}
}
