package httpapi

// Regression tests for audit 26 (functional) + 27 (code) server-side
// findings. Each test names the finding it pins down.

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/fakegemini"
)

// C-1: learner audio is paced at the real PCM rate; a flood is
// dropped, realtime audio passes.
func TestAudioBucketPacesLearnerAudio(t *testing.T) {
	now := time.Now()
	b := newAudioBucket(learnerAudioBytesPerSec, 3, now)
	// Burst allowance: 3 seconds.
	if !b.allow(96000, now) {
		t.Fatal("burst 3 detik harus lolos")
	}
	if b.allow(32000, now) {
		t.Fatal("frame di atas budget byte harus didrop (C-1)")
	}
	// After 1s of wall time exactly 1s of audio fits again.
	if !b.allow(32000, now.Add(time.Second)) {
		t.Fatal("audio realtime sesudah 1 detik harus lolos")
	}
	if b.allow(1, now.Add(time.Second)) {
		t.Fatal("kelebihan byte tetap harus didrop")
	}
	if b.forwarded != 128000 || b.dropped != 32001 {
		t.Fatalf("forwarded=%d dropped=%d", b.forwarded, b.dropped)
	}
}

// setupTextTutor wires a fake Gemini text provider + consent +
// conversation and returns everything a message test needs.
func setupTextTutor(t *testing.T, handler http.HandlerFunc) (*Server, *httptest.Server, string, string) {
	t.Helper()
	s, ts := reset(t)
	access, _, userID := register(t, ts, "audit-text@example.com")
	fake := httptest.NewServer(handler)
	t.Cleanup(fake.Close)
	s.textBaseURL = fake.URL
	s.cfg.GeminiAPIKey = "test-gemini-key-1234"
	t.Cleanup(func() { s.cfg.GeminiAPIKey = "" })
	code, conv, raw := do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"modeId": "roleplay", "scenarioId": "s-role-cafe"}}, nil)
	if code != 201 {
		t.Fatalf("create conversation %d %s", code, raw)
	}
	do(t, ts, "POST", "/v1/me/consents", access, map[string]any{
		"kind": "ai_processing", "granted": true, "policyVersion": aiPolicyVersion}, nil)
	return s, ts, access, conv["id"].(string) + "|" + userID
}

func validTutorReply(w http.ResponseWriter) {
	raw, _ := json.Marshal(map[string]any{
		"candidates": []map[string]any{{"content": map[string]any{
			"parts": []map[string]any{{"text": `{"reply":"Great!","correction":"","explanation":""}`}}}}},
		"usageMetadata": map[string]any{"promptTokenCount": 10, "candidatesTokenCount": 5},
	})
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(raw)
}

// C-2: 5xx is never retried (may already be billed), 429 is; output
// tokens are capped on the wire.
func TestTextTutorRetryPolicyAndOutputCap(t *testing.T) {
	var calls atomic.Int32
	var sawCap atomic.Bool
	_, ts, access, convUser := setupTextTutor(t, func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if gc, ok := body["generationConfig"].(map[string]any); ok {
			if gc["maxOutputTokens"] == float64(maxTextOutputTokens) {
				sawCap.Store(true)
			}
		}
		switch calls.Add(1) {
		case 1:
			w.WriteHeader(http.StatusInternalServerError) // billed-unknown: no retry
		case 2, 3:
			w.WriteHeader(http.StatusTooManyRequests) // not billed: retry
		default:
			validTutorReply(w)
		}
	})
	convID := strings.Split(convUser, "|")[0]
	code, body, _ := do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
		map[string]any{"text": "Hello"}, map[string]string{"Idempotency-Key": "retry-1"})
	if code != 502 || calls.Load() != 1 {
		t.Fatalf("5xx harus gagal tanpa retry: code=%d calls=%d body=%v", code, calls.Load(), body)
	}
	code, body, raw := do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
		map[string]any{"text": "Hello again"}, map[string]string{"Idempotency-Key": "retry-2"})
	if code != 200 || calls.Load() != 4 {
		t.Fatalf("429 harus di-retry sampai sukses: code=%d calls=%d %s", code, calls.Load(), raw)
	}
	if !sawCap.Load() {
		t.Fatal("maxOutputTokens tidak terkirim ke provider (C-2)")
	}
	// The failed 5xx call still settles as one billed call.
	var spent int64
	_ = testPool.QueryRow(context.Background(),
		`SELECT spent_micro_usd FROM provider_daily_spend
		 WHERE capability='text_generation' AND provider_key='gemini_text'`).Scan(&spent)
	if spent != 2*2000 {
		t.Fatalf("spent=%d, want 4000 (1 gagal 5xx + 1 sukses, 429 gratis)", spent)
	}
}

// C-2: the JSON repair call is a second billed call and settles
// against the 2x reservation.
func TestTextTutorRepairCountsTowardBudget(t *testing.T) {
	var calls atomic.Int32
	_, ts, access, convUser := setupTextTutor(t, func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 1 {
			raw, _ := json.Marshal(map[string]any{
				"candidates": []map[string]any{{"content": map[string]any{
					"parts": []map[string]any{{"text": "not json at all"}}}}},
				"usageMetadata": map[string]any{"promptTokenCount": 10, "candidatesTokenCount": 5},
			})
			_, _ = w.Write(raw)
			return
		}
		validTutorReply(w)
	})
	convID := strings.Split(convUser, "|")[0]
	code, _, raw := do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
		map[string]any{"text": "Hello"}, map[string]string{"Idempotency-Key": "repair-1"})
	if code != 200 || calls.Load() != 2 {
		t.Fatalf("repair: code=%d calls=%d %s", code, calls.Load(), raw)
	}
	var spent, reserved, estCost int64
	_ = testPool.QueryRow(context.Background(),
		`SELECT spent_micro_usd,reserved_micro_usd FROM provider_daily_spend
		 WHERE capability='text_generation' AND provider_key='gemini_text'`).Scan(&spent, &reserved)
	_ = testPool.QueryRow(context.Background(),
		`SELECT est_cost_micro_usd FROM ai_usage_events WHERE kind='text_message'`).Scan(&estCost)
	if spent != 4000 || reserved != 0 || estCost != 4000 {
		t.Fatalf("repair harus terhitung: spent=%d reserved=%d est=%d", spent, reserved, estCost)
	}
}

// C-2/H-1: an enabled provider with zero cost/budget is rejected by
// admin validation and never treated as free/unlimited at runtime.
func TestProviderZeroCostFence(t *testing.T) {
	_, ts, access, convUser := setupTextTutor(t, func(w http.ResponseWriter, r *http.Request) {
		validTutorReply(w)
	})
	admin := makeAdmin(t, ts)
	code, body, _ := do(t, ts, "PUT", "/v1/admin/providers/text_generation/gemini_text", admin,
		map[string]any{"costPerMinuteMicroUsd": 0}, nil)
	if code != 422 {
		t.Fatalf("admin set cost 0 pada provider enabled = %d %v, want 422", code, body)
	}
	// Force the misconfiguration in DB (disabled + zero cost): the
	// runtime must refuse honestly, not serve for free.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE provider_configs SET enabled=false,cost_per_minute_micro_usd=0
		 WHERE capability='text_generation'`); err != nil {
		t.Fatal(err)
	}
	convID := strings.Split(convUser, "|")[0]
	code, body, _ = do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
		map[string]any{"text": "Hello"}, nil)
	if code != 503 || errCode(body) != "SERVICE_UNAVAILABLE" {
		t.Fatalf("provider cost 0 harus 503: %d %v", code, body)
	}
}

// H-2: parallel text requests cannot slip past the daily quota; the
// pending usage row is the claim.
func TestParallelTextQuotaCannotBypass(t *testing.T) {
	var calls atomic.Int32
	_, ts, access, convUser := setupTextTutor(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		time.Sleep(250 * time.Millisecond) // hold the claim open
		validTutorReply(w)
	})
	parts := strings.Split(convUser, "|")
	convID, userID := parts[0], parts[1]
	expireTrial(t, userID) // skenario free sesudah trial
	// Free plan: 30/day. Seed 29 completed so exactly one slot remains.
	for i := 0; i < 29; i++ {
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO ai_usage_events(id,user_id,capability,provider_key,kind,status)
			 VALUES(gen_random_uuid(),$1,'text_generation','gemini_text','text_message','completed')`,
			userID); err != nil {
			t.Fatal(err)
		}
	}
	var wg sync.WaitGroup
	codes := make([]int, 5)
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			code, _, _ := do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
				map[string]any{"text": "Hello"},
				map[string]string{"Idempotency-Key": fmt.Sprintf("par-%d", i)})
			codes[i] = code
		}(i)
	}
	wg.Wait()
	ok200, quota403 := 0, 0
	for _, c := range codes {
		switch c {
		case 200:
			ok200++
		case 403:
			quota403++
		}
	}
	if ok200 != 1 || quota403 != 4 || calls.Load() != 1 {
		t.Fatalf("paralel quota: 200=%d 403=%d providerCalls=%d codes=%v", ok200, quota403, calls.Load(), codes)
	}
}

// H-3: stale pending text reservations are reaped — budget released
// on the original spend date, claim marked failed.
func TestReapStaleTextReservation(t *testing.T) {
	s, _, _, convUser := setupTextTutor(t, func(w http.ResponseWriter, r *http.Request) {
		validTutorReply(w)
	})
	userID := strings.Split(convUser, "|")[1]
	yesterday := time.Now().UTC().AddDate(0, 0, -1).Truncate(24 * time.Hour)
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO provider_daily_spend(spend_date,capability,provider_key,spent_micro_usd,reserved_micro_usd)
		 VALUES($1,'text_generation','gemini_text',0,4000)`, yesterday); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO ai_usage_events(id,user_id,capability,provider_key,kind,status,
		   reserved_micro_usd,spend_date,created_at)
		 VALUES(gen_random_uuid(),$1,'text_generation','gemini_text','text_message','pending',
		   4000,$2,now()-interval '30 minutes')`, userID, yesterday); err != nil {
		t.Fatal(err)
	}
	s.reapTextReservations(context.Background())
	var status string
	var reserved int64
	_ = testPool.QueryRow(context.Background(),
		`SELECT status FROM ai_usage_events WHERE kind='text_message'`).Scan(&status)
	_ = testPool.QueryRow(context.Background(),
		`SELECT reserved_micro_usd FROM provider_daily_spend WHERE spend_date=$1`, yesterday).Scan(&reserved)
	if status != "failed" || reserved != 0 {
		t.Fatalf("reaper: status=%s reserved=%d, want failed/0", status, reserved)
	}
}

// H-4: a Pro scenario sent without modeId is still Pro-gated, for
// both text conversations and voice sessions.
func TestProScenarioOnlyBypassClosed(t *testing.T) {
	_, ts := reset(t)
	access, _, proUserID := register(t, ts, "pro-bypass@example.com")
	expireTrial(t, proUserID) // free sesudah trial: Pro tetap tergate
	code, body, _ := do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"scenarioId": "s-interview-1"}}, nil)
	if code != 403 || errCode(body) != "PRO_REQUIRED" {
		t.Fatalf("text scenario-only Pro = %d %v, want 403 PRO_REQUIRED", code, body)
	}
	grantConsent(t, ts, access)
	code, body, _ = do(t, ts, "POST", "/v1/voice/sessions", access, map[string]any{
		"scenarioId": "s-interview-1"},
		map[string]string{"Idempotency-Key": "pro-voice-1"})
	if code != 403 || errCode(body) != "PRO_REQUIRED" {
		t.Fatalf("voice scenario-only Pro = %d %v, want 403 PRO_REQUIRED", code, body)
	}
	// Mismatched free mode + Pro scenario is gated too.
	code, body, _ = do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"modeId": "roleplay", "scenarioId": "s-interview-1"}}, nil)
	if code != 403 || errCode(body) != "PRO_REQUIRED" {
		t.Fatalf("text mode bebas + scenario Pro = %d %v, want 403", code, body)
	}
}

// C-3: wrong-password account deletion must not touch the live voice
// session; correct password settles it from measured duration.
func TestDeleteAccountVerifiesBeforeClosingSession(t *testing.T) {
	_, ts, _ := setupVoice(t, fakegemini.ModeNormal)
	access, _, userID := register(t, ts, "delete-me@example.com")
	grantConsent(t, ts, access)
	code, sess, raw := createSession(t, ts, access, "del-1", nil)
	if code != 201 {
		t.Fatalf("create session %d %s", code, raw)
	}
	sessionID := sess["sessionId"].(string)
	// Simulate a live session running for 120s of a 300s reservation.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE voice_sessions SET status='active',started_at=now()-interval '120 seconds'
		 WHERE id=$1`, sessionID); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE quota_reservations SET reserved_seconds=300
		 WHERE id=(SELECT reservation_id FROM voice_sessions WHERE id=$1)`, sessionID); err != nil {
		t.Fatal(err)
	}
	code, _, _ = do(t, ts, "DELETE", "/v1/me", access, map[string]any{
		"password": "sandi-salah-total", "confirm": true}, nil)
	if code != 401 {
		t.Fatalf("hapus akun sandi salah = %d, want 401", code)
	}
	var status string
	_ = testPool.QueryRow(context.Background(),
		`SELECT status FROM voice_sessions WHERE id=$1`, sessionID).Scan(&status)
	if status != "active" {
		t.Fatalf("sesi voice disentuh sebelum verifikasi password: status=%s (C-3)", status)
	}
	code, _, raw = do(t, ts, "DELETE", "/v1/me", access, map[string]any{
		"password": "kata-sandi-kuat-1", "confirm": true}, nil)
	if code != 204 {
		t.Fatalf("hapus akun sandi benar = %d %s, want 204", code, raw)
	}
	var users int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM users WHERE id=$1`, userID).Scan(&users)
	if users != 0 {
		t.Fatal("akun harus terhapus permanen")
	}
}

// H-1: generic reservations — zero budget is not unlimited, settle is
// bounded by server evidence both ways, heartbeat cannot extend
// forever.
func TestGenericReservationFences(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "generic@example.com")
	// All realtime providers budget-0/disabled: honest 503.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE provider_configs SET daily_budget_micro_usd=0,enabled=false
		 WHERE capability='realtime_conversation'`); err != nil {
		t.Fatal(err)
	}
	code, body, _ := do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"requestedSeconds": 60}, map[string]string{"Idempotency-Key": "gen-0"})
	if code != 503 {
		t.Fatalf("reservasi budget 0 = %d %v, want 503 (bukan unlimited)", code, body)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE provider_configs SET daily_budget_micro_usd=50000000,enabled=true
		 WHERE capability='realtime_conversation' AND provider_key='gemini_live'`); err != nil {
		t.Fatal(err)
	}
	code, res, raw := do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"requestedSeconds": 600}, map[string]string{"Idempotency-Key": "gen-1"})
	if code != 201 && code != 200 {
		t.Fatalf("reserve %d %s", code, raw)
	}
	resID := res["id"].(string)
	// Claim 0 after 300s elapsed + heartbeat: not free.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE quota_reservations SET created_at=now()-interval '300 seconds',
		 heartbeat_at=now() WHERE id=$1`, resID); err != nil {
		t.Fatal(err)
	}
	code, settled, raw := do(t, ts, "POST", "/v1/voice/reservations/"+resID+"/settle", access,
		map[string]any{"usedSeconds": 0}, nil)
	if code != 200 || settled["settledSeconds"].(float64) < 295 {
		t.Fatalf("settle klaim 0 sesudah heartbeat harus terukur server: %d %s", code, raw)
	}
	// Heartbeat hard deadline: created long ago, expiry stays capped.
	access2, _, _ := register(t, ts, "generic2@example.com")
	code, res2, raw := do(t, ts, "POST", "/v1/voice/reservations", access2,
		map[string]any{"requestedSeconds": 60}, map[string]string{"Idempotency-Key": "gen-2"})
	if code != 201 && code != 200 {
		t.Fatalf("reserve2 %d %s", code, raw)
	}
	res2ID := res2["id"].(string)
	if _, err := testPool.Exec(context.Background(),
		`UPDATE quota_reservations SET created_at=now()-interval '10000 seconds' WHERE id=$1`,
		res2ID); err != nil {
		t.Fatal(err)
	}
	code, hb, raw := do(t, ts, "POST", "/v1/voice/reservations/"+res2ID+"/heartbeat", access2, nil, nil)
	if code == 200 {
		expires, err := time.Parse(time.RFC3339, hb["expiresAt"].(string))
		if err != nil {
			t.Fatal(err)
		}
		if expires.After(time.Now().Add(-9000 * time.Second)) {
			t.Fatalf("heartbeat memperpanjang melewati hard deadline: expiresAt=%s", hb["expiresAt"])
		}
	} else if code != 410 {
		// 410 SESSION_EXPIRED is also correct: the stale reservation
		// is closed instead of extended.
		t.Fatalf("heartbeat reservasi basi = %d %s, want 200 capped atau 410", code, raw)
	}
}

// H-5 + QA32 T1: listening transcript never ships before submit;
// deadline is enforced on save + submit; abandon/expire before
// submit never starts the cooldown (only a submitted result does);
// closed attempts cannot be replayed by idempotency key.
func TestAssessmentTranscriptDeadlineCooldown(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "assess-audit@example.com")
	code, start, raw := do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "placement"},
		map[string]string{"Idempotency-Key": "audit-place-1"})
	if code != 201 {
		t.Fatalf("start placement %d %s", code, raw)
	}
	// PF07-T3 supersedes H-5: no assessment audio exists yet, so the
	// listening transcript ships with the attempt and the UI labels it
	// as a transcript to read (as demo mode and the instructions copy
	// already did). Withholding it made the question a pure guess.
	if !strings.Contains(raw, "Announcement:") || !strings.Contains(raw, `"audioAvailable":false`) {
		t.Fatalf("listening harus membawa transkrip jujur tanpa audio: %s", raw)
	}
	attemptID := start["attemptId"].(string)
	// Push the deadline into the past: save and submit both refuse.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE assessment_attempts SET deadline_at=now()-interval '1 hour' WHERE id=$1`,
		attemptID); err != nil {
		t.Fatal(err)
	}
	code, body, _ := do(t, ts, "PUT",
		"/v1/assessments/attempts/"+attemptID+"/answers/aq1", access,
		map[string]any{"value": "0"}, nil)
	if code != 410 || errCode(body) != "DEADLINE_PASSED" {
		t.Fatalf("save sesudah deadline = %d %v, want 410", code, body)
	}
	code, body, _ = do(t, ts, "POST",
		"/v1/assessments/attempts/"+attemptID+"/submit", access, map[string]any{}, nil)
	if code != 410 || errCode(body) != "DEADLINE_PASSED" {
		t.Fatalf("submit sesudah deadline = %d %v, want 410", code, body)
	}
	var status string
	_ = testPool.QueryRow(context.Background(),
		`SELECT status FROM assessment_attempts WHERE id=$1`, attemptID).Scan(&status)
	if status != "abandoned" {
		t.Fatalf("attempt lewat deadline harus tertutup abandoned, dapat %s", status)
	}
	// QA32 T1: no submitted result = no cooldown, start again now.
	// Replaying the closed attempt's idempotency key still does not
	// hand its questions back.
	code, _, raw = do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "placement"}, nil)
	if code != 201 {
		t.Fatalf("start sesudah deadline-close = %d %s, want 201 tanpa cooldown", code, raw)
	}
	code, _, _ = do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "placement"},
		map[string]string{"Idempotency-Key": "audit-place-1"})
	if code != 409 {
		t.Fatalf("replay idem attempt tertutup = %d, want 409", code)
	}

	// QA32 T1: abandon after seeing questions/answering -> still
	// free retry; only submit starts the 14-day cooldown.
	access2, _, _ := register(t, ts, "assess-abandon@example.com")
	_, start2, _ := do(t, ts, "POST", "/v1/assessments/attempts", access2,
		map[string]any{"typeId": "placement"}, nil)
	attempt2 := start2["attemptId"].(string)
	if _, err := testPool.Exec(context.Background(),
		`UPDATE assessment_attempts SET started_at=now()-interval '120 seconds' WHERE id=$1`,
		attempt2); err != nil {
		t.Fatal(err)
	}
	code, abandonBody, _ := do(t, ts, "POST", "/v1/assessments/attempts/"+attempt2+"/abandon", access2, map[string]any{}, nil)
	if code != 200 || abandonBody["cooldownApplied"] != false {
		t.Fatalf("abandon harus 200 cooldownApplied=false: %d %v", code, abandonBody)
	}
	code, _, raw = do(t, ts, "POST", "/v1/assessments/attempts", access2,
		map[string]any{"typeId": "placement"}, nil)
	if code != 201 {
		t.Fatalf("abandon sesudah lihat soal harus bebas retry: %d %s", code, raw)
	}
	access3, _, _ := register(t, ts, "assess-quick@example.com")
	_, start3, _ := do(t, ts, "POST", "/v1/assessments/attempts", access3,
		map[string]any{"typeId": "placement"}, nil)
	do(t, ts, "POST", "/v1/assessments/attempts/"+start3["attemptId"].(string)+"/abandon",
		access3, map[string]any{}, nil)
	code, _, raw = do(t, ts, "POST", "/v1/assessments/attempts", access3,
		map[string]any{"typeId": "placement"}, nil)
	if code != 201 {
		t.Fatalf("abandon seketika tanpa jawaban harus bebas retry: %d %s", code, raw)
	}
}

// H-6: X-Forwarded-For only counts from a trusted proxy; password
// endpoints are rate-limited per user.
func TestRateLimitProxyAndPassword(t *testing.T) {
	s, ts := reset(t)
	req := httptest.NewRequest("GET", "/v1/me", nil)
	req.RemoteAddr = "203.0.113.9:5555"
	req.Header.Set("X-Forwarded-For", "198.51.100.7")
	if got := s.clientIP(req); got != "203.0.113.9" {
		t.Fatalf("XFF tanpa trusted proxy harus diabaikan, dapat %s", got)
	}
	_, ipnet, _ := net.ParseCIDR("203.0.113.9/32")
	s.cfg.TrustedProxies = []*net.IPNet{ipnet}
	if got := s.clientIP(req); got != "198.51.100.7" {
		t.Fatalf("XFF dari trusted proxy harus dipakai, dapat %s", got)
	}
	s.cfg.TrustedProxies = nil

	access, _, _ := register(t, ts, "pw-limit@example.com")
	lastCode := 0
	for i := 0; i < 11; i++ {
		lastCode, _, _ = do(t, ts, "POST", "/v1/auth/change-password", access,
			map[string]any{"currentPassword": "salah", "newPassword": "sandi-baru-kuat-1"}, nil)
	}
	if lastCode != 429 {
		t.Fatalf("change-password percobaan ke-11 = %d, want 429", lastCode)
	}
}

// H-7: concurrent outbox workers send once; failed rows are terminal.
func TestOutboxClaimNoDoubleSend(t *testing.T) {
	s, ts := reset(t)
	var mu sync.Mutex
	sent := 0
	// Set the sender before registering: register kicks the async
	// outbox worker, which reads it.
	s.mailSender = func(to, subject, body string) error {
		time.Sleep(50 * time.Millisecond)
		mu.Lock()
		sent++
		mu.Unlock()
		return nil
	}
	_, _, userID := register(t, ts, "outbox@example.com")
	// Let the verification email drain, then reset the counter.
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var queued int
		_ = testPool.QueryRow(context.Background(),
			`SELECT COUNT(*) FROM email_outbox WHERE status IN ('queued','sending')`).Scan(&queued)
		if queued == 0 {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	mu.Lock()
	sent = 0
	mu.Unlock()
	payload, err := s.cfg.EncryptSecret(`{"code":"123456"}`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO email_outbox(id,user_id,recipient,template,payload_ciphertext)
		 VALUES(gen_random_uuid(),$1,'outbox@example.com','verify_email',$2)`,
		userID, payload); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO email_outbox(id,user_id,recipient,template,payload_ciphertext,status,attempts)
		 VALUES(gen_random_uuid(),$1,'outbox@example.com','verify_email',$2,'failed',5)`,
		userID, payload); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			s.processOutbox(context.Background())
		}()
	}
	wg.Wait()
	mu.Lock()
	defer mu.Unlock()
	if sent != 1 {
		t.Fatalf("outbox terkirim %d kali, want tepat 1 (H-7)", sent)
	}
}

// H-10: export bundle is purged after download and carries the full
// record set; header token works as an alternative to the query.
func TestExportBundlePurgedAndComplete(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "export-audit@example.com")
	code, exp, raw := do(t, ts, "POST", "/v1/me/data-export", access,
		map[string]any{"password": "kata-sandi-kuat-1"}, nil)
	if code != 202 {
		t.Fatalf("request export %d %s", code, raw)
	}
	downloadURL := exp["downloadPath"].(string) + "?token=" + exp["downloadToken"].(string)
	code, bundle, raw := do(t, ts, "GET", downloadURL, "", nil, nil)
	if code != 200 {
		t.Fatalf("download export %d %s", code, raw)
	}
	for _, key := range []string{"contentReports", "aiUsageEvents", "assessmentAnswers"} {
		if _, ok := bundle[key]; !ok {
			t.Fatalf("bundle ekspor kehilangan %s", key)
		}
	}
	var bundleNull bool
	_ = testPool.QueryRow(context.Background(),
		`SELECT bundle IS NULL FROM export_requests ORDER BY created_at DESC LIMIT 1`).Scan(&bundleNull)
	if !bundleNull {
		t.Fatal("bundle plaintext harus dihapus sesudah download (H-10)")
	}
	// Second export next day, downloaded via header token.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE export_requests SET created_at=now()-interval '2 days'`); err != nil {
		t.Fatal(err)
	}
	code, exp2, raw := do(t, ts, "POST", "/v1/me/data-export", access,
		map[string]any{"password": "kata-sandi-kuat-1"}, nil)
	if code != 202 {
		t.Fatalf("request export 2 %d %s", code, raw)
	}
	code, _, raw = do(t, ts, "GET", exp2["downloadPath"].(string), "", nil,
		map[string]string{"X-Download-Token": exp2["downloadToken"].(string)})
	if code != 200 {
		t.Fatalf("download via header token %d %s", code, raw)
	}
}

// H-11: disabling the provider between session create and stream
// connect refuses the connect and releases the reservation.
func TestVoiceConnectRevalidatesProvider(t *testing.T) {
	_, ts, _ := setupVoice(t, fakegemini.ModeNormal)
	access, _, _ := register(t, ts, "connect-reval@example.com")
	grantConsent(t, ts, access)
	code, sess, raw := createSession(t, ts, access, "reval-1", nil)
	if code != 201 {
		t.Fatalf("create session %d %s", code, raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE provider_configs SET enabled=false
		 WHERE capability='realtime_conversation' AND provider_key='gemini_live'`); err != nil {
		t.Fatal(err)
	}
	conn := dialStream(t, ts, sess["sessionId"].(string), sess["streamToken"].(string))
	defer conn.CloseNow()
	// Session must end failed with settle 0, never stream.
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var status string
		var settled int
		_ = testPool.QueryRow(context.Background(),
			`SELECT vs.status,qr.settled_seconds FROM voice_sessions vs
			 JOIN quota_reservations qr ON qr.id=vs.reservation_id WHERE vs.id=$1`,
			sess["sessionId"]).Scan(&status, &settled)
		if status == "failed" {
			if settled != 0 {
				t.Fatalf("settle sesi gagal connect = %d, want 0", settled)
			}
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("sesi tidak ditolak saat provider dinonaktifkan sebelum connect (H-11)")
}

// K1 + K2/H-12: locked lessons refuse server-side; repeated submits
// credit one lesson's minutes/history/XP per day, not twenty.
func TestLessonLockedAndAntiFarming(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "farming@example.com")
	// Deep-link straight to the last lesson: locked.
	for _, path := range []string{
		"/v1/me/lessons/l-a1-food/start",
		"/v1/me/lessons/l-a1-food/complete",
		"/v1/lessons/l-a1-food/attempts",
	} {
		code, body, _ := do(t, ts, "POST", path, access, map[string]any{},
			map[string]string{"Idempotency-Key": "lock-" + path})
		if code != 403 || errCode(body) != "LESSON_LOCKED" {
			t.Fatalf("POST %s lesson terkunci = %d %v, want 403 LESSON_LOCKED", path, code, body)
		}
	}
	answers := []map[string]any{
		{"questionId": "q-greet-1", "value": "0"}, {"questionId": "q-greet-2", "value": "1"},
		{"questionId": "q-greet-3", "value": "0"}, {"questionId": "q-greet-4", "value": "0"},
		{"questionId": "q-greet-5", "value": "1"},
	}
	// Claim a full day of duration: credited at the 5-minute nominal.
	code, body, raw := do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/complete", access,
		map[string]any{"answers": answers, "durationSeconds": 86400},
		map[string]string{"Idempotency-Key": "farm-0"})
	if code != 200 || body["creditedDurationSeconds"].(float64) != 300 {
		t.Fatalf("complete pertama: %d %s", code, raw)
	}
	// 20 more submits with fresh idempotency keys (the audit K2 repro).
	for i := 1; i <= 20; i++ {
		code, body, raw = do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/complete", access,
			map[string]any{"answers": answers, "durationSeconds": 300},
			map[string]string{"Idempotency-Key": fmt.Sprintf("farm-%d", i)})
		if code != 200 {
			t.Fatalf("complete ulang %d: %d %s", i, code, raw)
		}
		if body["creditedDurationSeconds"].(float64) != 0 {
			t.Fatalf("submit ulang mengkredit menit lagi: %s", raw)
		}
	}
	_, progress, _ := do(t, ts, "GET", "/v1/me/progress", access, nil, nil)
	if progress["minutesToday"].(float64) != 5 {
		t.Fatalf("minutesToday=%v, want 5 (bukan 105)", progress["minutesToday"])
	}
	// XP: 20 first + 5 repeat-once = 25, not 20 + 20*5.
	if progress["xp"].(float64) != 25 {
		t.Fatalf("xp=%v, want 25", progress["xp"])
	}
	var historyRows int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM learning_activity_events
		 WHERE kind='lesson' AND lesson_slug='l-a1-greetings'`).Scan(&historyRows)
	if historyRows != 1 {
		t.Fatalf("history lesson rows=%d, want 1", historyRows)
	}
	// Prerequisite done: the next lesson unlocks with full content.
	_, lesson, raw := do(t, ts, "GET", "/v1/lessons/l-a1-introduce", access, nil, nil)
	if lesson["locked"] != false || len(lesson["blocks"].([]any)) != 5 {
		t.Fatalf("lesson berikut harus terbuka sesudah prasyarat selesai: %s", raw)
	}
}

// M-1: cursor pagination walks every item exactly once.
func TestPaginationWalksAllItems(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "paging@example.com")
	seen := map[string]bool{}
	cursor := ""
	for page := 0; page < 10; page++ {
		path := "/v1/lessons?limit=2"
		if cursor != "" {
			path += "&cursor=" + cursor
		}
		code, body, raw := do(t, ts, "GET", path, access, nil, nil)
		if code != 200 {
			t.Fatalf("lessons page %d %s", code, raw)
		}
		for _, item := range body["items"].([]any) {
			id := item.(map[string]any)["id"].(string)
			if seen[id] {
				t.Fatalf("item %s muncul dua kali di pagination", id)
			}
			seen[id] = true
		}
		if body["nextCursor"] == nil {
			break
		}
		cursor = body["nextCursor"].(string)
	}
	if len(seen) != 7 {
		t.Fatalf("pagination lessons menemukan %d lesson, want 7", len(seen))
	}
	code, body, _ := do(t, ts, "GET", "/v1/lessons?limit=abc", access, nil, nil)
	if code != 400 {
		t.Fatalf("limit invalid = %d %v, want 400", code, body)
	}
}

// M-3: consent recorded against a stale policy version is refused,
// and stored stale consent does not authorise voice.
func TestConsentPolicyVersionEnforced(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "consent-ver@example.com")
	code, _, _ := do(t, ts, "POST", "/v1/me/consents", access, map[string]any{
		"kind": "ai_processing", "granted": true, "policyVersion": "ai-processing-v0"}, nil)
	if code != 422 {
		t.Fatalf("consent versi policy basi = %d, want 422", code)
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO consents(id,user_id,kind,granted,policy_version)
		 VALUES(gen_random_uuid(),$1,'recording',true,'recording-v0')`, userID); err != nil {
		t.Fatal(err)
	}
	code, body, _ := do(t, ts, "POST", "/v1/voice/sessions", access, map[string]any{},
		map[string]string{"Idempotency-Key": "consent-stale-1"})
	if code != 403 || errCode(body) != "CONSENT_REQUIRED" {
		t.Fatalf("consent recording basi harus ditolak: %d %v", code, body)
	}
}

// M-4: self-reported level cannot overwrite the estimate after
// onboarding/placement.
func TestOnboardingLevelNotOverwritten(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "level@example.com")
	code, _, raw := do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"goals": []string{"work"}, "experience": "beginner",
		"dailyMinutes": 15, "interests": []string{"Entertainment"},
		"notificationsChoice": "enabled", "microphoneChoice": "text-only",
		"completed": true}, nil)
	if code != 200 {
		t.Fatalf("onboarding %d %s", code, raw)
	}
	_, me, _ := do(t, ts, "GET", "/v1/me", access, nil, nil)
	before := me["estimatedLevel"]
	code, _, raw = do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"selfLevel": "C1", "completed": true}, nil)
	if code != 200 {
		t.Fatalf("onboarding ulang %d %s", code, raw)
	}
	_, me, _ = do(t, ts, "GET", "/v1/me", access, nil, nil)
	if me["estimatedLevel"] != before {
		t.Fatalf("estimatedLevel berubah sendiri %v -> %v (M-4)", before, me["estimatedLevel"])
	}
}

// M-5: preference values are type/range validated.
func TestPreferencesValidation(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "prefs@example.com")
	for name, patch := range map[string]map[string]any{
		"textScale":    {"accessibility": map[string]any{"textScale": 99}},
		"audioSpeed":   {"accessibility": map[string]any{"audioSpeed": "fast"}},
		"reminderTime": {"notifications": map[string]any{"reminderTime": "25:99"}},
		"topics":       {"learning": map[string]any{"topics": "music"}},
		"bool":         {"notifications": map[string]any{"reminders": "yes"}},
	} {
		code, body, _ := do(t, ts, "PATCH", "/v1/me/preferences", access, patch, nil)
		if code != 400 {
			t.Fatalf("preferensi %s invalid = %d %v, want 400", name, code, body)
		}
	}
	code, _, raw := do(t, ts, "PATCH", "/v1/me/preferences", access, map[string]any{
		"accessibility": map[string]any{"textScale": 1.2},
		"notifications": map[string]any{"reminderTime": "07:30"},
	}, nil)
	if code != 200 {
		t.Fatalf("preferensi valid ditolak: %d %s", code, raw)
	}
}
