package httpapi

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/fakegemini"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/store"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/voiceprovider"
)

const testGeminiKey = "test-gemini-key-abcdef123456"

// setupVoice wires a Server to a fake Gemini WS server (test harness)
// and the dev env key override. No real key, no real provider.
func setupVoice(t *testing.T, mode fakegemini.Mode) (*Server, *httptest.Server, *fakegemini.Server) {
	t.Helper()
	s, ts := reset(t)
	fake := fakegemini.New(mode)
	fts := httptest.NewServer(fake.Handler())
	t.Cleanup(fts.Close)
	adapter := voiceprovider.NewGemini("ws" + strings.TrimPrefix(fts.URL, "http"))
	adapter.HTTPClient = &http.Client{Transport: &http.Transport{Proxy: nil}}
	s.adapters = voiceprovider.NewRegistry(adapter,
		voiceprovider.NewOpenAI("ws://127.0.0.1:1"))
	prevKey := s.cfg.GeminiAPIKey
	s.cfg.GeminiAPIKey = testGeminiKey
	t.Cleanup(func() { s.cfg.GeminiAPIKey = prevKey })
	s.idleWarnAfter = time.Hour
	s.idleEndAfter = time.Hour
	return s, ts, fake
}

func grantConsent(t *testing.T, ts *httptest.Server, access string) {
	t.Helper()
	code, _, raw := do(t, ts, "POST", "/v1/me/consents", access,
		map[string]any{"kind": "recording", "granted": true}, nil)
	if code != 200 {
		t.Fatalf("consent %d %s", code, raw)
	}
}

func createSession(t *testing.T, ts *httptest.Server, access, idem string, body map[string]any) (int, map[string]any, string) {
	t.Helper()
	if body == nil {
		body = map[string]any{}
	}
	return do(t, ts, "POST", "/v1/voice/sessions", access, body,
		map[string]string{"Idempotency-Key": idem})
}

func dialStream(t *testing.T, ts *httptest.Server, sessionID, token string) *websocket.Conn {
	t.Helper()
	url := "ws" + strings.TrimPrefix(ts.URL, "http") +
		"/v1/voice/sessions/" + sessionID + "/stream"
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, resp, err := websocket.Dial(ctx, url, &websocket.DialOptions{
		HTTPClient:   &http.Client{Transport: &http.Transport{Proxy: nil}},
		Subprotocols: []string{"lerivo-stream", token},
	})
	if err != nil {
		status := 0
		if resp != nil {
			status = resp.StatusCode
		}
		t.Fatalf("dial stream: %v (status %d)", err, status)
	}
	conn.SetReadLimit(1 << 20)
	return conn
}

type frame struct {
	binary []byte
	json   map[string]any
}

// readUntil collects frames until pred matches one JSON frame.
func readUntil(t *testing.T, conn *websocket.Conn, timeout time.Duration,
	pred func(map[string]any) bool) []frame {
	t.Helper()
	var frames []frame
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		ctx, cancel := context.WithTimeout(context.Background(), time.Until(deadline))
		typ, raw, err := conn.Read(ctx)
		cancel()
		if err != nil {
			t.Fatalf("read frame: %v (frames so far %v)", err, frames)
		}
		if typ == websocket.MessageBinary {
			frames = append(frames, frame{binary: raw})
			continue
		}
		var m map[string]any
		if json.Unmarshal(raw, &m) != nil {
			t.Fatalf("frame bukan JSON: %s", raw)
		}
		frames = append(frames, frame{json: m})
		if pred(m) {
			return frames
		}
	}
	t.Fatalf("timeout menunggu frame; dapat %v", frames)
	return nil
}

func frameTypes(frames []frame) []string {
	var out []string
	for _, f := range frames {
		if f.binary != nil {
			out = append(out, fmt.Sprintf("binary:%d", len(f.binary)))
		} else {
			out = append(out, f.json["type"].(string))
		}
	}
	return out
}

func adminToken(t *testing.T, ts *httptest.Server) string {
	t.Helper()
	if _, err := store.EnsureAdmin(context.Background(), testPool, testCfg,
		"admin@example.com", "admin-kuat-12345", "Admin"); err != nil {
		t.Fatal(err)
	}
	code, body, raw := do(t, ts, "POST", "/v1/auth/login", "",
		map[string]any{"email": "admin@example.com", "password": "admin-kuat-12345"}, nil)
	if code != 200 {
		t.Fatalf("admin login %d %s", code, raw)
	}
	return body["accessToken"].(string)
}

func TestVoiceLiveHappyPathSettleTranscript(t *testing.T) {
	_, ts, fake := setupVoice(t, fakegemini.ModeNormal)
	access, _, voiceUserID := register(t, ts, "voice@example.com")
	expireTrial(t, voiceUserID)

	// Tanpa consent: 403, tanpa reservasi tertinggal.
	code, body, _ := createSession(t, ts, access, "s1", nil)
	if code != 403 || errCode(body) != "CONSENT_REQUIRED" {
		t.Fatalf("tanpa consent harus 403 CONSENT_REQUIRED, dapat %d %v", code, body)
	}
	grantConsent(t, ts, access)

	code, body, raw := createSession(t, ts, access, "s1",
		map[string]any{"difficulty": "A2", "correctionStyle": "gentle", "requestedSeconds": 120})
	if code != 201 {
		t.Fatalf("create session %d %s", code, raw)
	}
	for _, leak := range []string{testGeminiKey, "gemini", "Kore", "providerKey", "model"} {
		if strings.Contains(raw, leak) {
			t.Fatalf("respons mobile membocorkan %q: %s", leak, raw)
		}
	}
	sessionID := body["sessionId"].(string)
	reservationID := body["reservationId"].(string)
	token := body["streamToken"].(string)
	if body["reservedSeconds"].(float64) != 120 {
		t.Fatalf("reserved=%v", body["reservedSeconds"])
	}
	// Idempotent replay: sesi sama, bukan reservasi kedua.
	code, body2, _ := createSession(t, ts, access, "s1", nil)
	if code != 200 || body2["sessionId"] != sessionID {
		t.Fatalf("replay idempoten %d %v", code, body2)
	}
	token = body2["streamToken"].(string) // token dirotasi saat replay

	conn := dialStream(t, ts, sessionID, token)
	defer conn.CloseNow()
	frames := readUntil(t, conn, 5*time.Second, func(m map[string]any) bool {
		return m["type"] == "session_active"
	})
	if frames[len(frames)-1].json["reservedSeconds"].(float64) != 120 {
		t.Fatalf("session_active %v", frames)
	}
	// Lubang settle/heartbeat klien tertutup untuk sesi live.
	code, _, _ = do(t, ts, "POST", "/v1/voice/reservations/"+reservationID+"/settle",
		access, map[string]any{"usedSeconds": 0}, nil)
	if code != 403 {
		t.Fatalf("settle klien sesi live harus 403, dapat %d", code)
	}
	code, _, _ = do(t, ts, "POST", "/v1/voice/reservations/"+reservationID+"/heartbeat",
		access, nil, nil)
	if code != 403 {
		t.Fatalf("heartbeat klien sesi live harus 403, dapat %d", code)
	}

	if err := conn.Write(context.Background(), websocket.MessageBinary, make([]byte, 3200)); err != nil {
		t.Fatal(err)
	}
	frames = readUntil(t, conn, 5*time.Second, func(m map[string]any) bool {
		return m["type"] == "turn_complete"
	})
	types := frameTypes(frames)
	joined := strings.Join(types, ",")
	for _, want := range []string{"transcript", "tutor_speaking", "binary:4800", "turn_complete"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("frame %v tidak memuat %s", types, want)
		}
	}
	if err := conn.Write(context.Background(), websocket.MessageText,
		[]byte(`{"type":"end"}`)); err != nil {
		t.Fatal(err)
	}
	frames = readUntil(t, conn, 5*time.Second, func(m map[string]any) bool {
		return m["type"] == "session_ended"
	})
	ended := frames[len(frames)-1].json
	settled := int(ended["settledSeconds"].(float64))
	if ended["reason"] != "completed" || settled < 1 || settled > 120 {
		t.Fatalf("session_ended %v", ended)
	}
	if int(ended["quota"].(map[string]any)["availableSeconds"].(float64)) != 1200-settled {
		t.Fatalf("quota sesudah settle %v settled=%d", ended["quota"], settled)
	}

	// Hasil: transkrip dua arah tersimpan, angka sama dengan ledger.
	code, body, raw = do(t, ts, "GET", "/v1/voice/sessions/"+sessionID, access, nil, nil)
	if code != 200 {
		t.Fatalf("get session %d %s", code, raw)
	}
	if body["status"] != "ended" || body["endReason"] != "completed" ||
		int(body["settledSeconds"].(float64)) != settled {
		t.Fatalf("hasil sesi %v", body)
	}
	transcript := body["transcript"].([]any)
	if len(transcript) != 2 {
		t.Fatalf("transkrip %v", transcript)
	}
	seg0 := transcript[0].(map[string]any)
	seg1 := transcript[1].(map[string]any)
	if seg0["speaker"] != "learner" || seg1["speaker"] != "tutor" ||
		!strings.Contains(seg0["text"].(string), "Hello tutor") ||
		!strings.Contains(seg1["text"].(string), "Let's practice") {
		t.Fatalf("segmen transkrip %v / %v", seg0, seg1)
	}
	// Learner lain: 404.
	other, _, _ := register(t, ts, "other@example.com")
	code, _, _ = do(t, ts, "GET", "/v1/voice/sessions/"+sessionID, other, nil, nil)
	if code != 404 {
		t.Fatalf("sesi orang lain harus 404, dapat %d", code)
	}
	// Token sekali pakai: sambungan kedua ditolak.
	url := "ws" + strings.TrimPrefix(ts.URL, "http") + "/v1/voice/sessions/" + sessionID + "/stream"
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, resp, err := websocket.Dial(ctx, url, &websocket.DialOptions{
		HTTPClient:   &http.Client{Transport: &http.Transport{Proxy: nil}},
		Subprotocols: []string{"lerivo-stream", token},
	})
	if err == nil || resp == nil || resp.StatusCode != 401 {
		t.Fatalf("token pakai ulang harus 401, err=%v resp=%v", err, resp)
	}
	// Fake provider menerima key server + model terbukti, bukan dari mobile.
	key, setupRaw, audioFrames, _ := fake.Snapshot()
	if key != testGeminiKey || audioFrames < 1 ||
		!strings.Contains(string(setupRaw), "gemini-2.5-flash-native-audio-latest") ||
		!strings.Contains(string(setupRaw), "Kore") {
		t.Fatalf("fake provider key/setup/audio = %q %s %d", key, setupRaw, audioFrames)
	}
	// Usage token tersimpan dari usageMetadata.
	var inTok, outTok, totalTok int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT input_audio_tokens,output_audio_tokens,total_tokens FROM voice_sessions WHERE id=$1`,
		sessionID).Scan(&inTok, &outTok, &totalTok); err != nil {
		t.Fatal(err)
	}
	if inTok != 1 || outTok != 167 || totalTok != 648 {
		t.Fatalf("usage tersimpan %d/%d/%d", inTok, outTok, totalTok)
	}
}

func TestVoiceCutoffAndWrapUp(t *testing.T) {
	s, ts, _ := setupVoice(t, fakegemini.ModeSilent)
	s.minSessionSecs = 1
	s.wrapUpSecs = 1
	s.heartbeatEvery = 100 * time.Millisecond
	access, _, cutoffUserID := register(t, ts, "cutoff@example.com")
	expireTrial(t, cutoffUserID)
	grantConsent(t, ts, access)
	code, body, raw := createSession(t, ts, access, "c1", map[string]any{"requestedSeconds": 2})
	if code != 201 {
		t.Fatalf("create %d %s", code, raw)
	}
	conn := dialStream(t, ts, body["sessionId"].(string), body["streamToken"].(string))
	defer conn.CloseNow()
	// Klien diam total: server tetap wrap_up lalu memutus di batas.
	frames := readUntil(t, conn, 6*time.Second, func(m map[string]any) bool {
		return m["type"] == "session_ended"
	})
	types := frameTypes(frames)
	joined := strings.Join(types, ",")
	if !strings.Contains(joined, "wrap_up") {
		t.Fatalf("wrap_up tidak terkirim: %v", types)
	}
	ended := frames[len(frames)-1].json
	if ended["reason"] != "quota_exhausted" || int(ended["settledSeconds"].(float64)) != 2 {
		t.Fatalf("cutoff %v", ended)
	}
	code, body, _ = do(t, ts, "GET", "/v1/voice/sessions/"+body["sessionId"].(string), access, nil, nil)
	_ = code
	if body["status"] != "cutoff" ||
		int(body["quota"].(map[string]any)["availableSeconds"].(float64)) != 1198 {
		t.Fatalf("hasil cutoff %v", body)
	}
}

func TestVoiceQuotaExhaustedRejected(t *testing.T) {
	_, ts, _ := setupVoice(t, fakegemini.ModeNormal)
	access, _, userID := register(t, ts, "quota@example.com")
	grantConsent(t, ts, access)
	// Entitlement+grant dibuat saat percobaan pertama; potong saldo lewat
	// ledger adjust agar tersedia 50 detik (< minimum 60).
	code, _, _ := createSession(t, ts, access, "q0", map[string]any{"requestedSeconds": 60})
	if code != 201 {
		t.Fatalf("create awal %d", code)
	}
	// Tutup reservasi awal lewat reaper token kedaluwarsa tidak perlu:
	// pakai user kedua dengan saldo dikuras sebelum sesi pertama.
	access2, _, userID2 := register(t, ts, "quota2@example.com")
	expireTrial(t, userID2)
	grantConsent(t, ts, access2)
	// Paksa entitlement free-once user2 ada via subscription, lalu adjust -1150.
	do(t, ts, "GET", "/v1/me/subscription", access2, nil, nil)
	var entID string
	if err := testPool.QueryRow(context.Background(),
		`SELECT id FROM entitlements WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1`,
		userID2).Scan(&entID); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO quota_ledger(id,user_id,entitlement_id,kind,seconds,reason)
		 VALUES(gen_random_uuid(),$1,$2,'adjust',-1150,'test kuras saldo')`,
		userID2, entID); err != nil {
		t.Fatal(err)
	}
	_ = userID
	code, body, raw := createSession(t, ts, access2, "q1", nil)
	if code != 403 || errCode(body) != "QUOTA_EXHAUSTED" {
		t.Fatalf("quota habis harus 403 QUOTA_EXHAUSTED, dapat %d %s", code, raw)
	}
	details := body["error"].(map[string]any)["details"].(map[string]any)
	if details["resetDate"] != nil || int(details["availableSeconds"].(float64)) != 50 {
		t.Fatalf("details quota %v", details)
	}
}

func TestVoiceBudgetAndNoAdapterRejected(t *testing.T) {
	_, ts, _ := setupVoice(t, fakegemini.ModeNormal)
	access, _, _ := register(t, ts, "budget@example.com")
	grantConsent(t, ts, access)
	admin := adminToken(t, ts)
	// Pagar Gemini di bawah estimasi sesi -> 503 budget, tanpa ledger reserve.
	code, _, raw := do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/gemini_live",
		admin, map[string]any{"dailyBudgetMicroUsd": 1}, nil)
	if code != 200 {
		t.Fatalf("set budget %d %s", code, raw)
	}
	code, body, _ := createSession(t, ts, access, "b1", map[string]any{"requestedSeconds": 60})
	if code != 503 || errCode(body) != "PROVIDER_BUDGET_EXHAUSTED" {
		t.Fatalf("pagar penuh harus 503 PROVIDER_BUDGET_EXHAUSTED, dapat %d %v", code, body)
	}
	var reserves int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM quota_ledger WHERE kind='reserve'`).Scan(&reserves); err != nil {
		t.Fatal(err)
	}
	if reserves != 0 {
		t.Fatalf("ledger reserve tertinggal sesudah penolakan pagar: %d", reserves)
	}
	// Gemini dimatikan; OpenAI berkey tetapi masih disabled (seed)
	// tidak pernah dipilih sebagai fallback.
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/gemini_live",
		admin, map[string]any{"dailyBudgetMicroUsd": 50000000, "enabled": false}, nil)
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/openai_realtime_mini/api-key",
		admin, map[string]any{"apiKey": "sk-test-openai-123456"}, nil)
	code, body, _ = createSession(t, ts, access, "b2", nil)
	if code != 503 || errCode(body) != "SERVICE_UNAVAILABLE" {
		t.Fatalf("provider disabled harus 503 SERVICE_UNAVAILABLE, dapat %d %v", code, body)
	}
	// Admin melihat kesiapan jujur per provider.
	_, body, raw = do(t, ts, "GET", "/v1/admin/providers", admin, nil, nil)
	if !strings.Contains(raw, `"adapterRegistered":true`) ||
		!strings.Contains(raw, `"readyForLive":false`) {
		t.Fatalf("list provider tanpa field kesiapan: %s", raw)
	}
	_ = body
}

func TestVoiceKillSwitchDisconnectsActive(t *testing.T) {
	_, ts, _ := setupVoice(t, fakegemini.ModeNormal)
	access, _, _ := register(t, ts, "kill@example.com")
	grantConsent(t, ts, access)
	code, body, raw := createSession(t, ts, access, "k1", map[string]any{"requestedSeconds": 300})
	if code != 201 {
		t.Fatalf("create %d %s", code, raw)
	}
	sessionID := body["sessionId"].(string)
	conn := dialStream(t, ts, sessionID, body["streamToken"].(string))
	defer conn.CloseNow()
	readUntil(t, conn, 5*time.Second, func(m map[string]any) bool {
		return m["type"] == "session_active"
	})
	admin := adminToken(t, ts)
	// Matikan OpenAI dulu (Gemini masih enabled: sesi aktif jalan terus),
	// lalu Gemini -> tidak ada provider enabled tersisa -> kill switch.
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/openai_realtime_mini",
		admin, map[string]any{"enabled": false}, nil)
	code, body, raw = do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/gemini_live",
		admin, map[string]any{"enabled": false}, nil)
	if code != 200 {
		t.Fatalf("kill switch %d %s", code, raw)
	}
	if int(body["killedActiveSessions"].(float64)) != 1 {
		t.Fatalf("killedActiveSessions=%v", body["killedActiveSessions"])
	}
	frames := readUntil(t, conn, 5*time.Second, func(m map[string]any) bool {
		return m["type"] == "session_ended"
	})
	ended := frames[len(frames)-1].json
	if ended["reason"] != "kill_switch" {
		t.Fatalf("session_ended kill switch %v", ended)
	}
	code, body, _ = do(t, ts, "GET", "/v1/voice/sessions/"+sessionID, access, nil, nil)
	if code != 200 || body["status"] != "cutoff" || body["endReason"] != "kill_switch" {
		t.Fatalf("hasil kill switch %v", body)
	}
	if settled := int(body["settledSeconds"].(float64)); settled < 0 || settled > 300 {
		t.Fatalf("settled kill switch %d", settled)
	}
	// Sesi baru ditolak seketika.
	code, body, _ = createSession(t, ts, access, "k2", nil)
	if code != 503 {
		t.Fatalf("sesi baru sesudah kill switch harus 503, dapat %d %v", code, body)
	}
}

func TestVoiceProviderFailureSettlesZero(t *testing.T) {
	_, ts, _ := setupVoice(t, fakegemini.ModeFailSetup)
	access, _, failUserID := register(t, ts, "fail@example.com")
	expireTrial(t, failUserID)
	grantConsent(t, ts, access)
	code, body, raw := createSession(t, ts, access, "f1", map[string]any{"requestedSeconds": 120})
	if code != 201 {
		t.Fatalf("create %d %s", code, raw)
	}
	sessionID := body["sessionId"].(string)
	conn := dialStream(t, ts, sessionID, body["streamToken"].(string))
	defer conn.CloseNow()
	frames := readUntil(t, conn, 5*time.Second, func(m map[string]any) bool {
		return m["type"] == "session_ended"
	})
	types := frameTypes(frames)
	if !strings.Contains(strings.Join(types, ","), "error") {
		t.Fatalf("frame error provider tidak terkirim: %v", types)
	}
	ended := frames[len(frames)-1].json
	if ended["reason"] != "provider_error" || int(ended["settledSeconds"].(float64)) != 0 ||
		int(ended["quota"].(map[string]any)["availableSeconds"].(float64)) != 1200 {
		t.Fatalf("gagal provider harus settle 0 quota utuh: %v", ended)
	}
	code, body, _ = do(t, ts, "GET", "/v1/voice/sessions/"+sessionID, access, nil, nil)
	if code != 200 || body["status"] != "failed" || len(body["transcript"].([]any)) != 0 {
		t.Fatalf("hasil gagal provider %v", body)
	}
}

func TestVoiceTokenExpiryReaperAndEncryptedKey(t *testing.T) {
	s, ts, fake := setupVoice(t, fakegemini.ModeNormal)
	access, _, reapUserID := register(t, ts, "reap@example.com")
	expireTrial(t, reapUserID)
	grantConsent(t, ts, access)
	s.streamTokenTTL = 150 * time.Millisecond
	code, body, raw := createSession(t, ts, access, "r1", map[string]any{"requestedSeconds": 60})
	if code != 201 {
		t.Fatalf("create %d %s", code, raw)
	}
	sessionID := body["sessionId"].(string)
	time.Sleep(250 * time.Millisecond)
	s.reapOnce(context.Background())
	code, body, _ = do(t, ts, "GET", "/v1/voice/sessions/"+sessionID, access, nil, nil)
	if code != 200 || body["status"] != "expired" ||
		int(body["settledSeconds"].(float64)) != 0 ||
		int(body["quota"].(map[string]any)["availableSeconds"].(float64)) != 1200 {
		t.Fatalf("reservasi tak tersambung harus expired settle 0: %v", body)
	}

	// Key dari provider_configs terenkripsi (tanpa override env):
	// admin menulis key, adapter menerima hasil DecryptSecret.
	s.cfg.GeminiAPIKey = ""
	s.streamTokenTTL = time.Minute
	admin := adminToken(t, ts)
	secret := "AIzaSy-test-encrypted-key-9999"
	code, _, raw = do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/gemini_live/api-key",
		admin, map[string]any{"apiKey": secret}, nil)
	if code != 200 || strings.Contains(raw, secret) {
		t.Fatalf("put key %d %s", code, raw)
	}
	code, body, raw = createSession(t, ts, access, "r2", map[string]any{"requestedSeconds": 60})
	if code != 201 {
		t.Fatalf("create encrypted-key %d %s", code, raw)
	}
	conn := dialStream(t, ts, body["sessionId"].(string), body["streamToken"].(string))
	defer conn.CloseNow()
	readUntil(t, conn, 5*time.Second, func(m map[string]any) bool {
		return m["type"] == "session_active"
	})
	if key, _, _, _ := fake.Snapshot(); key != secret {
		t.Fatalf("adapter menerima key %q, want hasil dekripsi provider_configs", key)
	}
	_ = conn.Write(context.Background(), websocket.MessageText, []byte(`{"type":"end"}`))
	readUntil(t, conn, 5*time.Second, func(m map[string]any) bool {
		return m["type"] == "session_ended"
	})
}

// Regression (QA voice live 24 Des 2026): a client that never answers the
// WebSocket close handshake must not hold its live-registry slot after the
// session settled — otherwise the admin kill switch reports an already
// ended session as killed and the concurrency slot frees ~5 s late.
func TestVoiceRegistryFreedWhenClientIgnoresClose(t *testing.T) {
	s, ts, _ := setupVoice(t, fakegemini.ModeNormal)
	access, _, _ := register(t, ts, "rawclose@example.com")
	grantConsent(t, ts, access)
	code, body, raw := createSession(t, ts, access, "raw1",
		map[string]any{"requestedSeconds": 120})
	if code != 201 {
		t.Fatalf("create %d %s", code, raw)
	}
	sessionID := body["sessionId"].(string)
	token := body["streamToken"].(string)

	host := strings.TrimPrefix(ts.URL, "http://")
	conn, err := net.DialTimeout("tcp", host, 5*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	key := base64.StdEncoding.EncodeToString([]byte("0123456789abcdef"))
	fmt.Fprintf(conn, "GET /v1/voice/sessions/%s/stream HTTP/1.1\r\n"+
		"Host: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"+
		"Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n"+
		"Sec-WebSocket-Protocol: lerivo-stream, %s\r\n\r\n",
		sessionID, host, key, token)
	br := bufio.NewReader(conn)
	_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	statusLine, err := br.ReadString('\n')
	if err != nil || !strings.Contains(statusLine, "101") {
		t.Fatalf("handshake raw %q err=%v", statusLine, err)
	}
	for { // drain headers
		line, err := br.ReadString('\n')
		if err != nil {
			t.Fatal(err)
		}
		if line == "\r\n" {
			break
		}
	}
	readTextUntil := func(needle string) {
		t.Helper()
		_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
		var acc strings.Builder
		for !strings.Contains(acc.String(), needle) {
			head := make([]byte, 2)
			if _, err := io.ReadFull(br, head); err != nil {
				t.Fatalf("baca frame menunggu %q: %v (dapat %q)", needle, err, acc.String())
			}
			n := int64(head[1] & 0x7f)
			switch n {
			case 126:
				ext := make([]byte, 2)
				if _, err := io.ReadFull(br, ext); err != nil {
					t.Fatal(err)
				}
				n = int64(binary.BigEndian.Uint16(ext))
			case 127:
				ext := make([]byte, 8)
				if _, err := io.ReadFull(br, ext); err != nil {
					t.Fatal(err)
				}
				n = int64(binary.BigEndian.Uint64(ext))
			}
			payload := make([]byte, n)
			if _, err := io.ReadFull(br, payload); err != nil {
				t.Fatal(err)
			}
			if head[0]&0x0f == 0x1 { // text only; ignore binary/close
				acc.Write(payload)
			}
		}
	}
	readTextUntil("session_active")
	if !s.live.has(sessionID) {
		t.Fatal("sesi aktif harus ada di registry")
	}
	// Masked text frame {"type":"end"}.
	payload := []byte(`{"type":"end"}`)
	mask := []byte{1, 2, 3, 4}
	frame := []byte{0x81, 0x80 | byte(len(payload))}
	frame = append(frame, mask...)
	for i, b := range payload {
		frame = append(frame, b^mask[i%4])
	}
	if _, err := conn.Write(frame); err != nil {
		t.Fatal(err)
	}
	readTextUntil("session_ended")
	// Deliberately never answer the server's close handshake. The registry
	// slot must still free promptly (session already settled).
	deadline := time.Now().Add(2 * time.Second)
	for s.live.has(sessionID) && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if s.live.has(sessionID) {
		t.Fatal("slot registry masih tertahan sesudah session_ended " +
			"(klien tidak membalas close handshake)")
	}
}

// Real Gemini usageMetadata: prompt cumulative, response per turn
// (QA voice live 24 Des 2026: output 122 then 119). Session output
// tokens must accumulate; input/total keep the latest report.
func TestVoiceUsageOutputTokensAccumulate(t *testing.T) {
	s, ts, _ := setupVoice(t, fakegemini.ModeNormal)
	access, _, _ := register(t, ts, "usage@example.com")
	grantConsent(t, ts, access)
	code, body, raw := createSession(t, ts, access, "u1",
		map[string]any{"requestedSeconds": 120})
	if code != 201 {
		t.Fatalf("create %d %s", code, raw)
	}
	sessionID := body["sessionId"].(string)
	run := &streamRun{s: s, sessionID: sessionID, providerKey: "gemini_live"}
	run.onUsage(&voiceprovider.Usage{InputAudioTokens: 1, OutputAudioTokens: 122, TotalTokens: 671, Raw: []byte(`{}`)})
	run.onUsage(&voiceprovider.Usage{InputAudioTokens: 12, OutputAudioTokens: 119, TotalTokens: 983, Raw: []byte(`{}`)})
	var inTok, outTok, totalTok int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT input_audio_tokens,output_audio_tokens,total_tokens FROM voice_sessions WHERE id=$1`,
		sessionID).Scan(&inTok, &outTok, &totalTok); err != nil {
		t.Fatal(err)
	}
	if inTok != 12 || outTok != 241 || totalTok != 983 {
		t.Fatalf("usage sesi = in %d out %d total %d, mau 12/241/983", inTok, outTok, totalTok)
	}
	var events int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM provider_usage_events WHERE voice_session_id=$1`,
		sessionID).Scan(&events); err != nil || events != 2 {
		t.Fatalf("usage events=%d err=%v", events, err)
	}
}
