package httpapi

// Regression tests for the learner+speech audit fixes:
// empty/partial lesson answers, onboarding allowlist, inter-level
// gating, per-provider kill switch, pronunciation/writing
// activity+XP, speech budget reaper capability, consent ordering
// and revocation, pronunciation phrase pagination.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/voiceprovider"
)

func countRows(t *testing.T, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := testPool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return n
}

// (1) Empty/partial answers: 422, no correctIndex, no evidence.
func TestEmptyPartialLessonAnswersRejected(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "empty-answers@example.com")

	for _, answers := range []any{
		[]map[string]any{},
		[]map[string]any{{"questionId": "q-greet-1", "value": "0"}},
	} {
		code, _, raw := do(t, ts, "POST", "/v1/me/lessons/l-a1-greetings/complete",
			access, map[string]any{"answers": answers, "durationSeconds": 60}, nil)
		if code != 422 {
			t.Fatalf("complete kosong/parsial = %d, want 422: %s", code, raw)
		}
		if strings.Contains(raw, "correctIndex") {
			t.Fatalf("complete kosong/parsial membocorkan kunci: %s", raw)
		}
	}
	// Legacy attempt submit has the same rule.
	code, body, raw := do(t, ts, "POST", "/v1/lessons/l-a1-greetings/attempts", access, nil, nil)
	if code != 201 {
		t.Fatalf("start attempt %d %s", code, raw)
	}
	attemptID := body["attemptId"].(string)
	code, _, raw = do(t, ts, "POST", "/v1/attempts/"+attemptID+"/submit",
		access, map[string]any{"answers": []map[string]any{}}, nil)
	if code != 422 || strings.Contains(raw, "correctIndex") {
		t.Fatalf("attempt submit kosong = %d, want 422 tanpa kunci: %s", code, raw)
	}
	if n := countRows(t, `SELECT COUNT(*) FROM attempts WHERE user_id=$1 AND status='scored'`, userID); n != 0 {
		t.Fatalf("attempts scored = %d, want 0", n)
	}
	if n := countRows(t, `SELECT COUNT(*) FROM learning_activity_events WHERE user_id=$1`, userID); n != 0 {
		t.Fatalf("activity evidence = %d, want 0", n)
	}
	if n := countRows(t, `SELECT COUNT(*) FROM xp_ledger WHERE user_id=$1`, userID); n != 0 {
		t.Fatalf("xp rows = %d, want 0", n)
	}
	// The attempt stays usable for a real full submission.
	full := []map[string]any{
		{"exerciseId": "q-greet-1", "selectedIndex": 0},
		{"exerciseId": "q-greet-2", "selectedIndex": 1},
		{"exerciseId": "q-greet-3", "selectedIndex": 0},
		{"exerciseId": "q-greet-4", "selectedIndex": 0},
		{"exerciseId": "q-greet-5", "selectedIndex": 1},
	}
	code, body, raw = do(t, ts, "POST", "/v1/attempts/"+attemptID+"/submit",
		access, map[string]any{"answers": full}, nil)
	if code != 200 || body["passed"] != true {
		t.Fatalf("attempt submit penuh %d %s", code, raw)
	}
}

// (2) Onboarding goals/interests: allowlist + dedupe server-side.
func TestOnboardingAllowlistDedupe(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "allowlist@example.com")

	code, _, raw := do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"goals": []string{"work", "<script>"}, "experience": "beginner",
		"dailyMinutes": 10, "interests": []string{"Career"},
	}, nil)
	if code != 400 {
		t.Fatalf("goal di luar allowlist = %d, want 400: %s", code, raw)
	}
	code, _, raw = do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"goals": []string{"work"}, "experience": "beginner",
		"dailyMinutes": 10, "interests": []string{"music"},
	}, nil)
	if code != 400 {
		t.Fatalf("interest di luar allowlist = %d, want 400: %s", code, raw)
	}
	code, body, raw := do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"goals":      []string{"work", "work", "travel", "work"},
		"experience": "beginner", "dailyMinutes": 10,
		"interests": []string{"Career", "Career", "Travel"},
		"completed": true,
	}, nil)
	if code != 200 {
		t.Fatalf("onboarding valid %d %s", code, raw)
	}
	if got := body["goals"].([]any); len(got) != 2 || got[0] != "work" || got[1] != "travel" {
		t.Fatalf("goals tidak dedupe: %v", got)
	}
	if got := body["interests"].([]any); len(got) != 2 {
		t.Fatalf("interests tidak dedupe: %v", got)
	}
	_, body, _ = do(t, ts, "GET", "/v1/me/onboarding", access, nil, nil)
	if got := body["goals"].([]any); len(got) != 2 {
		t.Fatalf("goals tersimpan tidak dedupe: %v", got)
	}
}

// (4) Inter-level gating: above estimated level locked until the
// previous level assessment passes; existing progress grandfathered;
// recommendations never include above-level lessons.
func TestInterLevelGating(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "gating@example.com")
	ctx := context.Background()
	// A B1 course + lesson beside the A1 seed.
	if _, err := testPool.Exec(ctx, `INSERT INTO courses(slug,version,title,level,description,
		outcome,level_from,level_to,topics,skills,icon,pro_only,prerequisites,status)
		VALUES('b1-course',1,'B1 Course','B1','desc','outcome','B1','B1','[]','[]','book-outline',false,'','published')`); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO modules(slug,version,course_slug,title,sort_order)
		VALUES('b1-mod',1,'b1-course','B1 module',1)`); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO lessons(slug,version,course_slug,module_slug,title,
		objective,level,sort_order,kind,skill,duration_minutes,xp_reward,vocabulary_ids,pro_only,status)
		VALUES('b1-lesson-1',1,'b1-course','b1-mod','B1 lesson','obj','B1',1,'grammar','grammar',5,20,'[]',false,'published')`); err != nil {
		t.Fatal(err)
	}
	// Estimated A1 (onboarding beginner).
	code, _, raw := do(t, ts, "PUT", "/v1/me/onboarding", access, map[string]any{
		"goals": []string{"daily"}, "experience": "beginner", "dailyMinutes": 10,
		"interests": []string{"Daily life"}, "completed": true,
	}, nil)
	if code != 200 {
		t.Fatalf("onboarding %d %s", code, raw)
	}
	// Catalog marks the B1 course level-locked with the unlock path.
	_, body, raw := do(t, ts, "GET", "/v1/courses?limit=100", access, nil, nil)
	var b1 map[string]any
	for _, item := range body["items"].([]any) {
		if item.(map[string]any)["id"] == "b1-course" {
			b1 = item.(map[string]any)
		}
	}
	if b1 == nil || b1["levelLocked"] != true || b1["requiredLevel"] != "B1" ||
		b1["unlockAssessmentTypeId"] != "level-a2" {
		t.Fatalf("katalog B1 tidak level-locked jujur: %s", raw)
	}
	// Lesson detail: locked, no blocks. Start: 403 LEVEL_LOCKED.
	_, body, raw = do(t, ts, "GET", "/v1/lessons/b1-lesson-1", access, nil, nil)
	if body["locked"] != true || body["levelLocked"] != true ||
		len(body["blocks"].([]any)) != 0 {
		t.Fatalf("lesson B1 harus terkunci tanpa blok: %s", raw)
	}
	code, body, raw = do(t, ts, "POST", "/v1/me/lessons/b1-lesson-1/start", access, nil, nil)
	if code != 403 || errCode(body) != "LEVEL_LOCKED" {
		t.Fatalf("start B1 = %d %s, want 403 LEVEL_LOCKED", code, raw)
	}
	// Recommendations exclude the B1 lesson.
	_, body, raw = do(t, ts, "GET", "/v1/me/adaptive", access, nil, nil)
	if strings.Contains(raw, "b1-lesson-1") {
		t.Fatalf("rekomendasi memuat lesson di atas level: %s", raw)
	}
	// Passing the A2 assessment unlocks B1 (chain), estimate stays A1.
	if _, err := testPool.Exec(ctx, `INSERT INTO assessment_types
		(slug,title,description,duration_minutes,skills,sort_order,status)
		VALUES('level-a2','A2 assessment','desc',10,'[]',11,'published')
		ON CONFLICT (slug) DO NOTHING`); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO assessment_attempts
		(id,user_id,type_slug,status,question_slugs,score_percent,submitted_at)
		VALUES($1,$2,'level-a2','submitted','[]',80,now())`,
		platform.NewUUID(), userID); err != nil {
		t.Fatal(err)
	}
	code, _, raw = do(t, ts, "POST", "/v1/me/lessons/b1-lesson-1/start", access, nil, nil)
	if code != 200 {
		t.Fatalf("start B1 sesudah lulus level-a2 = %d %s", code, raw)
	}
	// Grandfather: a fresh A1 learner with existing B1 progress
	// (started before gating) keeps the course open.
	access2, _, user2 := register(t, ts, "gating-grandfather@example.com")
	if _, err := testPool.Exec(ctx, `UPDATE learner_profiles SET estimated_level='A1' WHERE user_id=$1`, user2); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO lesson_progress(user_id,lesson_slug,state,started_at)
		VALUES($1,'b1-lesson-1','sedang',now())`, user2); err != nil {
		t.Fatal(err)
	}
	code, _, raw = do(t, ts, "POST", "/v1/me/lessons/b1-lesson-1/start", access2, nil, nil)
	if code != 200 {
		t.Fatalf("grandfather progress B1 harus tetap terbuka: %d %s", code, raw)
	}
	_, body, _ = do(t, ts, "GET", "/v1/courses/b1-course", access2, nil, nil)
	if body["levelLocked"] != false {
		t.Fatalf("course grandfather tidak boleh levelLocked: %v", body["levelLocked"])
	}
}

// (5) Per-provider kill switch cuts that provider's live + reserved
// sessions while another provider stays enabled.
func TestKillSwitchPerProvider(t *testing.T) {
	s, ts := reset(t)
	_, _, userID := register(t, ts, "killswitch@example.com")
	ctx := context.Background()

	// Registry: only the disabled provider's sessions are cut.
	cancelled := map[string]bool{}
	mk := func(id, provider string) {
		s.live.add(&liveSession{id: id, userID: userID, capability: voiceCapability,
			providerKey: provider,
			cancel:      func(error) { cancelled[id] = true }})
	}
	mk("s-gemini", "gemini_live")
	mk("s-openai", "openai_realtime_mini")
	if killed := s.live.killProvider(voiceCapability, "gemini_live"); killed != 1 ||
		!cancelled["s-gemini"] || cancelled["s-openai"] {
		t.Fatalf("killProvider memutus sesi yang salah: killed=%d cancelled=%v", killed, cancelled)
	}
	s.live.remove("s-gemini")
	s.live.remove("s-openai")

	// Reserved session of the disabled provider is reaped even
	// though openai_realtime_mini is enabled.
	if _, err := testPool.Exec(ctx, `UPDATE provider_configs SET enabled=true
		WHERE capability='realtime_conversation' AND provider_key='openai_realtime_mini'`); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `UPDATE provider_configs SET enabled=false
		WHERE capability='realtime_conversation' AND provider_key='gemini_live'`); err != nil {
		t.Fatal(err)
	}
	entID := platform.NewUUID()
	resID := platform.NewUUID()
	sessionID := platform.NewUUID()
	// Reuse the learner's real entitlement if present.
	if err := testPool.QueryRow(ctx, `SELECT id FROM entitlements WHERE user_id=$1 LIMIT 1`, userID).
		Scan(&entID); err != nil {
		// No entitlement yet: create session rows needs one; use the
		// quota engine via a consent + create attempt is overkill —
		// insert a minimal entitlement through ensureEntitlement tx.
		tx, err := testPool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		ent, err := ensureEntitlement(ctx, tx, userID, s.now())
		if err != nil {
			t.Fatal(err)
		}
		entID = ent.ID
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO quota_reservations
		(id,user_id,entitlement_id,capability,provider_key,reserved_seconds,est_cost_micro_usd,spend_date,heartbeat_at,expires_at,idempotency_key)
		VALUES($1,$2,$3,'realtime_conversation','gemini_live',60,1000,CURRENT_DATE,now(),now()+interval '5 minutes',$4)`,
		resID, userID, entID, "voice:kill-test"); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO voice_sessions
		(id,user_id,reservation_id,capability,provider_key,model,voice,prompt_template_version,setup,stream_token_hash,stream_token_expires_at,idempotency_key)
		VALUES($1,$2,$3,'realtime_conversation','gemini_live','m','Kore','v1','{}','\x00',now()+interval '5 minutes','kill-test')`,
		sessionID, userID, resID); err != nil {
		t.Fatal(err)
	}
	s.reapDisabledProviders(ctx)
	var status, reason string
	if err := testPool.QueryRow(ctx, `SELECT status,end_reason FROM voice_sessions WHERE id=$1`, sessionID).
		Scan(&status, &reason); err != nil {
		t.Fatal(err)
	}
	if status != "cutoff" || reason != "kill_switch" {
		t.Fatalf("reserved session provider mati = %s/%s, want cutoff/kill_switch", status, reason)
	}
	_ = ts
}

// (6)+(8) Pronunciation: consent before provider 503, activity +
// mastery evidence + XP once/day. Writing: activity + score + XP
// once/day.
func TestPronunciationWritingActivityXP(t *testing.T) {
	s, ts := reset(t)
	azure := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"RecognitionStatus":"Success","DisplayText":"Good morning.",
			"NBest":[{"Display":"Good morning.","AccuracyScore":91.5,"FluencyScore":88,
			"CompletenessScore":100,"ProsodyScore":87.8,"PronScore":90.1,
			"Words":[{"Word":"good","AccuracyScore":95,"ErrorType":"None"}]}]}`))
	}))
	defer azure.Close()
	s.adapters.AddPronunciation(voiceprovider.NewAzure(azure.URL))
	access, _, userID := register(t, ts, "practice@example.com")
	audio := base64.StdEncoding.EncodeToString(make([]byte, 32000))

	// No consent + provider not configured: consent prompt first.
	code, body, raw := do(t, ts, "POST", "/v1/pronunciation/assess", access,
		map[string]any{"referenceText": "Good morning.", "audioBase64": audio}, nil)
	if code != 403 || errCode(body) != "CONSENT_REQUIRED" {
		t.Fatalf("consent harus sebelum 503 provider: %d %s", code, raw)
	}
	// Consent text is accurate about speech and current-versioned.
	_, body, raw = do(t, ts, "GET", "/v1/me/consents", access, nil, nil)
	if !strings.Contains(raw, "pengucapan") || !strings.Contains(raw, recordingPolicyVersion) ||
		!strings.Contains(raw, aiPolicyVersion) {
		t.Fatalf("teks/versi consent tidak akurat: %s", raw)
	}
	for _, kind := range []string{"ai_processing", "recording"} {
		code, _, raw = do(t, ts, "POST", "/v1/me/consents", access,
			map[string]any{"kind": kind, "granted": true}, nil)
		if code != 200 {
			t.Fatalf("consent %s %d %s", kind, code, raw)
		}
	}
	// With consent but no provider: honest 503 now.
	code, _, raw = do(t, ts, "POST", "/v1/pronunciation/assess", access,
		map[string]any{"referenceText": "Good morning.", "audioBase64": audio}, nil)
	if code != 503 {
		t.Fatalf("sesudah consent tanpa provider harus 503: %d %s", code, raw)
	}
	admin := adminToken(t, ts)
	for _, p := range []struct{ cap, key string }{
		{"pronunciation_assessment", "azure_pronunciation"},
	} {
		do(t, ts, "PUT", "/v1/admin/providers/"+p.cap+"/"+p.key+"/api-key",
			admin, map[string]any{"apiKey": "fake-key-1234"}, nil)
		do(t, ts, "PUT", "/v1/admin/providers/"+p.cap+"/"+p.key,
			admin, map[string]any{"enabled": true}, nil)
	}
	code, body, raw = do(t, ts, "POST", "/v1/pronunciation/assess", access,
		map[string]any{"referenceText": "Good morning.", "audioBase64": audio},
		map[string]string{"Idempotency-Key": "pron-act-1"})
	if code != 200 || body["xpEarned"].(float64) != 5 {
		t.Fatalf("assess pertama harus +5 XP: %d %s", code, raw)
	}
	// Same phrase again today: no second XP, no duplicate evidence.
	code, body, raw = do(t, ts, "POST", "/v1/pronunciation/assess", access,
		map[string]any{"referenceText": "Good morning.", "audioBase64": audio},
		map[string]string{"Idempotency-Key": "pron-act-2"})
	if code != 200 || body["xpEarned"].(float64) != 0 {
		t.Fatalf("assess ulang hari sama tidak boleh XP lagi: %d %s", code, raw)
	}
	if n := countRows(t, `SELECT COUNT(*) FROM learning_activity_events
		WHERE user_id=$1 AND kind='pronunciation' AND skill='pronunciation' AND score_percent=90`, userID); n != 1 {
		t.Fatalf("evidence pronunciation = %d, want 1", n)
	}
	if n := countRows(t, `SELECT COUNT(*) FROM daily_activity WHERE user_id=$1`, userID); n != 1 {
		t.Fatalf("streak day rows = %d, want 1", n)
	}
	// Mastery sees the pronunciation evidence.
	_, body, raw = do(t, ts, "GET", "/v1/me/adaptive", access, nil, nil)
	found := false
	for _, m := range body["mastery"].([]any) {
		mm := m.(map[string]any)
		if mm["skill"] == "pronunciation" && mm["evidenceCount"].(float64) >= 1 &&
			mm["mastery"] != nil {
			found = true
		}
	}
	if !found {
		t.Fatalf("mastery pronunciation tidak ada evidence: %s", raw)
	}

	// Writing feedback with a rubric score.
	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		inner, _ := json.Marshal(map[string]any{
			"summary": "Clear writing.", "strengths": []string{"Good structure"},
			"suggestions": []string{"Vary sentence length"}, "score": 82,
		})
		raw, _ := json.Marshal(map[string]any{
			"candidates": []map[string]any{{"content": map[string]any{
				"parts": []map[string]any{{"text": string(inner)}}}}},
			"usageMetadata": map[string]any{"promptTokenCount": 10, "candidatesTokenCount": 5},
		})
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(raw)
	}))
	defer fake.Close()
	s.textBaseURL = fake.URL
	s.cfg.GeminiAPIKey = "test-gemini-key-1234"
	defer func() { s.cfg.GeminiAPIKey = "" }()
	text := "Yesterday I went to the market with my sister and we bought fresh vegetables for dinner together."
	code, body, raw = do(t, ts, "POST", "/v1/writing/feedback", access,
		map[string]any{"text": text, "prompt": "Write about yesterday."},
		map[string]string{"Idempotency-Key": "write-act-1"})
	if code != 200 || body["xpEarned"].(float64) != 5 || body["score"].(float64) != 82 {
		t.Fatalf("writing feedback harus score+5XP: %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "POST", "/v1/writing/feedback", access,
		map[string]any{"text": text + " It was a sunny day.", "prompt": "Write about yesterday."},
		map[string]string{"Idempotency-Key": "write-act-2"})
	if code != 200 || body["xpEarned"].(float64) != 0 {
		t.Fatalf("writing kedua hari sama tidak boleh XP lagi: %d %s", code, raw)
	}
	if n := countRows(t, `SELECT COUNT(*) FROM learning_activity_events
		WHERE user_id=$1 AND kind='writing' AND skill='writing' AND score_percent=82`, userID); n < 1 {
		t.Fatalf("evidence writing berskor = %d, want >=1", n)
	}
	if n := countRows(t, `SELECT COALESCE(SUM(delta),0) FROM xp_ledger
		WHERE user_id=$1 AND reason IN ('pronunciation_practice','writing_feedback')`, userID); n != 10 {
		t.Fatalf("XP practice total = %d, want 10 (5+5 sekali sehari)", n)
	}
}

// (7) Speech budget reaper releases to the origin capability.
func TestSpeechBudgetReaperCapability(t *testing.T) {
	s, ts := reset(t)
	_, _, userID := register(t, ts, "reaper@example.com")
	ctx := context.Background()
	today := s.now().UTC().Truncate(24 * time.Hour)
	for _, cap := range []string{pronCapability, textCapability} {
		if _, err := testPool.Exec(ctx, `INSERT INTO provider_daily_spend
			(spend_date,capability,provider_key,reserved_micro_usd)
			VALUES($1,$2,'prov-x',5000)`, today, cap); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO ai_usage_events
		(id,user_id,capability,provider_key,model,kind,status,reserved_micro_usd,spend_date,created_at)
		VALUES($1,$2,$3,'prov-x','m',$3,'pending',5000,$4,now()-interval '1 hour')`,
		platform.NewUUID(), userID, pronCapability, today); err != nil {
		t.Fatal(err)
	}
	s.reapTextReservations(ctx)
	var pronReserved, textReserved int64
	if err := testPool.QueryRow(ctx, `SELECT reserved_micro_usd FROM provider_daily_spend
		WHERE spend_date=$1 AND capability=$2 AND provider_key='prov-x'`, today, pronCapability).
		Scan(&pronReserved); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(ctx, `SELECT reserved_micro_usd FROM provider_daily_spend
		WHERE spend_date=$1 AND capability=$2 AND provider_key='prov-x'`, today, textCapability).
		Scan(&textReserved); err != nil {
		t.Fatal(err)
	}
	if pronReserved != 0 || textReserved != 5000 {
		t.Fatalf("reaper melepas ke capability salah: pron=%d text=%d, want 0/5000",
			pronReserved, textReserved)
	}
	_ = ts
}

// (8) Revoking recording consent cuts the live session.
func TestRecordingConsentRevokeKillsLive(t *testing.T) {
	s, ts := reset(t)
	access, _, userID := register(t, ts, "revoke@example.com")
	cancelled := false
	s.live.add(&liveSession{id: "live-1", userID: userID, capability: voiceCapability,
		providerKey: "gemini_live", cancel: func(error) { cancelled = true }})
	defer s.live.remove("live-1")
	code, _, raw := do(t, ts, "POST", "/v1/me/consents", access,
		map[string]any{"kind": "recording", "granted": true}, nil)
	if code != 200 || cancelled {
		t.Fatalf("grant tidak boleh memutus sesi: %d %s cancelled=%v", code, raw, cancelled)
	}
	code, _, raw = do(t, ts, "POST", "/v1/me/consents", access,
		map[string]any{"kind": "recording", "granted": false}, nil)
	if code != 200 || !cancelled {
		t.Fatalf("cabut recording consent harus memutus sesi aktif: %d %s cancelled=%v",
			code, raw, cancelled)
	}
}

// (3) Pronunciation phrases honour limit + cursor.
func TestPronunciationPhrasesLimit(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "phrases@example.com")
	ctx := context.Background()
	for i := 0; i < 5; i++ {
		if _, err := testPool.Exec(ctx, `INSERT INTO pronunciation_phrases
			(slug,phrase,focus,level,sort_order,status)
			VALUES($1,$2,'focus','A1',$3,'published')
			ON CONFLICT (slug) DO UPDATE SET status='published',sort_order=EXCLUDED.sort_order`,
			"p-test-"+string(rune('a'+i)), "Phrase "+string(rune('A'+i)), 900+i); err != nil {
			t.Fatal(err)
		}
	}
	_, body, raw := do(t, ts, "GET", "/v1/pronunciation/phrases?limit=2", access, nil, nil)
	items := body["items"].([]any)
	if len(items) != 2 || body["nextCursor"] == nil {
		t.Fatalf("limit=2 harus 2 item + nextCursor: %s", raw)
	}
	cursor := body["nextCursor"].(string)
	_, body, raw = do(t, ts, "GET",
		"/v1/pronunciation/phrases?limit=2&cursor="+cursor, access, nil, nil)
	if len(body["items"].([]any)) != 2 {
		t.Fatalf("halaman kedua harus 2 item: %s", raw)
	}
	code, _, _ := do(t, ts, "GET", "/v1/pronunciation/phrases?limit=0", access, nil, nil)
	if code != 400 {
		t.Fatalf("limit=0 harus 400, dapat %d", code)
	}
}
