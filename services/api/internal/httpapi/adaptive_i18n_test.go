package httpapi

// Adaptive engine + i18n (docs/bmad/52): unit tests for the pure
// mastery/SRS/recommendation/language functions and DB-backed
// integration tests through the real HTTP surface.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

func TestComputeMasteryRecency(t *testing.T) {
	now := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	if got := computeMastery(nil, now); got != nil {
		t.Fatalf("no evidence mastery = %v, want nil", *got)
	}
	// A recent 100 outweighs a 60-day-old 0 (half-life 30d:
	// weights 1 vs 0.25 -> 80).
	got := computeMastery([]skillEvidence{
		{score: 0, at: now.AddDate(0, 0, -60)},
		{score: 100, at: now},
	}, now)
	if got == nil || *got != 80 {
		t.Fatalf("recency mastery = %v, want 80", got)
	}
	// Same scores reversed in time must score lower.
	got = computeMastery([]skillEvidence{
		{score: 100, at: now.AddDate(0, 0, -60)},
		{score: 0, at: now},
	}, now)
	if got == nil || *got != 20 {
		t.Fatalf("stale-good mastery = %v, want 20", got)
	}
	if masteryStatus(nil) != "no_evidence" {
		t.Fatal("nil mastery status")
	}
	for score, want := range map[int]string{
		40: "emerging", 55: "developing", 75: "proficient", 90: "mastered",
	} {
		if s := masteryStatus(&score); s != want {
			t.Fatalf("status(%d)=%s want %s", score, s, want)
		}
	}
}

func TestNextReviewState(t *testing.T) {
	now := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	fresh := reviewState{easeFactor: 2.5}
	// First success intervals by grade.
	for grade, wantDays := range map[int]int{1: 1, 2: 2, 3: 4} {
		next := nextReviewState(fresh, grade, now)
		if next.intervalDays != wantDays || next.repetitions != 1 ||
			!next.dueAt.Equal(now.AddDate(0, 0, wantDays)) {
			t.Fatalf("grade %d first: %+v", grade, next)
		}
	}
	// Ease moves with grade and clamps.
	if e := nextReviewState(fresh, 1, now).easeFactor; e != 2.35 {
		t.Fatalf("hard ease %v", e)
	}
	if e := nextReviewState(fresh, 3, now).easeFactor; e != 2.65 {
		t.Fatalf("easy ease %v", e)
	}
	low := reviewState{easeFactor: 1.35, repetitions: 5, intervalDays: 30}
	if e := nextReviewState(low, 0, now).easeFactor; e != 1.3 {
		t.Fatalf("ease floor %v", e)
	}
	// Again: reset + lapse + 10-minute relearn.
	again := nextReviewState(low, 0, now)
	if again.repetitions != 0 || again.lapses != 1 || again.intervalDays != 0 ||
		!again.dueAt.Equal(now.Add(10*time.Minute)) {
		t.Fatalf("again: %+v", again)
	}
	// Mature good: interval grows by ease; late review earns the
	// elapsed days as base.
	last := now.AddDate(0, 0, -20)
	mature := reviewState{easeFactor: 2.5, repetitions: 3, intervalDays: 10,
		lastReviewedAt: &last}
	next := nextReviewState(mature, 2, now)
	if next.intervalDays != 50 { // max(10,20) * 2.5
		t.Fatalf("late good interval %d want 50", next.intervalDays)
	}
	// Interval always grows on success and caps at 365.
	huge := reviewState{easeFactor: 2.8, repetitions: 9, intervalDays: 300}
	if next := nextReviewState(huge, 3, now); next.intervalDays != 365 {
		t.Fatalf("cap %d", next.intervalDays)
	}
}

func TestAcceptLanguageAndTranslate(t *testing.T) {
	for header, want := range map[string]string{
		"":                        "",
		"id-ID,id;q=0.9,en;q=0.8": "id",
		"en-US,en;q=0.9":          "en",
		"fr-FR, en;q=0.5":         "en",
		"id;q=0, en;q=0.5":        "en",
		"en;q=0.4, id;q=0.9":      "id",
		"*":                       "",
		"in-ID":                   "id",
	} {
		if got := acceptLanguage(header); got != want {
			t.Fatalf("acceptLanguage(%q)=%q want %q", header, got, want)
		}
	}
	if got := translate("id", "Vocabulary not found"); got != "Kosakata tidak ditemukan" {
		t.Fatalf("translate id: %q", got)
	}
	if got := translate("en", "Vocabulary not found"); got != "Vocabulary not found" {
		t.Fatalf("translate en: %q", got)
	}
	// Unknown messages fall back to the English source, never blank.
	if got := translate("id", "Some brand new message"); got != "Some brand new message" {
		t.Fatalf("fallback: %q", got)
	}
	if got := translate("id", "Milestone reached: Word collector"); got != "Pencapaian diraih: Word collector" {
		t.Fatalf("pattern: %q", got)
	}
	if got := storedLang("en", "id", "id-ID"); got != "en" {
		t.Fatalf("storedLang precedence appLanguage: %q", got)
	}
	if got := storedLang("", "", "en-US"); got != "en" {
		t.Fatalf("storedLang locale: %q", got)
	}
}

func TestRecommendLessonsOrdering(t *testing.T) {
	mk := func(slug, course, skill, level string, order int, state string, locked, pro bool) pathLesson {
		return pathLesson{slug: slug, course: course, skill: skill, level: level,
			sortOrder: order, state: state, locked: locked, proOnly: pro, title: slug}
	}
	lessons := []pathLesson{
		mk("a1-1", "a1", "speaking", "A1", 1, "selesai", false, false),
		mk("a1-2", "a1", "grammar", "A1", 2, "", false, false),
		mk("a1-3", "a1", "listening", "A1", 3, "", true, false), // locked
		mk("b1-1", "b1", "speaking", "B1", 1, "", false, false),
		mk("b1-2", "b1", "grammar", "B1", 2, "", true, false), // locked
		mk("c1-1", "c1", "grammar", "C1", 1, "", false, true), // pro
	}
	weak := 40
	mastery := []skillMastery{
		{skill: "grammar", mastery: &weak},
		{skill: "speaking", mastery: nil},
	}
	recs := recommendLessons(lessons, mastery, "B1", levelRank["B1"], false, "en", 5)
	if len(recs) != 2 {
		t.Fatalf("recs %d: %v", len(recs), recs)
	}
	// Weak grammar at A1 (unlocked frontier) beats B1 speaking.
	// The C1 lesson is above the learner's level: never recommended.
	if recs[0]["lessonId"] != "a1-2" || recs[0]["reasonCode"] != "weak_skill_focus" {
		t.Fatalf("first rec: %v", recs[0])
	}
	for _, rec := range recs {
		if rec["lessonId"] == "c1-1" {
			t.Fatalf("above-level lesson recommended: %v", recs)
		}
	}
	// Resume beats everything.
	lessons[3].state = "sedang"
	recs = recommendLessons(lessons, mastery, "B1", levelRank["B1"], false, "id", 5)
	if recs[0]["lessonId"] != "b1-1" || recs[0]["reasonCode"] != "resume_in_progress" {
		t.Fatalf("resume rec: %v", recs[0])
	}
	if !strings.Contains(recs[0]["reason"].(string), "Lanjutkan") {
		t.Fatalf("id reason: %v", recs[0]["reason"])
	}
}

func TestAdaptiveAndI18nFlow(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "adaptif@example.com")
	ctx := context.Background()

	// Fresh learner: honest empty mastery, first lesson, ID default.
	code, body, raw := do(t, ts, "GET", "/v1/me/adaptive", access, nil, nil)
	if code != 200 {
		t.Fatalf("adaptive %d %s", code, raw)
	}
	if body["language"] != "id" || body["focusSkill"] != nil ||
		body["dueReviewCount"].(float64) != 0 || body["pathComplete"] != false {
		t.Fatalf("fresh adaptive: %s", raw)
	}
	mastery := body["mastery"].([]any)
	if len(mastery) != 7 {
		t.Fatalf("mastery skills %d", len(mastery))
	}
	for _, m := range mastery {
		mm := m.(map[string]any)
		if mm["mastery"] != nil || mm["status"] != "no_evidence" {
			t.Fatalf("fresh mastery must be null/no_evidence: %v", mm)
		}
	}
	rec := body["recommendedLesson"].(map[string]any)
	if rec["lessonId"] != "l-a1-greetings" || rec["locked"] != false {
		t.Fatalf("fresh recommendation: %v", rec)
	}

	// Welcome notification stored in the default language (id).
	code, body, raw = do(t, ts, "GET", "/v1/me/notifications", access, nil, nil)
	if code != 200 || !strings.Contains(raw, "Selamat datang di LERIVO") {
		t.Fatalf("welcome notification id: %d %s", code, raw)
	}

	// Error envelope defaults to Indonesian, code unchanged.
	code, body, _ = do(t, ts, "GET", "/v1/vocabulary/tidak-ada", access, nil, nil)
	if code != 404 || errCode(body) != "NOT_FOUND" ||
		body["error"].(map[string]any)["message"] != "Kosakata tidak ditemukan" {
		t.Fatalf("id error: %d %v", code, body)
	}

	// Save a word -> enrolled in SRS deck, due now.
	code, _, raw = do(t, ts, "PUT", "/v1/me/saved-vocabulary/v-polite", access, nil, nil)
	if code != 200 {
		t.Fatalf("save vocab %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "GET", "/v1/me/adaptive", access, nil, nil)
	if code != 200 || body["dueReviewCount"].(float64) != 1 {
		t.Fatalf("due after save: %d %s", code, raw)
	}
	due := body["dueReviews"].([]any)
	if len(due) != 1 || due[0].(map[string]any)["id"] != "v-polite" ||
		due[0].(map[string]any)["word"] != "polite" {
		t.Fatalf("dueReviews: %v", due)
	}
	deck := body["reviewDeck"].(map[string]any)
	if deck["total"].(float64) != 1 || deck["new"].(float64) != 1 {
		t.Fatalf("deck: %v", deck)
	}

	// Review good (2): interval 2d, no longer due, idempotent replay.
	hdr := map[string]string{"Idempotency-Key": "review-1"}
	code, body, raw = do(t, ts, "POST", "/v1/me/vocabulary-reviews/v-polite",
		access, map[string]any{"grade": 2}, hdr)
	if code != 200 || body["intervalDays"].(float64) != 2 ||
		body["repetitions"].(float64) != 1 ||
		body["dueReviewCount"].(float64) != 0 || body["replayed"] != false {
		t.Fatalf("review good: %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "POST", "/v1/me/vocabulary-reviews/v-polite",
		access, map[string]any{"grade": 2}, hdr)
	if code != 200 || body["replayed"] != true ||
		body["repetitions"].(float64) != 1 {
		t.Fatalf("review replay must not reschedule: %d %s", code, raw)
	}
	// Same key, different word -> conflict.
	code, body, _ = do(t, ts, "POST", "/v1/me/vocabulary-reviews/v-journey",
		access, map[string]any{"grade": 2}, hdr)
	if code != 409 || errCode(body) != "CONFLICT" {
		t.Fatalf("idem conflict: %d %v", code, body)
	}
	// Review again (0) without key: lapse + reset + due in 10 min.
	code, body, raw = do(t, ts, "POST", "/v1/me/vocabulary-reviews/v-polite",
		access, map[string]any{"grade": 0}, nil)
	if code != 200 || body["lapses"].(float64) != 1 ||
		body["repetitions"].(float64) != 0 ||
		body["intervalDays"].(float64) != 0 {
		t.Fatalf("review again: %d %s", code, raw)
	}
	// Invalid grade: localized field message.
	code, body, _ = do(t, ts, "POST", "/v1/me/vocabulary-reviews/v-polite",
		access, map[string]any{"grade": 9}, nil)
	if code != 400 ||
		body["error"].(map[string]any)["details"].(map[string]any)["fields"].(map[string]any)["grade"] !=
			"Nilai review harus bilangan bulat antara 0 dan 3" {
		t.Fatalf("grade validation id: %d %v", code, body)
	}
	// Word exists but not in deck vs unknown word.
	code, body, _ = do(t, ts, "POST", "/v1/me/vocabulary-reviews/v-journey",
		access, map[string]any{"grade": 2}, nil)
	if code != 404 ||
		body["error"].(map[string]any)["message"] != "Kosakata ini tidak ada di dek tersimpanmu" {
		t.Fatalf("not in deck: %d %v", code, body)
	}
	code, body, _ = do(t, ts, "POST", "/v1/me/vocabulary-reviews/v-ngawur",
		access, map[string]any{"grade": 2}, nil)
	if code != 404 ||
		body["error"].(map[string]any)["message"] != "Kosakata tidak ditemukan" {
		t.Fatalf("unknown word: %d %v", code, body)
	}

	// Real evidence: grammar lesson scores (weak), listening
	// assessment (strong). Mastery + focus must reflect them.
	now := time.Now()
	for i, score := range []int{40, 50} {
		if _, err := testPool.Exec(ctx, `INSERT INTO learning_activity_events
			(id,user_id,kind,ref,title,duration_seconds,score_percent,skill,xp,lesson_slug,created_at)
			VALUES($1,$2,'lesson',$3,'Lesson',300,$4,'grammar',0,'l-a1-greetings',$5)`,
			platform.NewUUID(), userID, fmt.Sprintf("ev-%d", i), score, now); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO assessment_attempts
		(id,user_id,type_slug,status,score_percent,skill_scores,submitted_at)
		VALUES($1,$2,'skill-check','submitted',80,'{"listening":80}',$3)`,
		platform.NewUUID(), userID, now); err != nil {
		t.Fatal(err)
	}
	// Complete the first lesson so the grammar frontier opens, and
	// set estimated level B1: weak-skill grammar still wins.
	if _, err := testPool.Exec(ctx, `INSERT INTO lesson_progress
		(user_id,lesson_slug,state,best_score,attempts,completed_at)
		VALUES($1,'l-a1-greetings','selesai',45,1,now())`, userID); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `UPDATE learner_profiles
		SET estimated_level='B1' WHERE user_id=$1`, userID); err != nil {
		t.Fatal(err)
	}
	code, body, raw = do(t, ts, "GET", "/v1/me/adaptive", access, nil, nil)
	if code != 200 {
		t.Fatalf("adaptive evidence %d %s", code, raw)
	}
	bySkill := map[string]map[string]any{}
	for _, m := range body["mastery"].([]any) {
		mm := m.(map[string]any)
		bySkill[mm["skill"].(string)] = mm
	}
	if g := bySkill["grammar"]; g["mastery"].(float64) != 45 ||
		g["status"] != "emerging" || g["evidenceCount"].(float64) != 2 {
		t.Fatalf("grammar mastery: %v", g)
	}
	if l := bySkill["listening"]; l["mastery"].(float64) != 80 ||
		l["evidenceBySource"].(map[string]any)["assessment"].(float64) != 1 {
		t.Fatalf("listening mastery: %v", l)
	}
	// Vocabulary mastery comes from the two review grades (75, 0).
	if v := bySkill["vocabulary"]; v["evidenceCount"].(float64) != 2 ||
		v["evidenceBySource"].(map[string]any)["review"].(float64) != 2 {
		t.Fatalf("vocabulary mastery evidence: %v", v)
	}
	// Focus = lowest mastery with evidence (vocabulary ~38 < grammar 45).
	if body["focusSkill"] != "vocabulary" {
		t.Fatalf("focusSkill: %v (%s)", body["focusSkill"], raw)
	}
	if body["estimatedLevel"] != "B1" || body["lessonsCompleted"].(float64) != 1 {
		t.Fatalf("adaptive meta: %s", raw)
	}

	// Switch stored preference to English via PATCH /me {locale}:
	// errors, adaptive language and synced surfaces follow.
	code, body, raw = do(t, ts, "PATCH", "/v1/me", access,
		map[string]any{"locale": "en-US"}, nil)
	if code != 200 || body["locale"] != "en-US" {
		t.Fatalf("patch locale: %d %s", code, raw)
	}
	code, body, _ = do(t, ts, "GET", "/v1/vocabulary/tidak-ada", access, nil, nil)
	if code != 404 ||
		body["error"].(map[string]any)["message"] != "Vocabulary not found" {
		t.Fatalf("en error after locale switch: %d %v", code, body)
	}
	code, body, raw = do(t, ts, "GET", "/v1/me/preferences", access, nil, nil)
	acc, _ := body["accessibility"].(map[string]any)
	if code != 200 || acc["appLanguage"] != "en" {
		t.Fatalf("appLanguage synced from locale: %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "GET", "/v1/me", access, nil, nil)
	if code != 200 ||
		body["profile"].(map[string]any)["uiLanguage"] != "en" {
		t.Fatalf("uiLanguage synced from locale: %d %s", code, raw)
	}
	// Stored preference beats Accept-Language.
	code, body, _ = do(t, ts, "GET", "/v1/vocabulary/tidak-ada", access, nil,
		map[string]string{"Accept-Language": "id"})
	if body["error"].(map[string]any)["message"] != "Vocabulary not found" {
		t.Fatalf("stored pref must beat header: %v", body)
	}
	// Switch back via preferences appLanguage: locale syncs too.
	code, _, raw = do(t, ts, "PATCH", "/v1/me/preferences", access,
		map[string]any{"accessibility": map[string]any{"appLanguage": "id"}}, nil)
	if code != 200 {
		t.Fatalf("patch appLanguage: %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "GET", "/v1/me", access, nil, nil)
	if code != 200 || body["locale"] != "id-ID" {
		t.Fatalf("locale synced from appLanguage: %d %s", code, raw)
	}
	code, body, _ = do(t, ts, "GET", "/v1/vocabulary/tidak-ada", access, nil, nil)
	if body["error"].(map[string]any)["message"] != "Kosakata tidak ditemukan" {
		t.Fatalf("id error after appLanguage switch: %v", body)
	}

	// Unauthenticated: Accept-Language decides, default id.
	code, body, _ = do(t, ts, "POST", "/v1/auth/login", "",
		map[string]any{"email": "adaptif@example.com", "password": "salah-salah-1"},
		map[string]string{"Accept-Language": "en-US,en;q=0.9"})
	if code != 401 || errCode(body) != "INVALID_CREDENTIALS" ||
		body["error"].(map[string]any)["message"] != "Email or password is incorrect" {
		t.Fatalf("login en: %d %v", code, body)
	}
	code, body, _ = do(t, ts, "POST", "/v1/auth/login", "",
		map[string]any{"email": "adaptif@example.com", "password": "salah-salah-1"}, nil)
	if body["error"].(map[string]any)["message"] != "Email atau kata sandi salah" {
		t.Fatalf("login default id: %v", body)
	}
	// Validation fields follow Accept-Language pre-auth (age gate).
	code, body, raw = do(t, ts, "POST", "/v1/auth/register", "",
		map[string]any{"name": "Bocah", "email": "bocah@example.com",
			"password": "kata-sandi-kuat-1", "dateOfBirth": "2020-01-01"},
		map[string]string{"Accept-Language": "id"})
	if code != 400 || !strings.Contains(raw, "16 tahun atau lebih") {
		t.Fatalf("age gate id: %d %s", code, raw)
	}

	// Unsaving removes the SRS schedule.
	code, _, raw = do(t, ts, "DELETE", "/v1/me/saved-vocabulary/v-polite", access, nil, nil)
	if code != 200 {
		t.Fatalf("unsave: %d %s", code, raw)
	}
	code, body, raw = do(t, ts, "GET", "/v1/me/adaptive", access, nil, nil)
	if body["reviewDeck"].(map[string]any)["total"].(float64) != 0 {
		t.Fatalf("deck after unsave: %s", raw)
	}
	// Unauthenticated adaptive is rejected.
	code, body, _ = do(t, ts, "GET", "/v1/me/adaptive", "", nil, nil)
	if code != 401 || errCode(body) != "UNAUTHENTICATED" {
		t.Fatalf("adaptive unauth: %d %v", code, body)
	}
}
