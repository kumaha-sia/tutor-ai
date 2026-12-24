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
	user["profile"] = p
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

var localeRe = regexp.MustCompile(`^[a-z]{2,3}(-[A-Z]{2})?$`)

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
	if p.Name != nil && strings.TrimSpace(*p.Name) == "" {
		fields["name"] = "nama tidak boleh kosong"
	}
	if p.Locale != nil && !localeRe.MatchString(*p.Locale) {
		fields["locale"] = "locale harus seperti id-ID atau en"
	}
	if p.SelfLevel != nil && *p.SelfLevel != "" && !validLevels[*p.SelfLevel] {
		fields["selfLevel"] = "selfLevel harus level CEFR valid"
	}
	if p.Experience != nil && *p.Experience != "" && experienceToLevel(*p.Experience) == "" {
		fields["experience"] = "experience tidak dikenal"
	}
	for _, v := range []*int{p.DailyTargetMinutes, p.DailyMinutes} {
		if v != nil && (*v < 1 || *v > 600) {
			fields["dailyMinutes"] = "target harian harus 1..600 menit"
		}
	}
	if p.Timezone != nil && *p.Timezone != "" {
		if _, err := time.LoadLocation(*p.Timezone); err != nil {
			fields["timezone"] = "timezone harus nama IANA valid"
		}
	}
	if p.NotificationsChoice != nil && *p.NotificationsChoice != "" &&
		*p.NotificationsChoice != "enabled" && *p.NotificationsChoice != "later" {
		fields["notificationsChoice"] = "harus enabled atau later"
	}
	if p.MicrophoneChoice != nil && *p.MicrophoneChoice != "" &&
		*p.MicrophoneChoice != "allowed" && *p.MicrophoneChoice != "text-only" {
		fields["microphoneChoice"] = "harus allowed atau text-only"
	}
	if p.Goals != nil && len(*p.Goals) > 20 {
		fields["goals"] = "terlalu banyak goals"
	}
	if p.Interests != nil && len(*p.Interests) > 50 {
		fields["interests"] = "terlalu banyak interests"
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
	if answers.Goals == nil {
		answers.Goals = []string{}
	}
	if answers.Interests == nil {
		answers.Interests = []string{}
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
		answers.Goals = *patch.Goals
		if len(answers.Goals) > 0 {
			p.Goal = answers.Goals[0]
		}
	}
	if patch.SelfLevel != nil {
		p.SelfLevel = *patch.SelfLevel
	}
	if patch.Experience != nil {
		answers.Experience = *patch.Experience
		if lvl := experienceToLevel(*patch.Experience); lvl != "" {
			p.SelfLevel = lvl
		}
	}
	if answers.Experience == "" && p.SelfLevel != "" {
		answers.Experience = p.SelfLevel
	}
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
		answers.Interests = *patch.Interests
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
	if p.SelfLevel != "" && validLevels[p.SelfLevel] && onboarding {
		p.EstimatedLevel = p.SelfLevel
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
				"onboarding belum lengkap: goals, experience, dan target harian wajib valid", nil)
			return
		case p.OnboardingStatus == "belum_mulai":
			p.OnboardingStatus = "sedang"
		}
	}
	answers.Completed = p.OnboardingStatus == "selesai"
	answersJSON, _ := json.Marshal(answers)
	if _, err := tx.Exec(ctx, `UPDATE learner_profiles SET display_name=$2,goal=$3,self_level=$4,
		daily_target_minutes=$5,timezone=$6,ui_language=$7,onboarding_status=$8,
		estimated_level=$9,answers=$10,updated_at=now()
		WHERE user_id=$1`, userID, p.DisplayName, p.Goal, p.SelfLevel, p.DailyTargetMinutes,
		p.Timezone, p.UILanguage, p.OnboardingStatus, p.EstimatedLevel, answersJSON); err != nil {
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
	}
	if onboarding && xpAwarded > 0 {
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
			"profile":             p, "onboardingStatus": p.OnboardingStatus, "xpAwarded": xpAwarded,
		})
		return
	}
	user["profile"] = p
	user["onboardingStatus"] = p.OnboardingStatus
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
	if len(answers.Goals) == 0 && p.Goal != "" {
		answers.Goals = []string{p.Goal}
	}
	if answers.Experience == "" {
		answers.Experience = p.SelfLevel
	}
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
		"profile":             p, "onboardingStatus": p.OnboardingStatus,
	})
}

func (s *Server) putOnboarding(w http.ResponseWriter, r *http.Request) { s.applyPatch(w, r, true) }
