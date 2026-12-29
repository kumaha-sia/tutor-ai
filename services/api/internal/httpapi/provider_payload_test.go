package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/fakegemini"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// SECURITY_GATE item 14: data yang dikirim ke provider seminimal
// mungkin. Test ini menangkap payload asli yang diterima fake
// provider (voice instruction + tutor teks) dan menegaskan tidak ada
// email/nama/id/tanggal lahir pengguna sendiri, apalagi data pengguna
// lain, di dalamnya. Marker unik per pengguna membuat kebocoran
// sekecil apa pun tertangkap; kontrol positif (level CEFR, pesan
// sendiri, riwayat terbaru) membuktikan payload yang ditangkap
// memang payload yang hidup, bukan payload kosong.

type payloadUser struct {
	access string
	id     string
	name   string
	email  string
	dob    string
}

func registerNamed(t *testing.T, ts *httptest.Server, name, email, dob string) payloadUser {
	t.Helper()
	code, body, raw := do(t, ts, "POST", "/v1/auth/register", "", map[string]any{
		"name": name, "email": email, "password": "kata-sandi-kuat-1",
		"dateOfBirth": dob}, nil)
	if code != 201 {
		t.Fatalf("register %s: %d %s", email, code, raw)
	}
	return payloadUser{
		access: body["accessToken"].(string),
		id:     body["user"].(map[string]any)["id"].(string),
		name:   name, email: email, dob: dob,
	}
}

func assertNoPersonalData(t *testing.T, label, payload string, users ...payloadUser) {
	t.Helper()
	for _, u := range users {
		for _, marker := range []string{u.name, u.email, u.id, u.dob} {
			if marker != "" && strings.Contains(payload, marker) {
				t.Fatalf("%s membocorkan data pribadi %q ke provider: %s", label, marker, payload)
			}
		}
	}
	for _, marker := range []string{"@example.com", "kata-sandi-kuat-1", "dateOfBirth", "password"} {
		if strings.Contains(payload, marker) {
			t.Fatalf("%s membocorkan %q ke provider: %s", label, marker, payload)
		}
	}
}

func TestProviderPayloadVoiceMinimal(t *testing.T) {
	_, ts, fake := setupVoice(t, fakegemini.ModeNormal)
	alpha := registerNamed(t, ts, "Zqx Alpha Learner", "zqx-alpha@example.com", "1999-03-04")
	beta := registerNamed(t, ts, "Zqx Beta Other", "zqx-beta@example.com", "1998-05-06")
	expireTrial(t, alpha.id)
	grantConsent(t, ts, alpha.access)

	code, body, raw := createSession(t, ts, alpha.access, "payload-voice-1",
		map[string]any{"difficulty": "A2", "correctionStyle": "gentle",
			"modeId": "roleplay", "scenarioId": "s-role-cafe", "requestedSeconds": 60})
	if code != 201 {
		t.Fatalf("create session %d %s", code, raw)
	}
	conn := dialStream(t, ts, body["sessionId"].(string), body["streamToken"].(string))
	defer conn.CloseNow()
	readUntil(t, conn, 5*time.Second, func(m map[string]any) bool {
		return m["type"] == "session_active"
	})

	apiKey, setupRaw, _, connections := fake.Snapshot()
	if connections != 1 || len(setupRaw) == 0 {
		t.Fatalf("fake provider: connections=%d setup=%d byte", connections, len(setupRaw))
	}
	if apiKey != testGeminiKey {
		t.Fatal("provider tidak menerima api key header (kontrol positif gagal)")
	}
	payload := string(setupRaw)
	// Kontrol positif: instruksi tutor + skenario memang terkirim.
	for _, want := range []string{"CEFR level A2", "busy café in London", "Barista"} {
		if !strings.Contains(payload, want) {
			t.Fatalf("payload voice tidak memuat %q: %s", want, payload)
		}
	}
	assertNoPersonalData(t, "payload voice", payload, alpha, beta)
	if strings.Contains(payload, body["sessionId"].(string)) {
		t.Fatalf("payload voice membocorkan session id internal: %s", payload)
	}

	if err := conn.Write(context.Background(), websocket.MessageText,
		[]byte(`{"type":"end"}`)); err != nil {
		t.Fatal(err)
	}
	readUntil(t, conn, 5*time.Second, func(m map[string]any) bool {
		return m["type"] == "session_ended"
	})
}

func TestProviderPayloadTextTutorMinimal(t *testing.T) {
	s, ts := reset(t)
	alpha := registerNamed(t, ts, "Zqx Alpha Learner", "zqx-alpha@example.com", "1999-03-04")
	beta := registerNamed(t, ts, "Zqx Beta Other", "zqx-beta@example.com", "1998-05-06")
	expireTrial(t, alpha.id)
	expireTrial(t, beta.id)
	admin := makeAdmin(t, ts)

	// Fake provider teks yang menangkap setiap body persis seperti
	// diterima provider.
	var mu sync.Mutex
	var bodies []string
	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		mu.Lock()
		bodies = append(bodies, string(raw))
		mu.Unlock()
		reply := `{"reply":"Great! Tell me more.","correction":"","explanation":""}`
		out, _ := json.Marshal(map[string]any{
			"candidates": []map[string]any{{"content": map[string]any{
				"parts": []map[string]any{{"text": reply}}}}},
			"usageMetadata": map[string]any{"promptTokenCount": 10, "candidatesTokenCount": 5},
		})
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(out)
	}))
	t.Cleanup(fake.Close)
	s.textBaseURL = fake.URL
	code, _, raw := do(t, ts, "PUT",
		"/v1/admin/providers/text_generation/gemini_text/api-key", admin,
		map[string]any{"apiKey": "test-gemini-key-1234"}, nil)
	if code != 200 {
		t.Fatalf("set api key teks %d %s", code, raw)
	}

	mkConv := func(u payloadUser, idem string) string {
		t.Helper()
		code, conv, raw := do(t, ts, "POST", "/v1/conversations", u.access, map[string]any{
			"setup": map[string]any{"modeId": "roleplay", "scenarioId": "s-role-cafe",
				"difficulty": "A2", "correction": "balanced", "style": "guided",
				"accent": "American", "durationMinutes": 5}},
			map[string]string{"Idempotency-Key": idem})
		if code != 201 {
			t.Fatalf("create conversation %d %s", code, raw)
		}
		return conv["id"].(string)
	}
	alphaConv := mkConv(alpha, "payload-alpha-conv")
	betaConv := mkConv(beta, "payload-beta-conv")

	// Data pengguna lain yang tidak boleh pernah menyeberang.
	const betaMarker = "ZQX-BETA-SECRET-MESSAGE"
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO text_messages(id,conversation_id,speaker,text) VALUES($1,$2,'learner',$3)`,
		platform.NewUUID(), betaConv, betaMarker); err != nil {
		t.Fatal(err)
	}
	// Riwayat alpha melebihi pagu konteks: hanya 12 pesan terakhir
	// yang boleh ikut, pesan tertua harus tertinggal.
	base := time.Now().Add(time.Minute)
	for i := 1; i <= 15; i++ {
		speaker := "learner"
		if i%2 == 0 {
			speaker = "tutor"
		}
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO text_messages(id,conversation_id,speaker,text,created_at)
			 VALUES($1,$2,$3,$4,$5)`,
			platform.NewUUID(), alphaConv, speaker,
			fmt.Sprintf("ZQX-HISTORY-%02d", i), base.Add(time.Duration(i)*time.Second)); err != nil {
			t.Fatal(err)
		}
	}

	do(t, ts, "POST", "/v1/me/consents", alpha.access, map[string]any{
		"kind": "ai_processing", "granted": true, "policyVersion": aiPolicyVersion}, nil)
	const ownText = "ZQX-OWN-MESSAGE I practised speaking today."
	code, _, raw = do(t, ts, "POST", "/v1/conversations/"+alphaConv+"/messages",
		alpha.access, map[string]any{"text": ownText},
		map[string]string{"Idempotency-Key": "payload-msg-1"})
	if code != 200 {
		t.Fatalf("pesan tutor %d %s", code, raw)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(bodies) != 1 {
		t.Fatalf("provider dipanggil %d kali, want 1", len(bodies))
	}
	payload := bodies[0]
	// Kontrol positif: pesan sendiri + riwayat terbaru + level ikut.
	for _, want := range []string{ownText, "ZQX-HISTORY-15", "CEFR A2"} {
		if !strings.Contains(payload, want) {
			t.Fatalf("payload teks tidak memuat %q: %s", want, payload)
		}
	}
	// Pagu konteks: 12 riwayat + 1 pesan baru, yang tertua tertinggal.
	var parsed struct {
		Contents []json.RawMessage `json:"contents"`
	}
	if err := json.Unmarshal([]byte(payload), &parsed); err != nil {
		t.Fatal(err)
	}
	if len(parsed.Contents) != maxContextMsgs+1 {
		t.Fatalf("contents=%d, want %d (pagu riwayat %d + pesan baru)",
			len(parsed.Contents), maxContextMsgs+1, maxContextMsgs)
	}
	for _, old := range []string{"ZQX-HISTORY-01", "ZQX-HISTORY-02", "ZQX-HISTORY-03"} {
		if strings.Contains(payload, old) {
			t.Fatalf("payload teks memuat riwayat di luar pagu %q: %s", old, payload)
		}
	}
	assertNoPersonalData(t, "payload tutor teks", payload, alpha, beta)
	for _, marker := range []string{betaMarker, betaConv, alphaConv} {
		if strings.Contains(payload, marker) {
			t.Fatalf("payload tutor teks membocorkan %q: %s", marker, payload)
		}
	}
}
