package httpapi

// Progress + plans + subscription, contract-04 shape computed from
// real server events (docs/bmad/20 gelombang 5/7.3): minutes and
// skills come from learning_activity_events, usage per feature from
// the quota ledger / ai_usage_events / assessment attempts — never
// duplicated or client-synthesised numbers.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
)

// streakDays counts consecutive activity days ending today or yesterday
// in the learner's timezone. Pure function, unit-tested at midnight
// boundaries in two timezones.
func streakDays(activity map[string]bool, now time.Time, loc *time.Location) int {
	day := now.In(loc)
	if !activity[day.Format("2006-01-02")] {
		day = day.AddDate(0, 0, -1)
		if !activity[day.Format("2006-01-02")] {
			return 0
		}
	}
	streak := 0
	for activity[day.Format("2006-01-02")] {
		streak++
		day = day.AddDate(0, 0, -1)
	}
	return streak
}

var allSkills = []string{"speaking", "listening", "reading", "writing", "vocabulary", "grammar", "pronunciation"}

// priceLabel formats amountMinor for display. IDR minor units are
// whole rupiah (no sen), grouped Indonesian-style: Rp49.000.
// Other currencies keep cents: $4.99.
func priceLabel(currency string, amountMinor int64) string {
	if currency == "IDR" {
		return "Rp" + groupThousands(amountMinor)
	}
	symbol := map[string]string{"USD": "$", "EUR": "€", "GBP": "£"}[currency]
	if symbol == "" {
		return fmt.Sprintf("%s %.2f", currency, float64(amountMinor)/100)
	}
	return fmt.Sprintf("%s%.2f", symbol, float64(amountMinor)/100)
}

func groupThousands(n int64) string {
	neg := n < 0
	if neg {
		n = -n
	}
	digits := fmt.Sprintf("%d", n)
	var out []byte
	for i, c := range []byte(digits) {
		if i > 0 && (len(digits)-i)%3 == 0 {
			out = append(out, '.')
		}
		out = append(out, c)
	}
	if neg {
		return "-" + string(out)
	}
	return string(out)
}

func (s *Server) getProgress(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	var xp int
	if err := s.pool.QueryRow(ctx, `SELECT COALESCE(SUM(delta),0) FROM xp_ledger WHERE user_id=$1`, userID).Scan(&xp); err != nil {
		s.fail(w, r, err)
		return
	}
	p, err := s.loadProfile(r, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	loc := time.UTC
	if p.Timezone != "" {
		if l, err := time.LoadLocation(p.Timezone); err == nil {
			loc = l
		}
	}
	// Aktivasi lazy: trial pengguna lama mulai pada ensure pertama,
	// streak freeze kemarin diterapkan saat streak dibaca.
	var freezeState map[string]any
	{
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		ent, err := ensureEntitlement(ctx, tx, userID, s.now())
		if err == nil {
			_, err = s.maybeApplyStreakFreeze(ctx, tx, userID, loc)
		}
		if err == nil {
			freezeState, err = s.streakFreezeJSON(ctx, tx, userID, ent.PlanSlug != "free", loc)
		}
		if err != nil {
			_ = tx.Rollback(ctx)
			s.fail(w, r, err)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	rows, err := s.pool.Query(ctx, `SELECT activity_date::text FROM daily_activity WHERE user_id=$1`, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	activity := map[string]bool{}
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		activity[d] = true
	}
	rows.Close()
	prows, err := s.pool.Query(ctx, `SELECT lesson_slug,state,best_score,attempts,current_step
		FROM lesson_progress WHERE user_id=$1 ORDER BY lesson_slug`, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	lessons := []map[string]any{}
	completedIDs := []string{}
	lessonStep := map[string]int{}
	var inProgress any
	for prows.Next() {
		var slug, state string
		var best, attempts, step int
		if err := prows.Scan(&slug, &state, &best, &attempts, &step); err != nil {
			prows.Close()
			s.fail(w, r, err)
			return
		}
		if state == "selesai" {
			completedIDs = append(completedIDs, slug)
		} else if inProgress == nil {
			inProgress = slug
		}
		if step > 0 {
			lessonStep[slug] = step
		}
		lessons = append(lessons, map[string]any{"lessonId": slug, "state": lessonStateEN(state),
			"bestScore": best, "attempts": attempts, "currentStep": step})
	}
	prows.Close()
	if err := prows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}

	// Activity-derived minutes/skills (real events only).
	nowLocal := s.now().In(loc)
	todayStart := time.Date(nowLocal.Year(), nowLocal.Month(), nowLocal.Day(), 0, 0, 0, 0, loc)
	weekStart := todayStart.AddDate(0, 0, -6)
	monthStart := time.Date(nowLocal.Year(), nowLocal.Month(), 1, 0, 0, 0, 0, loc)
	type event struct {
		kind     string
		duration int
		score    *int
		skill    string
		at       time.Time
	}
	// Only the visible windows are loaded row-by-row; all-time
	// figures come from SQL aggregates below (audit M-2).
	windowStart := weekStart.AddDate(0, 0, -7)
	if monthStart.Before(windowStart) {
		windowStart = monthStart
	}
	erows, err := s.pool.Query(ctx, `SELECT kind,duration_seconds,score_percent,skill,created_at
		FROM learning_activity_events WHERE user_id=$1 AND created_at>=$2 ORDER BY created_at`,
		userID, windowStart)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var events []event
	for erows.Next() {
		var e event
		if err := erows.Scan(&e.kind, &e.duration, &e.score, &e.skill, &e.at); err != nil {
			erows.Close()
			s.fail(w, r, err)
			return
		}
		events = append(events, e)
	}
	erows.Close()
	if err := erows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	// Voice minutes from settled sessions (also recorded as activity
	// when the session closes; count activity events to avoid doubles,
	// falling back to sessions for pre-activity history).
	minutesToday, speakingWeek, speakingPrevWeek := 0, 0, 0
	var speakingSeconds, scoreSum, scoreCount int
	_ = s.pool.QueryRow(ctx, `SELECT
		COALESCE(SUM(duration_seconds) FILTER (WHERE kind IN ('voice','conversation')),0),
		COALESCE(SUM(score_percent),0), COUNT(score_percent)
		FROM learning_activity_events WHERE user_id=$1`, userID).
		Scan(&speakingSeconds, &scoreSum, &scoreCount)
	sessionsThisWeek := 0
	weekly := make([]int, 7)
	weeklySpeaking := make([]int, 7)
	monthly := make([]int, 4)
	skillScores := map[string][]int{}
	skillWeekly := map[string][]int{}
	for _, e := range events {
		atLocal := e.at.In(loc)
		// Nearest minute, not always rounded up (audit M-12);
		// unknown duration (0) stays 0, never invented.
		mins := (e.duration + 30) / 60
		if !atLocal.Before(todayStart) {
			minutesToday += mins
		}
		if !atLocal.Before(weekStart) {
			dayIdx := int(atLocal.Sub(weekStart).Hours() / 24)
			if dayIdx >= 0 && dayIdx < 7 {
				weekly[dayIdx] += mins
			}
			sessionsThisWeek++
		}
		if !atLocal.Before(monthStart) {
			weekIdx := (atLocal.Day() - 1) / 7
			if weekIdx > 3 {
				weekIdx = 3
			}
			monthly[weekIdx] += mins
		}
		if e.kind == "voice" || e.kind == "conversation" {
			if !atLocal.Before(weekStart) {
				speakingWeek += e.duration
				// Speaking chart series: speaking minutes only, never
				// all learning minutes relabelled as speaking.
				dayIdx := int(atLocal.Sub(weekStart).Hours() / 24)
				if dayIdx >= 0 && dayIdx < 7 {
					weeklySpeaking[dayIdx] += (e.duration + 30) / 60
				}
			} else if !atLocal.Before(weekStart.AddDate(0, 0, -7)) {
				speakingPrevWeek += e.duration
			}
		}
		if e.score != nil && e.skill != "" {
			skillScores[e.skill] = append(skillScores[e.skill], *e.score)
		}
	}
	// PF12-S4: skill scores merge activity + assessment evidence in
	// chronological order (assessment scores used to append after
	// activity regardless of date, scrambling the trend), and from
	// all activity, not only the chart window.
	type scoredEvent struct {
		skill string
		score int
		at    time.Time
	}
	var scored []scoredEvent
	if srows, err := s.pool.Query(ctx, `SELECT skill,score_percent,created_at
		FROM learning_activity_events
		WHERE user_id=$1 AND score_percent IS NOT NULL AND skill<>''`, userID); err == nil {
		for srows.Next() {
			var se scoredEvent
			if err := srows.Scan(&se.skill, &se.score, &se.at); err == nil {
				scored = append(scored, se)
			}
		}
		srows.Close()
	}
	arows, err := s.pool.Query(ctx, `SELECT skill_scores,submitted_at FROM assessment_attempts
		WHERE user_id=$1 AND status='submitted' ORDER BY submitted_at`, userID)
	if err == nil {
		for arows.Next() {
			var raw []byte
			var at time.Time
			if err := arows.Scan(&raw, &at); err != nil {
				break
			}
			var scores map[string]int
			_ = json.Unmarshal(raw, &scores)
			for skill, score := range scores {
				scored = append(scored, scoredEvent{skill, score, at})
			}
		}
		arows.Close()
	}
	sort.SliceStable(scored, func(i, j int) bool { return scored[i].at.Before(scored[j].at) })
	skillScores = map[string][]int{}
	for _, se := range scored {
		skillScores[se.skill] = append(skillScores[se.skill], se.score)
	}
	// PF12-S1: unscored practice (e.g. a completed writing lesson)
	// is evidence of practice even without a score.
	skillActivity := map[string]int{}
	if erows2, err := s.pool.Query(ctx, `SELECT skill,COUNT(*) FROM learning_activity_events
		WHERE user_id=$1 AND skill<>'' GROUP BY skill`, userID); err == nil {
		for erows2.Next() {
			var skill string
			var n int
			if erows2.Scan(&skill, &n) == nil {
				skillActivity[skill] = n
			}
		}
		erows2.Close()
	}
	skillEvidence := map[string]int{}
	for skill, scores := range skillScores {
		skillEvidence[skill] = len(scores)
	}
	_ = skillWeekly
	skills := []map[string]any{}
	for _, skill := range allSkills {
		scores := skillScores[skill]
		score, trend := 0, []int{}
		evidence, nextStep := "", ""
		evidenceTotal := len(scores)
		lang := requestLang(r)
		if len(scores) > 0 {
			sum := 0
			for _, v := range scores {
				sum += v
			}
			score = sum / len(scores)
			start := 0
			if len(scores) > 4 {
				start = len(scores) - 4
			}
			trend = append(trend, scores[start:]...)
			if evidenceTotal == 1 {
				evidence = pick(lang, "Berdasarkan 1 aktivitas bernilai",
					"Based on 1 scored activity")
			} else {
				evidence = fmt.Sprintf(pick(lang,
					"Berdasarkan %d aktivitas bernilai",
					"Based on %d scored activities"), evidenceTotal)
			}
			if score < 55 {
				nextStep = pick(lang,
					"Latih "+skillLabel(lang, skill)+" lewat pelajaran atau cek keterampilan",
					"Practise "+skill+" with a lesson or skill check")
			} else {
				nextStep = pick(lang,
					"Terus tingkatkan "+skillLabel(lang, skill)+" dengan materi yang lebih sulit",
					"Keep building "+skill+" with harder material")
			}
		} else if n := skillActivity[skill]; n > 0 {
			if n == 1 {
				evidence = pick(lang,
					"Sudah berlatih 1 kali — belum ada bukti bernilai",
					"Practised 1 time — no scored evidence yet")
			} else {
				evidence = fmt.Sprintf(pick(lang,
					"Sudah berlatih %d kali — belum ada bukti bernilai",
					"Practised %d times — no scored evidence yet"), n)
			}
			nextStep = pick(lang,
				"Selesaikan pelajaran atau asesmen untuk mengukur "+skillLabel(lang, skill),
				"Complete a lesson or assessment to measure "+skill)
		} else {
			evidence = pick(lang, "Belum ada bukti bernilai", "No scored evidence yet")
			nextStep = pick(lang,
				"Selesaikan pelajaran atau asesmen untuk mengukur "+skillLabel(lang, skill),
				"Complete a lesson or assessment to measure "+skill)
		}
		skills = append(skills, map[string]any{
			"skill": skill, "score": score, "trend": trend,
			"evidence": evidence, "nextStep": nextStep,
			"evidenceCount": evidenceTotal,
		})
	}
	var wordsLearned, milestonesEarned int
	_ = s.pool.QueryRow(ctx, `SELECT
		(SELECT COUNT(*) FROM saved_vocabulary WHERE user_id=$1),
		(SELECT COUNT(*) FROM user_milestones WHERE user_id=$1)`, userID).
		Scan(&wordsLearned, &milestonesEarned)
	// xpGoal: next milestone XP target, else next 500 boundary.
	xpGoal := (xp/500 + 1) * 500
	var nextTarget *int
	_ = s.pool.QueryRow(ctx, `SELECT MIN(target) FROM milestones
		WHERE metric='xp' AND status='published' AND target>$1`, xp).Scan(&nextTarget)
	if nextTarget != nil {
		xpGoal = *nextTarget
	}
	growth := 0
	if speakingPrevWeek > 0 {
		growth = (speakingWeek - speakingPrevWeek) * 100 / speakingPrevWeek
	}
	avgScore := 0
	if scoreCount > 0 {
		avgScore = scoreSum / scoreCount
	}
	weeklyMinutes := []map[string]any{}
	for i := 0; i < 7; i++ {
		day := weekStart.AddDate(0, 0, i)
		weeklyMinutes = append(weeklyMinutes, map[string]any{
			"day": day.Format("Mon"), "minutes": weekly[i]})
	}
	weeklySpeakingMinutes := []map[string]any{}
	for i := 0; i < 7; i++ {
		day := weekStart.AddDate(0, 0, i)
		weeklySpeakingMinutes = append(weeklySpeakingMinutes, map[string]any{
			"day": day.Format("Mon"), "minutes": weeklySpeaking[i]})
	}
	monthlyMinutes := []map[string]any{}
	for i := 0; i < 4; i++ {
		// PF12-R3: last bucket folds days 22..month-end; label the
		// day ranges instead of pretending four equal weeks.
		monthlyMinutes = append(monthlyMinutes, map[string]any{
			"week":    []string{"1–7", "8–14", "15–21", "22–end"}[i],
			"minutes": monthly[i]})
	}
	today := nowLocal.Format("2006-01-02")
	// Freeze digabung hanya untuk hitungan streak; activeToday
	// tetap aktivitas nyata hari ini.
	streakActivity := map[string]bool{}
	for d := range activity {
		streakActivity[d] = true
	}
	if err := freezeDates(ctx, s.pool, userID, streakActivity); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"xp": xp, "xpGoal": xpGoal, "gems": milestonesEarned,
		"milestonesEarned":      milestonesEarned,
		"streakDays":            streakDays(streakActivity, s.now(), loc),
		"streakFreeze":          freezeState,
		"speakingMinutes":       speakingSeconds / 60,
		"speakingGrowthPercent": growth,
		"weeklySpeakingMinutes": weeklySpeakingMinutes,
		"sessionsThisWeek":      sessionsThisWeek,
		"wordsLearned":          wordsLearned, // legacy name; equals wordsSaved
		"wordsSaved":            wordsLearned,
		"avgScore":              avgScore,
		"minutesToday":          minutesToday,
		"weeklyMinutes":         weeklyMinutes,
		"monthlyMinutes":        monthlyMinutes,
		"completedLessonIds":    completedIDs,
		"inProgressLessonId":    inProgress,
		"lessonStep":            lessonStep,
		"skills":                skills,
		"lessonsCompleted":      len(completedIDs),
		"lessons":               lessons,
		"dailyTargetMinutes":    p.DailyTargetMinutes,
		"activeToday":           activity[today],
		"timezone":              p.Timezone,
		"estimatedLevel":        p.EstimatedLevel,
	})
}

func (s *Server) getSkillDetail(w http.ResponseWriter, r *http.Request) {
	skill := r.PathValue("skill")
	valid := false
	for _, sk := range allSkills {
		if sk == skill {
			valid = true
		}
	}
	if !valid {
		s.fail(w, r, errNotFound)
		return
	}
	userID := claims(r).Subject
	ctx := r.Context()
	// PF12-S4: merge activity + assessment scores chronologically.
	type scoredEvent struct {
		score int
		at    time.Time
	}
	var scored []scoredEvent
	rows, err := s.pool.Query(ctx, `SELECT score_percent,created_at FROM learning_activity_events
		WHERE user_id=$1 AND skill=$2 AND score_percent IS NOT NULL`, userID, skill)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for rows.Next() {
		var se scoredEvent
		if err := rows.Scan(&se.score, &se.at); err == nil {
			scored = append(scored, se)
		}
	}
	rows.Close()
	arows, err := s.pool.Query(ctx, `SELECT skill_scores,submitted_at FROM assessment_attempts
		WHERE user_id=$1 AND status='submitted'`, userID)
	if err == nil {
		for arows.Next() {
			var raw []byte
			var at time.Time
			if err := arows.Scan(&raw, &at); err != nil {
				break
			}
			var m map[string]int
			_ = json.Unmarshal(raw, &m)
			if v, ok := m[skill]; ok {
				scored = append(scored, scoredEvent{v, at})
			}
		}
		arows.Close()
	}
	sort.SliceStable(scored, func(i, j int) bool { return scored[i].at.Before(scored[j].at) })
	scores := []int{}
	for _, se := range scored {
		scores = append(scores, se.score)
	}
	score := 0
	if len(scores) > 0 {
		sum := 0
		for _, v := range scores {
			sum += v
		}
		score = sum / len(scores)
	}
	var activityCount int
	_ = s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM learning_activity_events
		WHERE user_id=$1 AND skill=$2`, userID, skill).Scan(&activityCount)
	lang := requestLang(r)
	evidence := pick(lang, "Belum ada bukti bernilai", "No scored evidence yet")
	nextStep := pick(lang,
		"Selesaikan pelajaran atau asesmen untuk mengukur "+skillLabel(lang, skill),
		"Complete a lesson or assessment to measure "+skill)
	if len(scores) == 1 {
		evidence = pick(lang, "Berdasarkan 1 aktivitas bernilai",
			"Based on 1 scored activity")
		nextStep = pick(lang, "Terus latih "+skillLabel(lang, skill),
			"Keep practising "+skill)
	} else if len(scores) > 1 {
		evidence = fmt.Sprintf(pick(lang, "Berdasarkan %d aktivitas bernilai",
			"Based on %d scored activities"), len(scores))
		nextStep = pick(lang, "Terus latih "+skillLabel(lang, skill),
			"Keep practising "+skill)
	} else if activityCount == 1 {
		evidence = pick(lang, "Sudah berlatih 1 kali — belum ada bukti bernilai",
			"Practised 1 time — no scored evidence yet")
	} else if activityCount > 1 {
		evidence = fmt.Sprintf(pick(lang,
			"Sudah berlatih %d kali — belum ada bukti bernilai",
			"Practised %d times — no scored evidence yet"), activityCount)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"skill": skill, "score": score, "trend": scores,
		"evidence": evidence, "nextStep": nextStep,
		"evidenceCount": len(scores),
	})
}

func (s *Server) listPlans(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT slug,name,voice_seconds,price_minor,currency,
		billing_interval,tagline,benefits,limits,recommended
		FROM plans ORDER BY price_minor,slug`)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var slug, name, currency, interval, tagline string
		var secs int
		var price int64
		var benefitsRaw, limitsRaw []byte
		var recommended bool
		if err := rows.Scan(&slug, &name, &secs, &price, &currency, &interval,
			&tagline, &benefitsRaw, &limitsRaw, &recommended); err != nil {
			s.fail(w, r, err)
			return
		}
		var benefits []string
		_ = json.Unmarshal(benefitsRaw, &benefits)
		if benefits == nil {
			benefits = []string{}
		}
		var limits []map[string]any
		_ = json.Unmarshal(limitsRaw, &limits)
		if limits == nil {
			limits = []map[string]any{}
		}
		items = append(items, map[string]any{
			"id": slug, "name": name, "tagline": tagline,
			"priceLabel":            priceLabel(currency, price),
			"voiceSecondsPerPeriod": secs, "amountMinor": price,
			"currency": currency, "interval": interval,
			"benefits": benefits, "limits": limits, "recommended": recommended,
		})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}

func billingSourceLabel(source, planSlug string) string {
	if planSlug == "free" {
		return "Free"
	}
	switch source {
	case "trial":
		return "Trial"
	case "manual_grant":
		return "Manual grant"
	case "app_store":
		return "App Store"
	case "google_play":
		return "Google Play"
	case "midtrans":
		return "Midtrans"
	default:
		return source
	}
}

func (s *Server) subscriptionJSON(ctx context.Context, tx pgx.Tx, userID string, ent *entitlement) (map[string]any, error) {
	lang, _ := ctx.Value(ctxLang).(string)
	if lang == "" {
		lang = langID
	}
	q, err := quotaOf(ctx, tx, ent.ID)
	if err != nil {
		return nil, err
	}
	premium := ent.PlanSlug != "free"
	msgLimit, writingLimit := textQuotaLimits(premium)
	var textToday, writingToday, assessmentsPeriod int
	err = tx.QueryRow(ctx, `SELECT
		(SELECT COUNT(*) FROM ai_usage_events WHERE user_id=$1 AND kind='text_message'
		 AND status IN ('pending','completed') AND created_at >= date_trunc('day', now())),
		(SELECT COUNT(*) FROM ai_usage_events WHERE user_id=$1 AND kind='writing_feedback'
		 AND status IN ('pending','completed') AND created_at >= date_trunc('day', now())),
		(SELECT COUNT(*) FROM assessment_attempts WHERE user_id=$1 AND status='submitted'
		 AND submitted_at >= $2)`, userID, ent.StartsAt).
		Scan(&textToday, &writingToday, &assessmentsPeriod)
	if err != nil {
		return nil, err
	}
	status := "free"
	if premium {
		status = "active"
		if ent.CancelledAt != nil {
			status = "cancelled"
		}
		if ent.isTrial() {
			// FE menggerbangi Premium dari planId!=='free'; status
			// 'trial' membedakan trial dari Premium berbayar.
			status = "trial"
		}
	}
	isTrial := ent.isTrial()
	var trialEndsAt any
	trialDaysLeft := 0
	if isTrial {
		trialEndsAt = iso(ent.EndsAt)
		if left := ent.EndsAt.Sub(s.now()); left > 0 {
			trialDaysLeft = int((left + 24*time.Hour - time.Second) / (24 * time.Hour))
		}
	}
	loc := userTimezoneTx(ctx, tx, userID)
	freezeState, err := s.streakFreezeJSON(ctx, tx, userID, premium, loc)
	if err != nil {
		return nil, err
	}
	// Honest renewal (audit 47 H6): only store-billed entitlements
	// auto-renew. A manual grant simply ends — renewalDate stays
	// null and accessUntil/autoRenew say so plainly.
	autoRenew := premium && ent.CancelledAt == nil &&
		(ent.Source == "app_store" || ent.Source == "google_play")
	var renewal, accessUntil any
	if autoRenew {
		renewal = ent.EndsAt.UTC().Format("2006-01-02")
	}
	if premium {
		accessUntil = iso(ent.EndsAt)
	}
	// PF13: annual usage is this month's settled seconds against the
	// monthly limit; the cumulative total would exceed the limit by
	// month two and contradict the advertised 300/month.
	settled := q.Settled
	if monthlyRefill(ent) {
		monthStart := time.Date(s.now().UTC().Year(), s.now().UTC().Month(), 1, 0, 0, 0, 0, time.UTC)
		if err := tx.QueryRow(ctx, `SELECT COALESCE(SUM(seconds),0) FROM quota_ledger
			WHERE entitlement_id=$1 AND kind='settle' AND created_at>=$2`,
			ent.ID, monthStart).Scan(&settled); err != nil {
			return nil, err
		}
	}
	voiceUsedMin := (settled + 59) / 60
	if settled == 0 {
		voiceUsedMin = 0
	}
	// QA29 S13: Free has no subscription period — the calendar
	// month is only the voice-quota window (usage.resetDate).
	// Presenting it as a plan period invented dates for everyone.
	var periodStart, periodEnd any
	if premium {
		periodStart, periodEnd = iso(ent.StartsAt), iso(ent.EndsAt)
	}
	// Invoice nyata dari payment_orders (gateway lokal).
	invoices := []any{}
	invRows, err := tx.Query(ctx, `SELECT id,plan_slug,status,amount_minor,payment_type,paid_at,created_at
		FROM payment_orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20`, userID)
	if err != nil {
		return nil, err
	}
	for invRows.Next() {
		var id, plan, status, paymentType string
		var amount int64
		var paidAt *time.Time
		var createdAt time.Time
		if err := invRows.Scan(&id, &plan, &status, &amount, &paymentType, &paidAt, &createdAt); err != nil {
			invRows.Close()
			return nil, err
		}
		invoices = append(invoices, paymentOrderJSON(id, plan, status, amount, "", paymentType, paidAt, &createdAt))
	}
	invRows.Close()
	if err := invRows.Err(); err != nil {
		return nil, err
	}
	invoicesNote := translate(lang, "Payments are processed on the web via Midtrans (QRIS, e-wallet, virtual account, card).")
	if len(invoices) == 0 {
		invoicesNote = translate(lang, "No invoices yet.")
	}
	out := map[string]any{
		"planId": ent.PlanSlug, "planName": ent.PlanName, "status": status,
		"isTrial": isTrial, "trialEndsAt": trialEndsAt, "trialDaysLeft": trialDaysLeft,
		"streakFreeze": freezeState,
		"source":       ent.Source, "billingSource": billingSourceLabel(ent.Source, ent.PlanSlug),
		"periodStart": periodStart, "periodEnd": periodEnd,
		"renewalDate": renewal, "autoRenew": autoRenew,
		"accessUntil": accessUntil,
		"resetDate":   voiceResetDate(ent, s.now()),
		"usage": map[string]any{
			// tutorMinutes* now carry the real text-tutor daily usage
			// (messages), no longer a copy of voice minutes.
			// Legacy field names: these count text messages, not minutes.
			"tutorMinutesUsed": textToday, "tutorMinutesLimit": msgLimit,
			"tutorMessagesUsed": textToday, "tutorMessagesLimit": msgLimit,
			"voiceMinutesUsed": voiceUsedMin, "voiceMinutesLimit": ent.PlanSecs / 60,
			"assessmentsUsed": assessmentsPeriod, "assessmentsLimit": 0,
			"assessmentsUnlimited": false, "assessmentsNote": translate(lang, "Placement: retake 14 days after submitting (abandoning never locks you out); skill checks any time."),
			"textMessagesUsedToday": textToday, "textMessagesLimitPerDay": msgLimit,
			"writingFeedbackUsedToday": writingToday, "writingFeedbackLimitPerDay": writingLimit,
			"voiceQuotaKind": ent.voiceQuotaKind(),
			"resetDate":      voiceResetDate(ent, s.now()),
		},
		"invoices":     invoices,
		"invoicesNote": invoicesNote,
		"quota": map[string]any{
			"limitSeconds": ent.PlanSecs, "grantedSeconds": q.Granted,
			"settledSeconds": q.Settled, "reservedSeconds": q.ReservedActive,
			"availableSeconds": q.Available,
		},
	}
	if ent.CancelledAt != nil {
		out["cancelledAt"] = iso(*ent.CancelledAt)
		out["accessUntil"] = iso(ent.EndsAt)
	}
	return out, nil
}

func (s *Server) getSubscription(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	ent, err := ensureEntitlement(ctx, tx, userID, s.now())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := s.maybeApplyStreakFreeze(ctx, tx, userID, userTimezoneTx(ctx, tx, userID)); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.expireStale(ctx, tx, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	out, err := s.subscriptionJSON(ctx, tx, userID, ent)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// cancelSubscription (gelombang 5.2): manual grants are marked
// cancelled with access until ends_at; store sources (future) return
// pending_store + manageUrl. No pretend store cancellation.
func (s *Server) cancelSubscription(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Reason string `json:"reason"`
	}
	if r.ContentLength > 0 && !decode(w, r, &req) {
		return
	}
	userID := claims(r).Subject
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	ent, err := ensureEntitlement(ctx, tx, userID, s.now())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if ent.PlanSlug == "free" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"No paid subscription to cancel", nil)
		return
	}
	if ent.isTrial() {
		// Trial tidak ditagih apa pun: tidak ada yang dibatalkan,
		// trial berakhir sendiri sesudah 7 hari.
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"The Premium trial cannot be cancelled because nothing is billed; it ends on its own after 7 days", nil)
		return
	}
	if ent.Source == "app_store" || ent.Source == "google_play" {
		_ = tx.Commit(ctx)
		writeJSON(w, http.StatusOK, map[string]any{
			"status": "pending_store", "manageUrl": nil, "planId": ent.PlanSlug,
			"note": translate(requestLang(r), "Cancel in the store subscription page; the final status comes from the store webhook."),
		})
		return
	}
	if ent.CancelledAt == nil {
		if _, err := tx.Exec(ctx, `UPDATE entitlements SET cancelled_at=now(),cancel_reason=$2
			WHERE id=$1`, ent.ID, req.Reason); err != nil {
			s.fail(w, r, err)
			return
		}
		_ = s.notify(ctx, tx, userID, "subscription", "Subscription cancelled",
			"Premium stays active until "+ent.EndsAt.UTC().Format("2006-01-02")+", then you return to Free.")
		_ = audit(ctx, tx, userID, "subscription.cancel", ent.ID,
			map[string]any{"planId": ent.PlanSlug, "reason": req.Reason})
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "cancelled", "accessUntil": iso(ent.EndsAt),
		"manageUrl": nil, "planId": ent.PlanSlug,
	})
}

func (s *Server) uncancelSubscription(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	ent, err := ensureEntitlement(ctx, tx, userID, s.now())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if ent.PlanSlug == "free" || ent.CancelledAt == nil {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"No cancelled subscription to resume", nil)
		return
	}
	if ent.Source == "app_store" || ent.Source == "google_play" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"Store subscriptions are resumed in the store", nil)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE entitlements SET cancelled_at=NULL,cancel_reason=''
		WHERE id=$1`, ent.ID); err != nil {
		s.fail(w, r, err)
		return
	}
	_ = s.notify(ctx, tx, userID, "subscription", "Subscription resumed",
		"Your Premium plan continues until "+ent.EndsAt.UTC().Format("2006-01-02")+".")
	_ = audit(ctx, tx, userID, "subscription.uncancel", ent.ID,
		map[string]any{"planId": ent.PlanSlug})
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "active", "accessUntil": iso(ent.EndsAt), "planId": ent.PlanSlug,
	})
}

// lessonStateEN (QA29 S14): internal DB state stays Indonesian;
// every API surface speaks English.
func lessonStateEN(state string) string {
	switch state {
	case "selesai":
		return "completed"
	case "sedang":
		return "in_progress"
	default:
		return state
	}
}
