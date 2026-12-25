package httpapi

// PF08 Voice live regression:
// S1 setup style/persona/accent were cosmetic chips (never sent, never
// in the tutor instruction); S2 Ready claimed "Leri is ready" without
// knowing provider availability; R results had no XP truth.

import (
	"strings"
	"testing"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/fakegemini"
)

func TestPF08SetupChoicesEnterInstruction(t *testing.T) {
	inst := tutorInstruction(voiceSetup{
		Difficulty: "B1", CorrectionStyle: "balanced",
		Style: "free-flow", VoicePersona: "Calm", Accent: "British",
	})
	for _, want := range []string{"calm", "British", "free-flow"} {
		if !strings.Contains(inst, want) {
			t.Fatalf("instruction missing %q: %s", want, inst)
		}
	}
	guided := tutorInstruction(voiceSetup{
		Difficulty: "A1", CorrectionStyle: "gentle",
		Style: "guided", VoicePersona: "Energetic", Accent: "Australian",
	})
	for _, want := range []string{"energetic", "Australian", "guided"} {
		if !strings.Contains(guided, want) {
			t.Fatalf("guided instruction missing %q: %s", want, guided)
		}
	}
}

func TestPF08AvailabilityAndSetupValidation(t *testing.T) {
	// No provider key configured: availability says so honestly.
	_, ts := reset(t)
	access, _, _ := register(t, ts, "pf08@example.com")
	code, body, raw := do(t, ts, "GET", "/v1/voice/availability", access, nil, nil)
	if code != 200 || body["available"] != false || body["reason"] != "not_configured" {
		t.Fatalf("availability unconfigured = %d %s", code, raw)
	}
	if strings.Contains(raw, "gemini") || strings.Contains(raw, "Kore") {
		t.Fatalf("availability leaks provider identity: %s", raw)
	}

	// Fake provider wired: available, and bogus setup choices refuse.
	_, ts2, _ := setupVoice(t, fakegemini.ModeNormal)
	access2, _, _ := register(t, ts2, "pf08b@example.com")
	grantConsent(t, ts2, access2)
	code, body, raw = do(t, ts2, "GET", "/v1/voice/availability", access2, nil, nil)
	if code != 200 || body["available"] != true {
		t.Fatalf("availability with fake provider = %d %s", code, raw)
	}
	for i, bad := range []map[string]any{
		{"style": "chaotic"},
		{"voicePersona": "Shouty"},
		{"accent": "Martian"},
	} {
		bad["requestedSeconds"] = 180
		code, _, raw = createSession(t, ts2, access2,
			"pf08-bad-"+string(rune('a'+i)), bad)
		_ = raw
		if code != 422 {
			t.Fatalf("bogus setup %v = %d want 422", bad, code)
		}
	}
	// Valid choices create a session; result carries xpEarned truth (0
	// before any >=60s session).
	code, body, raw = createSession(t, ts2, access2, "pf08-good", map[string]any{
		"requestedSeconds": 180, "style": "free-flow",
		"voicePersona": "Calm", "accent": "British",
		"modeId": "free-talk", "scenarioId": "s-free-day",
	})
	if code != 201 {
		t.Fatalf("create with setup choices = %d %s", code, raw)
	}
	sid := body["sessionId"].(string)
	code, body, raw = do(t, ts2, "GET", "/v1/voice/sessions/"+sid, access2, nil, nil)
	if code != 200 {
		t.Fatalf("get session = %d %s", code, raw)
	}
	if xp, ok := body["xpEarned"].(float64); !ok || xp != 0 {
		t.Fatalf("xpEarned = %v want 0", body["xpEarned"])
	}
}
