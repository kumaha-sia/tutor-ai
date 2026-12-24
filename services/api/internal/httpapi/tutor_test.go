package httpapi

import (
	"strings"
	"testing"
)

// Tutor catalogue: API-mode D1/D2/D4 read modes/scenarios before a voice
// session; without these endpoints VoiceReady is unreachable (screenshot
// QA 24 Dec 2026). Seed must serve the starter catalogue idempotently.
func TestTutorCatalog(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "tutor-catalog@example.com")

	code, body, raw := do(t, ts, "GET", "/v1/tutor/modes", access, nil, nil)
	if code != 200 {
		t.Fatalf("modes %d: %s", code, raw)
	}
	modes, _ := body["items"].([]any)
	if len(modes) != 6 {
		t.Fatalf("modes = %d, want 6: %s", len(modes), raw)
	}
	first, _ := modes[0].(map[string]any)
	if first["id"] != "free-talk" || first["defaultScenarioId"] != "s-free-day" || first["proOnly"] != false {
		t.Fatalf("first mode = %v", first)
	}

	code, body, raw = do(t, ts, "GET", "/v1/tutor/scenarios?modeId=free-talk", access, nil, nil)
	if code != 200 {
		t.Fatalf("scenarios %d: %s", code, raw)
	}
	scenarios, _ := body["items"].([]any)
	if len(scenarios) != 1 {
		t.Fatalf("free-talk scenarios = %d, want 1: %s", len(scenarios), raw)
	}
	sc, _ := scenarios[0].(map[string]any)
	if sc["id"] != "s-free-day" || sc["modeId"] != "free-talk" || sc["title"] == "" || sc["objective"] == "" {
		t.Fatalf("scenario = %v", sc)
	}
	if strings.Contains(raw, "systemPrompt") || strings.Contains(raw, "system prompt") {
		t.Fatalf("scenario payload leaks system prompt: %s", raw)
	}

	code, body, raw = do(t, ts, "GET", "/v1/tutor/scenarios/s-role-cafe", access, nil, nil)
	if code != 200 || body["id"] != "s-role-cafe" || body["tutorRole"] != "Barista" {
		t.Fatalf("get scenario %d: %s", code, raw)
	}
	code, _, _ = do(t, ts, "GET", "/v1/tutor/scenarios/tidak-ada", access, nil, nil)
	if code != 404 {
		t.Fatalf("missing scenario = %d, want 404", code)
	}
	code, _, _ = do(t, ts, "GET", "/v1/tutor/modes", "", nil, nil)
	if code != 401 {
		t.Fatalf("modes without token = %d, want 401", code)
	}
}
