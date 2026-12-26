package httpapi

// QA32 putaran-2 regression tests (doc 32 -> 33):
// T1 abandon/expire before submit never locks the learner out;
// submitted results still cool down. S1 analytics/marketing
// consent is really recorded and reflected in preferences.

import (
	"strings"
	"testing"
)

func TestQA32AbandonAfterAnsweringNoCooldown(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa32-abandon@example.com")
	code, start, raw := do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "placement"}, nil)
	if code != 201 {
		t.Fatalf("start %d %s", code, raw)
	}
	attemptID := start["attemptId"].(string)
	questions := start["questions"].([]any)
	qid := questions[0].(map[string]any)["id"].(string)
	code, _, raw = do(t, ts, "PUT",
		"/v1/assessments/attempts/"+attemptID+"/answers/"+qid, access,
		map[string]any{"value": "0"}, nil)
	if code != 200 {
		t.Fatalf("save answer %d %s", code, raw)
	}
	code, body, raw := do(t, ts, "POST",
		"/v1/assessments/attempts/"+attemptID+"/abandon", access,
		map[string]any{}, nil)
	if code != 200 || body["cooldownApplied"] != false ||
		body["canRetakeImmediately"] != true {
		t.Fatalf("abandon = %d %v %s", code, body, raw)
	}
	// Types list must not advertise a cooldown after abandon.
	code, types, raw := do(t, ts, "GET", "/v1/assessments/types", access, nil, nil)
	if code != 200 {
		t.Fatalf("types %d %s", code, raw)
	}
	for _, item := range types["items"].([]any) {
		m := item.(map[string]any)
		if m["id"] == "placement" {
			if m["availableAt"] != nil {
				t.Fatalf("placement availableAt sesudah abandon = %v, want nil", m["availableAt"])
			}
			if !strings.Contains(m["retakePolicy"].(string), "Abandoning") {
				t.Fatalf("retakePolicy tidak menyatakan abandon bebas: %v", m["retakePolicy"])
			}
		}
	}
	// And a fresh attempt starts immediately.
	code, start2, raw := do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "placement"}, nil)
	if code != 201 {
		t.Fatalf("restart sesudah abandon = %d %s, want 201", code, raw)
	}
	// Submitting that attempt DOES start the 14-day cooldown.
	attempt2 := start2["attemptId"].(string)
	code, _, raw = do(t, ts, "POST",
		"/v1/assessments/attempts/"+attempt2+"/submit", access,
		map[string]any{}, nil)
	if code != 200 {
		t.Fatalf("submit %d %s", code, raw)
	}
	code, body, _ = do(t, ts, "POST", "/v1/assessments/attempts", access,
		map[string]any{"typeId": "placement"}, nil)
	if code != 409 || errCode(body) != "RETAKE_NOT_ALLOWED" {
		t.Fatalf("start sesudah submit = %d %v, want 409 cooldown", code, body)
	}
}

func TestQA32AnalyticsMarketingConsentRecorded(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa32-consent@example.com")
	for _, kind := range []string{"analytics", "marketing"} {
		code, body, raw := do(t, ts, "POST", "/v1/me/consents", access,
			map[string]any{"kind": kind, "granted": true}, nil)
		if code != 200 {
			t.Fatalf("consent %s = %d %s", kind, code, raw)
		}
		found := false
		for _, c := range body["consents"].([]any) {
			m := c.(map[string]any)
			if m["kind"] == kind && m["granted"] == true &&
				m["policyVersion"] == kind+"-v2" {
				found = true
			}
		}
		if !found {
			t.Fatalf("consent %s tidak tercatat dengan versi policy: %v", kind, body)
		}
	}
	// Preferences (bootstrap source) reflect the recorded consents.
	code, prefs, raw := do(t, ts, "GET", "/v1/me/preferences", access, nil, nil)
	if code != 200 {
		t.Fatalf("prefs %d %s", code, raw)
	}
	privacy := prefs["privacy"].(map[string]any)
	if privacy["analyticsConsent"] != true || privacy["marketingConsent"] != true {
		t.Fatalf("privacy prefs tidak mencerminkan consent: %v", privacy)
	}
	// Turning marketing off via preferences records a new consent
	// and preferences follow it.
	code, _, raw = do(t, ts, "PATCH", "/v1/me/preferences", access,
		map[string]any{"privacy": map[string]any{"marketingConsent": false}}, nil)
	if code != 200 {
		t.Fatalf("patch prefs %d %s", code, raw)
	}
	_, prefs, _ = do(t, ts, "GET", "/v1/me/preferences", access, nil, nil)
	privacy = prefs["privacy"].(map[string]any)
	if privacy["marketingConsent"] != false || privacy["analyticsConsent"] != true {
		t.Fatalf("privacy sesudah off = %v", privacy)
	}
	// Stale/unknown kinds and versions still refused honestly.
	code, _, _ = do(t, ts, "POST", "/v1/me/consents", access,
		map[string]any{"kind": "tracking", "granted": true}, nil)
	if code != 422 {
		t.Fatalf("kind tak dikenal = %d, want 422", code)
	}
	code, _, _ = do(t, ts, "POST", "/v1/me/consents", access,
		map[string]any{"kind": "analytics", "granted": true, "policyVersion": "1"}, nil)
	if code != 422 {
		t.Fatalf("policyVersion basi = %d, want 422", code)
	}
}
