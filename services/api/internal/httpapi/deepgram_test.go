package httpapi

import (
	"context"
	"strings"
	"testing"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/store"
)

// Deepgram Voice Agent seed + routing integration (testing provider):
// seeded disabled at priority 3 with an honest admin label, never
// picked while disabled/keyless, and picked once admin enables it,
// sets its encrypted key, and raises its priority — same routing,
// budget, and kill-switch rules as Gemini/OpenAI.
func TestDeepgramSeedAndRouting(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "learner@example.com")
	if _, err := store.EnsureAdmin(context.Background(), testPool, testCfg,
		"admin@example.com", "admin-kuat-12345", "Admin"); err != nil {
		t.Fatal(err)
	}
	_, body, _ := do(t, ts, "POST", "/v1/auth/login", "",
		map[string]any{"email": "admin@example.com", "password": "admin-kuat-12345"}, nil)
	admin := body["accessToken"].(string)

	var enabled bool
	var priority int
	var model, voice string
	var cost int64
	err := testPool.QueryRow(context.Background(),
		`SELECT enabled,priority,model,voice,cost_per_minute_micro_usd
		 FROM provider_configs
		 WHERE capability='realtime_conversation' AND provider_key='deepgram_voice_agent'`).
		Scan(&enabled, &priority, &model, &voice, &cost)
	if err != nil {
		t.Fatal(err)
	}
	if enabled || priority != 3 || model != "open_ai/gpt-4o-mini" ||
		voice != "flux-kit-en" || cost != 75000 {
		t.Fatalf("seed salah: enabled=%v prio=%d model=%q voice=%q cost=%d",
			enabled, priority, model, voice, cost)
	}

	// Admin sees the adapter registered but not ready (disabled, no key).
	_, _, raw := do(t, ts, "GET", "/v1/admin/providers", admin, nil, nil)
	if !strings.Contains(raw, "deepgram_voice_agent") {
		t.Fatalf("deepgram tidak tampil di admin: %s", raw)
	}

	// Disabled seed is never picked: default routing stays Gemini.
	code, body, raw := do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"requestedSeconds": 60}, nil)
	if code != 201 || body["providerKey"] != "gemini_live" {
		t.Fatalf("routing default berubah: %d %s", code, raw)
	}
	do(t, ts, "POST", "/v1/voice/reservations/"+body["id"].(string)+"/settle",
		access, map[string]any{"usedSeconds": 60}, nil)

	// Enabled but keyless is still refused by routing.
	code, _, raw = do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/deepgram_voice_agent",
		admin, map[string]any{"enabled": true, "priority": 1}, nil)
	if code != 200 {
		t.Fatalf("enable deepgram ditolak admin: %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"requestedSeconds": 60}, nil)
	if code != 201 || body["providerKey"] != "gemini_live" {
		t.Fatalf("deepgram tanpa key terpilih: %d %s", code, raw)
	}
	do(t, ts, "POST", "/v1/voice/reservations/"+body["id"].(string)+"/settle",
		access, map[string]any{"usedSeconds": 60}, nil)

	// Key entered (encrypted, masked) -> priority 1 wins routing.
	code, body, raw = do(t, ts, "PUT",
		"/v1/admin/providers/realtime_conversation/deepgram_voice_agent/api-key",
		admin, map[string]any{"apiKey": "fake-deepgram-key-9999"}, nil)
	if code != 200 || strings.Contains(raw, "fake-deepgram-key-9999") {
		t.Fatalf("put key deepgram %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "POST", "/v1/voice/reservations", access,
		map[string]any{"requestedSeconds": 60}, nil)
	if code != 201 || body["providerKey"] != "deepgram_voice_agent" {
		t.Fatalf("deepgram prioritas 1 tidak terpilih: %d %s", code, raw)
	}
	resID := body["id"].(string)

	// Kill switch: disabling every realtime provider cuts the active
	// Deepgram reservation like any other.
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/deepgram_voice_agent",
		admin, map[string]any{"enabled": false}, nil)
	do(t, ts, "PUT", "/v1/admin/providers/realtime_conversation/gemini_live",
		admin, map[string]any{"enabled": false}, nil)
	var status string
	_ = testPool.QueryRow(context.Background(),
		`SELECT status FROM quota_reservations WHERE id=$1`, resID).Scan(&status)
	if status != "cutoff" {
		t.Fatalf("kill switch deepgram tidak cutoff: %s", status)
	}
}
