package httpapi

// Profile + onboarding, contract-04 shape (docs/bmad/20 gelombang
// 0.1/7.1): PATCH /me accepts {name, locale} and returns UserProfile;
// onboarding stores the full OnboardingAnswers (goals[], experience,
// interests, notification/microphone choices) so nothing is lost on
// restart. The legacy subset fields stay accepted for older clients.

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

type profile struct {
	DisplayName        string `json:"displayName"`
	Goal               string `json:"goal"`
	SelfLevel          string `json:"selfLevel"`
	DailyTargetMinutes int    `json:"dailyTargetMinutes"`
	Timezone           string `json:"timezone"`
	UILanguage         string `json:"uiLanguage"`
	OnboardingStatus   string `json:"onboardingStatus"`
	EstimatedLevel     string `json:"estimatedLevel"`
}

func (s *Server) loadProfile(r *http.Request, userID string) (*profile, error) {
	var p profile
	err := s.pool.QueryRow(r.Context(), `SELECT display_name,goal,self_level,daily_target_minutes,
		timezone,ui_language,onboarding_status,estimated_level FROM learner_profiles WHERE user_id=$1`, userID).
		Scan(&p.DisplayName, &p.Goal, &p.SelfLevel, &p.DailyTargetMinutes, &p.Timezone, &p.UILanguage, &p.OnboardingStatus, &p.EstimatedLevel)
	if err == nil && !onboardingGoalIDs[p.Goal] {
		p.Goal = "" // pre-allowlist junk is never re-served
	}
	return &p, err
}

func (s *Server) getMe(w http.ResponseWriter, r *http.Request) {
	user, err := s.userJSON(r.Context(), s.pool, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	p, err := s.loadProfile(r, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	user["profile"] = profileEN(*p)
	enabled, verified, err := s.mfaSessionState(r.Context(), claims(r).Subject, claims(r).SessionID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for k, v := range mfaFields(enabled, verified) {
		user[k] = v
	}
	writeJSON(w, http.StatusOK, user)
}

// profilePatch accepts both the contract shape and the legacy subset.
// Pointers keep PATCH truly partial.
type profilePatch struct {
	Name               *string `json:"name"`
	Locale             *string `json:"locale"`
	DisplayName        *string `json:"displayName"`
	Goal               *string `json:"goal"`
	SelfLevel          *string `json:"selfLevel"`
	DailyTargetMinutes *int    `json:"dailyTargetMinutes"`
	Timezone           *string `json:"timezone"`
	UILanguage         *string `json:"uiLanguage"`
	Completed          *bool   `json:"completed"`
	// Contract-04 OnboardingAnswers.
	Goals               *[]string `json:"goals"`
	Experience          *string   `json:"experience"`
	DailyMinutes        *int      `json:"dailyMinutes"`
	Interests           *[]string `json:"interests"`
	NotificationsChoice *string   `json:"notificationsChoice"`
	MicrophoneChoice    *string   `json:"microphoneChoice"`
}

var validLevels = map[string]bool{"Pre-A1": true, "A1": true, "A2": true, "B1": true, "B2": true, "C1": true, "C2": true}

// Onboarding goals/interests are a closed vocabulary (the same ids
// and labels the mobile onboarding offers): arbitrary strings are
// rejected server-side and duplicates are removed, so stored
// answers can never carry spam/injected entries.
var onboardingGoalIDs = map[string]bool{
	"daily": true, "work": true, "study": true,
	"travel": true, "exam": true, "fluency": true,
}

var onboardingInterests = map[string]bool{
	"Daily life": true, "Career": true, "Technology": true,
	"Travel": true, "Culture": true, "Study": true,
	"Hobbies": true, "Business": true, "Entertainment": true,
}

// dedupeAllowed keeps first occurrences of allowlisted items only;
// used to clean answers stored before the allowlist existed.
func dedupeAllowed(items []string, allowed map[string]bool) []string {
	out := []string{}
	seen := map[string]bool{}
	for _, item := range items {
		if allowed[item] && !seen[item] {
			seen[item] = true
			out = append(out, item)
		}
	}
	return out
}

var localeRe = regexp.MustCompile(`^[a-z]{2,3}(-[A-Z]{2})?$`)

// validLocale (QA29 S10): format alone accepted xx-YY. Only real
// language tags the product can serve are stored; extend
// deliberately when a language ships.
func validLocale(locale string) bool {
	if !localeRe.MatchString(locale) {
		return false
	}
	lang := locale
	if len(locale) > 3 {
		lang = locale[:2]
		switch locale[3:] {
		case "US", "GB", "ID", "AU", "CA", "SG", "MY", "NZ", "IE", "ZA", "IN", "PH":
		default:
			return false
		}
	}
	return lang == "en" || lang == "id"
}

// experienceToLevel maps onboarding experience answers to CEFR.
func experienceToLevel(exp string) string {
	if validLevels[exp] {
		return exp
	}
	switch exp {
	case "beginner", "unsure":
		return "A1"
	case "elementary":
		return "A2"
	case "intermediate":
		return "B1"
	case "upper":
		return "B2"
	case "advanced":
		return "C1"
	}
	return ""
}

func validatePatch(p *profilePatch) map[string]string {
	fields := map[string]string{}
	if p.Name != nil && !validDisplayName(*p.Name) {
		fields["name"] = "Enter your name (plain text, no < or >)"
	}
	if p.DisplayName != nil && !validDisplayName(*p.DisplayName) {
		fields["displayName"] = "Enter your name (plain text, no < or >)"
	}
	if p.Locale != nil && !validLocale(*p.Locale) {
		fields["locale"] = "Locale must look like id-ID or en"
	}
	if p.UILanguage != nil && *p.UILanguage != "" &&
		normalizeLang(*p.UILanguage) == "" {
		fields["uiLanguage"] = "Must be en or id"
	}
	if p.SelfLevel != nil && *p.SelfLevel != "" && !validLevels[*p.SelfLevel] {
		fields["selfLevel"] = "selfLevel must be a valid CEFR level"
	}
	if p.Experience != nil && *p.Experience != "" && experienceToLevel(*p.Experience) == "" {
		fields["experience"] = "Unknown experience level"
	}
	for _, v := range []*int{p.DailyTargetMinutes, p.DailyMinutes} {
		if v != nil && (*v < 1 || *v > 600) {
			fields["dailyMinutes"] = "Daily target must be 1-600 minutes"
		}
	}
	if p.Timezone != nil && *p.Timezone != "" {
		if _, err := time.LoadLocation(*p.Timezone); err != nil {
			fields["timezone"] = "Timezone must be a valid IANA name"
		}
	}
	if p.NotificationsChoice != nil && *p.NotificationsChoice != "" &&
		*p.NotificationsChoice != "enabled" && *p.NotificationsChoice != "later" {
		fields["notificationsChoice"] = "Must be enabled or later"
	}
	if p.MicrophoneChoice != nil && *p.MicrophoneChoice != "" &&
		*p.MicrophoneChoice != "allowed" && *p.MicrophoneChoice != "text-only" {
		fields["microphoneChoice"] = "Must be allowed or text-only"
	}
	if p.Goals != nil {
		if len(*p.Goals) > len(onboardingGoalIDs) {
			fields["goals"] = "Too many goals"
		}
		for _, item := range *p.Goals {
			if !onboardingGoalIDs[item] {
				fields["goals"] = "Unknown goal"
			}
		}
	}
	if p.Interests != nil {
		if len(*p.Interests) > len(onboardingInterests) {
			fields["interests"] = "Too many interests"
		}
		for _, item := range *p.Interests {
			if !onboardingInterests[item] {
				fields["interests"] = "Unknown interest"
			}
		}
	}
	if p.Goal != nil && *p.Goal != "" && !onboardingGoalIDs[*p.Goal] {
		fields["goal"] = "Unknown goal"
	}
	if p.Name != nil && utf8.RuneCountInString(*p.Name) > 100 {
		fields["name"] = "Name is too long"
	}
	if p.DisplayName != nil && utf8.RuneCountInString(*p.DisplayName) > 100 {
		fields["displayName"] = "Name is too long"
	}
	if p.Goal != nil && utf8.RuneCountInString(*p.Goal) > 80 {
		fields["goal"] = "Goal is too long"
	}
	return fields
}

// onboardingAnswers is the stored/returned contract shape.
type onboardingAnswers struct {
	Goals               []string `json:"goals"`
	Experience          string   `json:"experience"`
	DailyMinutes        int      `json:"dailyMinutes"`
	Interests           []string `json:"interests"`
	NotificationsChoice *string  `json:"notificationsChoice"`
	MicrophoneChoice    *string  `json:"microphoneChoice"`
	Completed           bool     `json:"completed"`
}

func (s *Server) applyPatch(w http.ResponseWriter, r *http.Request, onboarding bool) {
	var patch profilePatch
	if !decode(w, r, &patch) {
		return
	}
	if fields := validatePatch(&patch); len(fields) > 0 {
		// Legacy subset clients expect 422 for a bad timezone alone;
		// contract validation is 400+fields. Detail kept either way.
		err := validationErr(fields)
		if _, onlyTZ := fields["timezone"]; onlyTZ && len(fields) == 1 && patch.Goals == nil {
			err.status = http.StatusUnprocessableEntity
			err.code = "UNPROCESSABLE"
		}
		s.fail(w, r, err)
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
	var p profile
	var answersRaw []byte
	if err := tx.QueryRow(ctx, `SELECT display_name,goal,self_level,daily_target_minutes,timezone,ui_language,onboarding_status,estimated_level,answers
		FROM learner_profiles WHERE user_id=$1 FOR UPDATE`, userID).
		Scan(&p.DisplayName, &p.Goal, &p.SelfLevel, &p.DailyTargetMinutes, &p.Timezone, &p.UILanguage, &p.OnboardingStatus, &p.EstimatedLevel, &answersRaw); err != nil {
		s.fail(w, r, err)
		return
	}
	answers := onboardingAnswers{Goals: []string{}, Interests: []string{}}
	_ = json.Unmarshal(answersRaw, &answers)
	// Answers stored before the allowlist are cleaned on the way
	// through, never re-served or re-saved as-is.
	answers.Goals = dedupeAllowed(answers.Goals, onboardingGoalIDs)
	answers.Interests = dedupeAllowed(answers.Interests, onboardingInterests)
	if !onboardingGoalIDs[p.Goal] {
		p.Goal = ""
		if len(answers.Goals) > 0 {
			p.Goal = answers.Goals[0]
		}
	}
	if patch.DisplayName != nil {
		p.DisplayName = strings.TrimSpace(*patch.DisplayName)
	}
	if patch.Name != nil {
		p.DisplayName = strings.TrimSpace(*patch.Name)
	}
	if patch.Goal != nil {
		p.Goal = *patch.Goal
		if len(answers.Goals) == 0 && *patch.Goal != "" {
			answers.Goals = []string{*patch.Goal}
		}
	}
	if patch.Goals != nil {
		answers.Goals = dedupeAllowed(*patch.Goals, onboardingGoalIDs)
		if len(answers.Goals) > 0 {
			p.Goal = answers.Goals[0]
		} else {
			p.Goal = ""
		}
	}
	if patch.SelfLevel != nil {
		p.SelfLevel = *patch.SelfLevel
	}
	if patch.Experience != nil {
		answers.Experience = *patch.Experience
		// An explicit selfLevel in the same request wins over the
		// experience mapping (QA29 T2: C2 must not become C1).
		if patch.SelfLevel == nil {
			if lvl := experienceToLevel(*patch.Experience); lvl != "" {
				p.SelfLevel = lvl
			}
		}
	}
	// QA29 S14: experience stays what the learner answered; the
	// self-estimate lives in selfLevel, never copied over it.
	if patch.DailyTargetMinutes != nil {
		p.DailyTargetMinutes = *patch.DailyTargetMinutes
	}
	if patch.DailyMinutes != nil {
		p.DailyTargetMinutes = *patch.DailyMinutes
	}
	if p.DailyTargetMinutes > 0 {
		answers.DailyMinutes = p.DailyTargetMinutes
	}
	if patch.Interests != nil {
		answers.Interests = dedupeAllowed(*patch.Interests, onboardingInterests)
	}
	if patch.NotificationsChoice != nil {
		if *patch.NotificationsChoice == "" {
			answers.NotificationsChoice = nil
		} else {
			answers.NotificationsChoice = patch.NotificationsChoice
		}
	}
	if patch.MicrophoneChoice != nil {
		if *patch.MicrophoneChoice == "" {
			answers.MicrophoneChoice = nil
		} else {
			answers.MicrophoneChoice = patch.MicrophoneChoice
		}
	}
	if patch.Timezone != nil {
		p.Timezone = *patch.Timezone
	}
	if patch.UILanguage != nil {
		p.UILanguage = *patch.UILanguage
	}
	if p.SelfLevel != "" && validLevels[p.SelfLevel] && onboarding &&
		p.OnboardingStatus != "selesai" {
		// Self-reported level seeds the estimate only during first
		// onboarding, and never overrides a placement/periodic
		// assessment result (audit M-4).
		var assessed bool
		_ = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM assessment_attempts
			WHERE user_id=$1 AND status='submitted'
			AND type_slug IN ('placement','periodic-review'))`, userID).Scan(&assessed)
		if !assessed {
			p.EstimatedLevel = p.SelfLevel
		}
	}
	contractComplete := len(answers.Goals) > 0 && answers.Experience != "" && answers.DailyMinutes > 0
	legacyComplete := p.DisplayName != "" && p.Goal != "" && p.SelfLevel != "" &&
		p.DailyTargetMinutes > 0 && p.Timezone != ""
	complete := contractComplete || legacyComplete
	xpAwarded := 0
	if onboarding {
		switch {
		case complete && (patch.Completed == nil || *patch.Completed):
			if p.OnboardingStatus != "selesai" {
				awarded, err := awardXP(ctx, tx, userID, 10, "onboarding", userID)
				if err != nil {
					s.fail(w, r, err)
					return
				}
				xpAwarded = awarded
			}
			p.OnboardingStatus = "selesai"
		case patch.Completed != nil && *patch.Completed:
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"Onboarding is incomplete: goals, experience, and daily target must be valid", nil)
			return
		case p.OnboardingStatus == "belum_mulai":
			p.OnboardingStatus = "sedang"
		}
	}
	answers.Completed = p.OnboardingStatus == "selesai"
	answersJSON, _ := json.Marshal(answers)
	if _, err := tx.Exec(ctx, `UPDATE learner_profiles SET display_name=$2,goal=$3,self_level=$4,
		daily_target_minutes=$5,timezone=$6,ui_language=$7,onboarding_status=$8,
		estimated_level=$9,answers=$10,updated_at=now(),
		onboarding_completed_at=CASE WHEN $8='selesai'
			THEN COALESCE(onboarding_completed_at,$11)
			ELSE onboarding_completed_at END
		WHERE user_id=$1`, userID, p.DisplayName, p.Goal, p.SelfLevel, p.DailyTargetMinutes,
		p.Timezone, p.UILanguage, p.OnboardingStatus, p.EstimatedLevel, answersJSON, s.now()); err != nil {
		s.fail(w, r, err)
		return
	}
	if patch.Name != nil && strings.TrimSpace(*patch.Name) != "" {
		if _, err := tx.Exec(ctx, `UPDATE users SET name=$2 WHERE id=$1`, userID, strings.TrimSpace(*patch.Name)); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if patch.Locale != nil {
		if _, err := tx.Exec(ctx, `UPDATE users SET locale=$2 WHERE id=$1`, userID, *patch.Locale); err != nil {
			s.fail(w, r, err)
			return
		}
		// One stored UI-language preference, three surfaces
		// (docs/bmad/52): locale drives ui_language + appLanguage.
		if lang := normalizeLang(*patch.Locale); lang != "" {
			if _, err := tx.Exec(ctx, `UPDATE learner_profiles
				SET ui_language=$2 WHERE user_id=$1`, userID, lang); err != nil {
				s.fail(w, r, err)
				return
			}
			if err := syncAppLanguage(ctx, tx, userID, lang); err != nil {
				s.fail(w, r, err)
				return
			}
		}
	}
	if patch.UILanguage != nil {
		if lang := normalizeLang(*patch.UILanguage); lang != "" {
			locale := "en-US"
			if lang == "id" {
				locale = "id-ID"
			}
			if _, err := tx.Exec(ctx, `UPDATE users SET locale=$2 WHERE id=$1`,
				userID, locale); err != nil {
				s.fail(w, r, err)
				return
			}
			if err := syncAppLanguage(ctx, tx, userID, lang); err != nil {
				s.fail(w, r, err)
				return
			}
		}
	}
	if onboarding && xpAwarded > 0 {
		// QA29 R3: finishing onboarding today is activity today —
		// the streak must not read 0 for a learner active right now.
		loc := time.UTC
		if p.Timezone != "" {
			if l, err := time.LoadLocation(p.Timezone); err == nil {
				loc = l
			}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO daily_activity(user_id,activity_date)
			VALUES($1,$2) ON CONFLICT DO NOTHING`,
			userID, s.now().In(loc).Format("2006-01-02")); err != nil {
			s.fail(w, r, err)
			return
		}
		if err := s.evaluateMilestones(ctx, tx, userID); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	user, err := s.userJSON(ctx, tx, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	if onboarding {
		writeJSON(w, http.StatusOK, map[string]any{
			"goals": answers.Goals, "experience": answers.Experience,
			"dailyMinutes": answers.DailyMinutes, "interests": answers.Interests,
			"notificationsChoice": answers.NotificationsChoice,
			"microphoneChoice":    answers.MicrophoneChoice,
			"completed":           answers.Completed,
			"profile":             profileEN(p), "onboardingStatus": onboardingStatusEN(p.OnboardingStatus), "xpAwarded": xpAwarded,
		})
		return
	}
	user["profile"] = profileEN(p)
	user["onboardingStatus"] = onboardingStatusEN(p.OnboardingStatus)
	user["xpAwarded"] = xpAwarded
	writeJSON(w, http.StatusOK, user)
}

func (s *Server) patchMe(w http.ResponseWriter, r *http.Request) { s.applyPatch(w, r, false) }

func (s *Server) getOnboarding(w http.ResponseWriter, r *http.Request) {
	p, err := s.loadProfile(r, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var raw []byte
	if err := s.pool.QueryRow(r.Context(), `SELECT answers FROM learner_profiles WHERE user_id=$1`,
		claims(r).Subject).Scan(&raw); err != nil {
		s.fail(w, r, err)
		return
	}
	answers := onboardingAnswers{Goals: []string{}, Interests: []string{}, DailyMinutes: 10}
	_ = json.Unmarshal(raw, &answers)
	answers.Goals = dedupeAllowed(answers.Goals, onboardingGoalIDs)
	answers.Interests = dedupeAllowed(answers.Interests, onboardingInterests)
	if len(answers.Goals) == 0 && onboardingGoalIDs[p.Goal] {
		answers.Goals = []string{p.Goal}
	}
	// QA29 S14: do not present selfLevel as the experience answer.
	if p.DailyTargetMinutes > 0 {
		answers.DailyMinutes = p.DailyTargetMinutes
	}
	if answers.DailyMinutes == 0 {
		answers.DailyMinutes = 10 // display default only
	}
	if answers.Interests == nil {
		answers.Interests = []string{}
	}
	answers.Completed = p.OnboardingStatus == "selesai"
	writeJSON(w, http.StatusOK, map[string]any{
		"goals": answers.Goals, "experience": answers.Experience,
		"dailyMinutes": answers.DailyMinutes, "interests": answers.Interests,
		"notificationsChoice": answers.NotificationsChoice,
		"microphoneChoice":    answers.MicrophoneChoice,
		"completed":           answers.Completed,
		"profile":             profileEN(*p), "onboardingStatus": onboardingStatusEN(p.OnboardingStatus),
	})
}

func (s *Server) putOnboarding(w http.ResponseWriter, r *http.Request) { s.applyPatch(w, r, true) }

// profileEN returns a copy whose onboardingStatus is the English
// API value (QA29 S14); the DB row keeps the internal state.
func profileEN(p profile) profile {
	p.OnboardingStatus = onboardingStatusEN(p.OnboardingStatus)
	return p
}
