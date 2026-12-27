package httpapi

// Regression tests QA29 batch B (server side): S1 vocab relevance,
// S2/S13 plan honesty, S9 locked side doors, S10 dirty data,
// S11 idempotency + change-password limit, S12 session labels +
// revoke-all, S14 API field honesty, R3 onboarding streak/history,
// R8 export manifest.

import (
	"strings"
	"testing"
)

func TestQA29BLockedSideDoorsAndVocab(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa29b-lock@example.com")
	// S9: bookmarking a locked lesson must not leak locked state.
	code, _, raw := do(t, ts, "PUT", "/v1/me/bookmarks/l-a1-food", access, map[string]any{}, nil)
	if code != 403 {
		t.Fatalf("bookmark locked lesson = %d %s, want 403", code, raw)
	}
	// S1: food lesson vocabulary preview is about food, not polite/suggest.
	code, body, raw := do(t, ts, "GET", "/v1/lessons/l-a1-food", access, nil, nil)
	if code != 200 {
		t.Fatalf("lesson %d %s", code, raw)
	}
	ids, _ := body["vocabularyIds"].([]any)
	joined := ""
	for _, id := range ids {
		joined += id.(string) + " "
	}
	if strings.Contains(joined, "v-polite") || strings.Contains(joined, "v-suggest") {
		t.Fatalf("food lesson vocab irrelevant: %s", joined)
	}
	if !strings.Contains(joined, "v-menu") {
		t.Fatalf("food lesson vocab = %s, want v-menu", joined)
	}
}

func TestQA29BPlanHonestyAndFreePeriod(t *testing.T) {
	_, ts := reset(t)
	access, _, planUserID := register(t, ts, "qa29b-plan@example.com")
	code, body, raw := do(t, ts, "GET", "/v1/plans", access, nil, nil)
	if code != 200 {
		t.Fatalf("plans %d %s", code, raw)
	}
	if strings.Contains(raw, "All courses") || strings.Contains(raw, "All types") {
		t.Fatalf("plan claims exceed catalog: %s", raw)
	}
	_ = body
	code, sub, raw := do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if code != 200 {
		t.Fatalf("subscription %d %s", code, raw)
	}
	// Akun baru: trial Premium 7 hari, periode nyata.
	if sub["status"] != "trial" || sub["periodStart"] == nil || sub["periodEnd"] == nil {
		t.Fatalf("trial period: status=%v %v .. %v", sub["status"], sub["periodStart"], sub["periodEnd"])
	}
	expireTrial(t, planUserID)
	code, sub, raw = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if code != 200 {
		t.Fatalf("subscription free %d %s", code, raw)
	}
	// S13: Free-once has no subscription period and no quota reset
	// (20 menit sekali, bukan bulanan).
	if sub["planId"] != "free" || sub["periodStart"] != nil || sub["periodEnd"] != nil {
		t.Fatalf("free period invented: plan=%v %v .. %v", sub["planId"], sub["periodStart"], sub["periodEnd"])
	}
	usage, _ := sub["usage"].(map[string]any)
	if usage["assessmentsUnlimited"] != false {
		t.Fatalf("assessmentsUnlimited = %v, want false (14-day cooldown)", usage["assessmentsUnlimited"])
	}
	if usage["resetDate"] != nil || usage["voiceQuotaKind"] != "one-time" {
		t.Fatalf("free-once resetDate=%v kind=%v, want null/one-time", usage["resetDate"], usage["voiceQuotaKind"])
	}
}

func TestQA29BDirtyDataRejected(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa29b-dirty@example.com")
	code, _, raw := do(t, ts, "PATCH", "/v1/me", access, map[string]any{"locale": "xx-YY"}, nil)
	if code != 400 {
		t.Fatalf("locale xx-YY = %d %s, want 400", code, raw)
	}
	code, _, raw = do(t, ts, "PATCH", "/v1/me", access,
		map[string]any{"name": "<img src=x onerror=alert(1)>"}, nil)
	if code != 400 {
		t.Fatalf("html name = %d %s, want 400", code, raw)
	}
	code, me, raw := do(t, ts, "PATCH", "/v1/me", access,
		map[string]any{"name": "Siti Rahayu", "locale": "id-ID"}, nil)
	if code != 200 || me["avatarInitials"] != "SR" {
		t.Fatalf("clean patch = %d %s initials=%v", code, raw, me["avatarInitials"])
	}
}

func TestQA29BIdempotencyAndChangePasswordLimit(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa29b-idem@example.com")
	// S11: identical support/report without a key dedupe to one row.
	var firstID any
	for i := 0; i < 3; i++ {
		code, body, raw := do(t, ts, "POST", "/v1/support/messages", access,
			map[string]any{"message": "help me please"}, nil)
		if code != 200 && code != 201 {
			t.Fatalf("support %d %s", code, raw)
		}
		if firstID == nil {
			firstID = body["id"]
		} else if body["id"] != firstID {
			t.Fatalf("support duplicate row: %v vs %v", body["id"], firstID)
		}
	}
	firstID = nil
	for i := 0; i < 3; i++ {
		code, body, raw := do(t, ts, "POST", "/v1/reports", access,
			map[string]any{"targetType": "content", "targetId": "msg-1", "reason": "spam"}, nil)
		if code != 200 && code != 201 {
			t.Fatalf("report %d %s", code, raw)
		}
		if firstID == nil {
			firstID = body["id"]
		} else if body["id"] != firstID {
			t.Fatalf("report duplicate row: %v vs %v", body["id"], firstID)
		}
	}
	// Wrong current password repeatedly must hit 429.
	limited := false
	for i := 0; i < 8; i++ {
		code, _, _ := do(t, ts, "POST", "/v1/auth/change-password", access,
			map[string]any{"currentPassword": "wrong-password", "newPassword": "new-password-123"}, nil)
		if code == 429 {
			limited = true
			break
		}
	}
	if !limited {
		t.Fatal("change-password wrong 8x never rate limited")
	}
}

func TestQA29BSessionsLabelAndRevokeAll(t *testing.T) {
	_, ts := reset(t)
	// Register without device fields but with a browser UA (S12).
	code, body, raw := do(t, ts, "POST", "/v1/auth/register", "", map[string]any{
		"name": "QA B", "email": "qa29b-sess@example.com", "password": "password-12345", "dateOfBirth": "2000-01-01",
	}, map[string]string{"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"})
	if code != 200 && code != 201 {
		t.Fatalf("register %d %s", code, raw)
	}
	access := body["accessToken"].(string)
	code, sessions, raw := do(t, ts, "GET", "/v1/auth/sessions", access, nil, nil)
	if code != 200 {
		t.Fatalf("sessions %d %s", code, raw)
	}
	if strings.Contains(raw, "LERIVO mobile") {
		t.Fatalf("session label invented: %s", raw)
	}
	if !strings.Contains(raw, "Chrome") || !strings.Contains(raw, "web") {
		t.Fatalf("session label should name browser+platform: %s", raw)
	}
	_ = sessions
	// Second session, then revoke-all-others.
	code, body2, raw := do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "qa29b-sess@example.com", "password": "password-12345",
		"deviceName": "Android app", "platform": "android",
	}, nil)
	if code != 200 {
		t.Fatalf("login %d %s", code, raw)
	}
	_ = body2
	code, out, raw := do(t, ts, "DELETE", "/v1/auth/sessions", access, nil, nil)
	if code != 200 || out["revoked"] == nil {
		t.Fatalf("revoke-all = %d %s", code, raw)
	}
	code, sessions, raw = do(t, ts, "GET", "/v1/auth/sessions", access, nil, nil)
	if code != 200 {
		t.Fatalf("sessions after revoke-all %d %s", code, raw)
	}
	if items, _ := sessions["items"].([]any); len(items) != 1 {
		t.Fatalf("sessions after revoke-all = %d, want 1 (current)", len(items))
	}
}

func TestQA29BFieldHonestyOnboardingHistoryExport(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "qa29b-fields@example.com")
	// S14: experience is not overwritten by selfLevel; status English.
	code, body, raw := do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"goals": []string{"work"}, "experience": "advanced", "selfLevel": "C2",
		"dailyMinutes": 20, "interests": []string{"Career"}, "completed": true,
	}, nil)
	if code != 200 {
		t.Fatalf("onboarding %d %s", code, raw)
	}
	if body["experience"] != "advanced" {
		t.Fatalf("experience = %v, want advanced (not C2)", body["experience"])
	}
	if body["onboardingStatus"] != "completed" {
		t.Fatalf("onboardingStatus = %v, want completed", body["onboardingStatus"])
	}
	// R3: onboarding day counts for streak; history carries the XP row.
	code, progress, raw := do(t, ts, "GET", "/v1/me/progress", access, nil, nil)
	if code != 200 {
		t.Fatalf("progress %d %s", code, raw)
	}
	if progress["streakDays"].(float64) < 1 {
		t.Fatalf("streakDays = %v after onboarding today, want >=1", progress["streakDays"])
	}
	code, _, raw = do(t, ts, "GET", "/v1/me/history", access, nil, nil)
	if code != 200 || !strings.Contains(raw, "Onboarding completed") {
		t.Fatalf("history missing onboarding row: %d %s", code, raw)
	}
	// S14: lesson start state is English.
	code, start, raw := do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/start", access,
		map[string]any{}, nil)
	if code != 200 || start["state"] != "in_progress" {
		t.Fatalf("lesson start = %d %s state=%v", code, raw, start["state"])
	}
	// S14: conversation carries planned duration before it ends.
	code, conv, raw := do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"modeId": "free-talk", "difficulty": "A1",
			"correction": "balanced", "durationMinutes": 5},
	}, nil)
	if code != 200 && code != 201 {
		t.Fatalf("conversation %d %s", code, raw)
	}
	if conv["plannedDurationMinutes"].(float64) != 5 {
		t.Fatalf("plannedDurationMinutes = %v, want 5", conv["plannedDurationMinutes"])
	}
	// R8: export response states contents + size.
	code, exp, raw := do(t, ts, "POST", "/v1/me/data-export", access,
		map[string]any{"password": "kata-sandi-kuat-1"}, nil)
	if code != 202 {
		t.Fatalf("export %d %s", code, raw)
	}
	if exp["sizeBytes"] == nil || exp["sizeBytes"].(float64) <= 0 {
		t.Fatalf("export sizeBytes missing: %s", raw)
	}
	contents, _ := exp["contents"].([]any)
	if len(contents) < 5 {
		t.Fatalf("export contents manifest missing: %s", raw)
	}
}
