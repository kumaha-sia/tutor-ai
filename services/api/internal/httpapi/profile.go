package httpapi

import (
	"net/http"
	"strings"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

type profile struct {
	DisplayName        string `json:"displayName"`
	Goal               string `json:"goal"`
	SelfLevel          string `json:"selfLevel"`
	DailyTargetMinutes int    `json:"dailyTargetMinutes"`
	Timezone           string `json:"timezone"`
	UILanguage         string `json:"uiLanguage"`
	OnboardingStatus   string `json:"onboardingStatus"`
}

func (s *Server) loadProfile(r *http.Request, userID string) (*profile, error) {
	var p profile
	err := s.pool.QueryRow(r.Context(), `SELECT display_name,goal,self_level,daily_target_minutes,
		timezone,ui_language,onboarding_status FROM learner_profiles WHERE user_id=$1`, userID).
		Scan(&p.DisplayName, &p.Goal, &p.SelfLevel, &p.DailyTargetMinutes, &p.Timezone, &p.UILanguage, &p.OnboardingStatus)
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

// profilePatch uses pointers so PATCH is truly partial: an absent field
// never clears the stored value (audit finding #16).
type profilePatch struct {
	Name               *string `json:"name"`
	DisplayName        *string `json:"displayName"`
	Goal               *string `json:"goal"`
	SelfLevel          *string `json:"selfLevel"`
	DailyTargetMinutes *int    `json:"dailyTargetMinutes"`
	Timezone           *string `json:"timezone"`
	UILanguage         *string `json:"uiLanguage"`
	Completed          *bool   `json:"completed"`
}

var validLevels = map[string]bool{"Pre-A1": true, "A1": true, "A2": true, "B1": true, "B2": true, "C1": true, "C2": true}

func validatePatch(p *profilePatch) string {
	if p.SelfLevel != nil && *p.SelfLevel != "" && !validLevels[*p.SelfLevel] {
		return "selfLevel harus level CEFR valid"
	}
	if p.DailyTargetMinutes != nil && (*p.DailyTargetMinutes < 1 || *p.DailyTargetMinutes > 600) {
		return "dailyTargetMinutes harus 1..600"
	}
	if p.Timezone != nil && *p.Timezone != "" {
		if _, err := time.LoadLocation(*p.Timezone); err != nil {
			return "timezone harus nama IANA valid"
		}
	}
	return ""
}

func (s *Server) applyPatch(w http.ResponseWriter, r *http.Request, onboarding bool) {
	var patch profilePatch
	if !decode(w, r, &patch) {
		return
	}
	if msg := validatePatch(&patch); msg != "" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", msg, nil)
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
	if err := tx.QueryRow(ctx, `SELECT display_name,goal,self_level,daily_target_minutes,timezone,ui_language,onboarding_status
		FROM learner_profiles WHERE user_id=$1 FOR UPDATE`, userID).
		Scan(&p.DisplayName, &p.Goal, &p.SelfLevel, &p.DailyTargetMinutes, &p.Timezone, &p.UILanguage, &p.OnboardingStatus); err != nil {
		s.fail(w, r, err)
		return
	}
	if patch.DisplayName != nil {
		p.DisplayName = strings.TrimSpace(*patch.DisplayName)
	}
	if patch.Goal != nil {
		p.Goal = *patch.Goal
	}
	if patch.SelfLevel != nil {
		p.SelfLevel = *patch.SelfLevel
	}
	if patch.DailyTargetMinutes != nil {
		p.DailyTargetMinutes = *patch.DailyTargetMinutes
	}
	if patch.Timezone != nil {
		p.Timezone = *patch.Timezone
	}
	if patch.UILanguage != nil {
		p.UILanguage = *patch.UILanguage
	}
	complete := p.DisplayName != "" && p.Goal != "" && p.SelfLevel != "" &&
		p.DailyTargetMinutes > 0 && p.Timezone != ""
	xpAwarded := 0
	if onboarding {
		switch {
		case complete:
			if p.OnboardingStatus != "selesai" {
				// +10 XP exactly once, enforced by xp_ledger unique key.
				tag, err := tx.Exec(ctx, `INSERT INTO xp_ledger(id,user_id,delta,reason,ref)
					VALUES($1,$2,10,'onboarding',$3) ON CONFLICT DO NOTHING`, platform.NewUUID(), userID, userID)
				if err != nil {
					s.fail(w, r, err)
					return
				}
				if tag.RowsAffected() == 1 {
					xpAwarded = 10
				}
			}
			p.OnboardingStatus = "selesai"
		case patch.Completed != nil && *patch.Completed:
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"onboarding belum lengkap: nama, tujuan, level, target harian, dan timezone wajib valid", nil)
			return
		case p.OnboardingStatus == "belum_mulai":
			p.OnboardingStatus = "sedang"
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE learner_profiles SET display_name=$2,goal=$3,self_level=$4,
		daily_target_minutes=$5,timezone=$6,ui_language=$7,onboarding_status=$8,updated_at=now()
		WHERE user_id=$1`, userID, p.DisplayName, p.Goal, p.SelfLevel, p.DailyTargetMinutes,
		p.Timezone, p.UILanguage, p.OnboardingStatus); err != nil {
		s.fail(w, r, err)
		return
	}
	if patch.Name != nil && strings.TrimSpace(*patch.Name) != "" {
		if _, err := tx.Exec(ctx, `UPDATE users SET name=$2 WHERE id=$1`, userID, strings.TrimSpace(*patch.Name)); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"profile": p, "onboardingStatus": p.OnboardingStatus, "xpAwarded": xpAwarded,
	})
}

func (s *Server) patchMe(w http.ResponseWriter, r *http.Request) { s.applyPatch(w, r, false) }

func (s *Server) getOnboarding(w http.ResponseWriter, r *http.Request) {
	p, err := s.loadProfile(r, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": p, "onboardingStatus": p.OnboardingStatus})
}

func (s *Server) putOnboarding(w http.ResponseWriter, r *http.Request) { s.applyPatch(w, r, true) }
