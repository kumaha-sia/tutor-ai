package httpapi

import (
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/voiceprovider"
)

// Azure + Cartesia end-to-end through fake providers: admin enables +
// encrypted key, consent, quota/budget fence, idempotent replay,
// kill switch refusal. No real credentials.
func TestSpeechProvidersFakeEndToEnd(t *testing.T) {
	s, ts := reset(t)
	azure := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"RecognitionStatus":"Success","DisplayText":"Good morning.",
			"NBest":[{"Display":"Good morning.","AccuracyScore":91.5,"FluencyScore":88,
			"CompletenessScore":100,"ProsodyScore":87.8,"PronScore":90.1,
			"Words":[{"Word":"good","AccuracyScore":95,"ErrorType":"None"}]}]}`))
	}))
	defer azure.Close()
	cartesia := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(make([]byte, 4800))
	}))
	defer cartesia.Close()
	s.adapters.AddPronunciation(voiceprovider.NewAzure(azure.URL))
	s.adapters.AddTTS(voiceprovider.NewCartesia(cartesia.URL))

	access, _, _ := register(t, ts, "speech@example.com")
	admin := adminToken(t, ts)
	audio := base64.StdEncoding.EncodeToString(make([]byte, 32000))

	// Not configured yet (seed disabled, no key): honest 503.
	// Consent is checked before provider routing: without consent
	// the answer is the consent prompt, never a bare provider 503.
	code, body, raw := do(t, ts, "POST", "/v1/pronunciation/assess", access,
		map[string]any{"referenceText": "Good morning.", "audioBase64": audio}, nil)
	if code != 403 || errCode(body) != "CONSENT_REQUIRED" {
		t.Fatalf("tanpa consent harus 403 CONSENT_REQUIRED sebelum 503 provider, dapat %d %s", code, raw)
	}

	// Admin: keys + enable (+ Cartesia voice id).
	for _, p := range []struct{ cap, key string }{
		{"pronunciation_assessment", "azure_pronunciation"},
		{"tts_material", "cartesia_tts"},
	} {
		code, _, raw = do(t, ts, "PUT", "/v1/admin/providers/"+p.cap+"/"+p.key+"/api-key",
			admin, map[string]any{"apiKey": "fake-key-1234"}, nil)
		if code != 200 {
			t.Fatalf("set key %s %d %s", p.key, code, raw)
		}
		patch := map[string]any{"enabled": true}
		if p.key == "cartesia_tts" {
			patch["voice"] = "voice-123"
		}
		code, _, raw = do(t, ts, "PUT", "/v1/admin/providers/"+p.cap+"/"+p.key, admin, patch, nil)
		if code != 200 {
			t.Fatalf("enable %s %d %s", p.key, code, raw)
		}
	}
	// Admin readiness: adapter registered + ready now.
	_, _, raw = do(t, ts, "GET", "/v1/admin/providers", admin, nil, nil)
	if strings.Count(raw, `"adapterRegistered":true`) < 4 {
		t.Fatalf("adapterRegistered harus true untuk 4 provider: %s", raw)
	}

	// Consent gate first.
	code, body, _ = do(t, ts, "POST", "/v1/pronunciation/assess", access,
		map[string]any{"referenceText": "Good morning.", "audioBase64": audio}, nil)
	if code != 403 || errCode(body) != "CONSENT_REQUIRED" {
		t.Fatalf("tanpa consent harus 403 CONSENT_REQUIRED, dapat %d %v", code, body)
	}
	for _, kind := range []string{"ai_processing", "recording"} {
		code, _, raw = do(t, ts, "POST", "/v1/me/consents", access,
			map[string]any{"kind": kind, "granted": true}, nil)
		if code != 200 {
			t.Fatalf("consent %s %d %s", kind, code, raw)
		}
	}

	code, body, raw = do(t, ts, "POST", "/v1/pronunciation/assess", access,
		map[string]any{"referenceText": "Good morning.", "audioBase64": audio},
		map[string]string{"Idempotency-Key": "pron-1"})
	if code != 200 {
		t.Fatalf("assess %d %s", code, raw)
	}
	result := body["result"].(map[string]any)
	if result["pronScore"].(float64) != 90.1 {
		t.Fatalf("pronScore %v", result)
	}
	// Idempotent replay: same response, no second charge.
	code, body2, _ := do(t, ts, "POST", "/v1/pronunciation/assess", access,
		map[string]any{"referenceText": "Good morning.", "audioBase64": audio},
		map[string]string{"Idempotency-Key": "pron-1"})
	if code != 200 || body2["result"].(map[string]any)["pronScore"].(float64) != 90.1 {
		t.Fatalf("replay %d %v", code, body2)
	}
	var charges int
	if err := testPool.QueryRow(t.Context(),
		`SELECT COUNT(*) FROM ai_usage_events WHERE kind='pronunciation_assessment' AND status='completed'`).Scan(&charges); err != nil {
		t.Fatal(err)
	}
	if charges != 1 {
		t.Fatalf("replay menagih dua kali: %d", charges)
	}

	code, body, raw = do(t, ts, "POST", "/v1/tts/synthesize", access,
		map[string]any{"text": "Hello learner"}, nil)
	if code != 200 || body["audioBase64"] == "" {
		t.Fatalf("tts %d %s", code, raw)
	}

	// Kill switch: disable Azure -> honest 503 again.
	do(t, ts, "PUT", "/v1/admin/providers/pronunciation_assessment/azure_pronunciation",
		admin, map[string]any{"enabled": false}, nil)
	code, _, _ = do(t, ts, "POST", "/v1/pronunciation/assess", access,
		map[string]any{"referenceText": "Good morning.", "audioBase64": audio}, nil)
	if code != 503 {
		t.Fatalf("kill switch harus 503, dapat %d", code)
	}
}
