package httpapi

import (
	"context"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

var emailRe = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)

type credentials struct {
	Name       string `json:"name"`
	Email      string `json:"email"`
	Password   string `json:"password"`
	DeviceName string `json:"deviceName"`
	// Platform is part of the contract 04 §3 login body; the mobile
	// client always sends it. It is folded into the stored device
	// label (no separate column in this slice).
	Platform string `json:"platform"`
}

func (c credentials) deviceLabel() string {
	name := strings.TrimSpace(c.DeviceName)
	platform := strings.TrimSpace(c.Platform)
	switch {
	case name != "" && platform != "":
		return name + " (" + platform + ")"
	case name != "":
		return name
	default:
		return platform
	}
}

// issueSession creates auth_session + first refresh token of a new family.
func (s *Server) issueSession(ctx context.Context, tx pgx.Tx, userID, role, device string) (map[string]any, error) {
	sessionID := platform.NewUUID()
	if _, err := tx.Exec(ctx, `INSERT INTO auth_sessions(id,user_id,device_name) VALUES($1,$2,$3)`,
		sessionID, userID, device); err != nil {
		return nil, err
	}
	refresh := platform.RandomToken("rt_")
	if _, err := tx.Exec(ctx, `INSERT INTO refresh_tokens(id,session_id,family_id,token_hash,expires_at)
		VALUES($1,$2,$3,$4,$5)`, platform.NewUUID(), sessionID, platform.NewUUID(),
		platform.HashToken(refresh), s.now().Add(s.cfg.RefreshTTL)); err != nil {
		return nil, err
	}
	access, exp := s.cfg.SignAccess(userID, sessionID, role, s.now())
	return map[string]any{
		"accessToken": access, "accessTokenExpiresAt": iso(exp),
		"refreshToken": refresh,
	}, nil
}

// userJSON is the contract-04 UserProfile shape: locale,
// avatarInitials, estimatedLevel and honest emailVerified /
// verificationRequired (required only when SMTP delivery is actually
// configured — docs/bmad/20 §5.1).
func (s *Server) userJSON(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string) (map[string]any, error) {
	var id, email, name, role, status, locale, estimated string
	var created time.Time
	var verifiedAt *time.Time
	err := q.QueryRow(ctx, `SELECT u.id,u.email,u.name,u.role,u.created_at,p.onboarding_status,
		u.locale,u.email_verified_at,p.estimated_level
		FROM users u JOIN learner_profiles p ON p.user_id=u.id WHERE u.id=$1`, userID).
		Scan(&id, &email, &name, &role, &created, &status, &locale, &verifiedAt, &estimated)
	if err != nil {
		return nil, err
	}
	verified := verifiedAt != nil
	return map[string]any{
		"id": id, "email": email, "name": name, "role": role,
		"avatarInitials":       avatarInitials(name),
		"locale":               locale,
		"estimatedLevel":       estimated,
		"emailVerified":        verified,
		"verificationRequired": s.emailConfigured() && !verified,
		"joinedAt":             created.UTC().Format("2006-01-02"),
		"onboardingStatus":     status, "onboardingCompleted": status == "selesai",
	}, nil
}

func avatarInitials(name string) string {
	parts := strings.Fields(name)
	out := ""
	for i, p := range parts {
		if i >= 2 {
			break
		}
		for _, r := range p {
			out += strings.ToUpper(string(r))
			break
		}
	}
	if out == "" {
		return "—"
	}
	return out
}

func (s *Server) register(w http.ResponseWriter, r *http.Request) {
	var req credentials
	if !decode(w, r, &req) {
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if !s.rateLimitAuth(w, r, req.Email) {
		return
	}
	fields := map[string]string{}
	if strings.TrimSpace(req.Name) == "" {
		fields["name"] = "Name is required"
	}
	if utf8.RuneCountInString(req.Name) > 100 {
		fields["name"] = "Name is too long"
	}
	if utf8.RuneCountInString(req.DeviceName) > 100 || utf8.RuneCountInString(req.Platform) > 50 {
		fields["deviceName"] = "Device name is too long"
	}
	if !emailRe.MatchString(req.Email) {
		fields["email"] = "Enter a valid email address"
	}
	if len(req.Password) < 10 {
		fields["password"] = "Password must be at least 10 characters"
	}
	if len(fields) > 0 {
		s.fail(w, r, validationErr(fields))
		return
	}
	hash, err := s.cfg.HashPassword(req.Password)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	userID := platform.NewUUID()
	if _, err := tx.Exec(ctx, `INSERT INTO users(id,email,password_hash,name) VALUES($1,$2,$3,$4)`,
		userID, req.Email, hash, strings.TrimSpace(req.Name)); err != nil {
		if strings.Contains(err.Error(), "users_email_key") {
			writeErr(w, r, http.StatusConflict, "CONFLICT", "An account with this email already exists", nil)
			return
		}
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO learner_profiles(user_id,display_name) VALUES($1,$2)`,
		userID, strings.TrimSpace(req.Name)); err != nil {
		s.fail(w, r, err)
		return
	}
	// Profile + free entitlement + quota grant in the same transaction.
	if _, err := ensureEntitlement(ctx, tx, userID, s.now()); err != nil {
		s.fail(w, r, err)
		return
	}
	sess, err := s.issueSession(ctx, tx, userID, "learner", req.deviceLabel())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// First real notification producer: welcome inbox message.
	if err := notify(ctx, tx, userID, "product", "Welcome to LERIVO",
		"Your account is ready. Finish onboarding and take your first lesson."); err != nil {
		s.fail(w, r, err)
		return
	}
	// Verification code only when delivery is really configured;
	// otherwise the account is not gated and nothing claims a send.
	if s.emailConfigured() {
		if _, err := s.issueAuthCode(ctx, tx, userID, req.Email, "verify"); err != nil {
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
	sess["user"] = user
	sess["onboardingCompleted"] = user["onboardingCompleted"]
	sess["emailVerified"] = user["emailVerified"]
	sess["verificationRequired"] = user["verificationRequired"]
	s.triggerOutbox() // verification email, when delivery configured
	writeJSON(w, http.StatusCreated, sess)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var req credentials
	if !decode(w, r, &req) {
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if !s.rateLimitAuth(w, r, req.Email) {
		return
	}
	ctx := r.Context()
	var userID, hash, role string
	err := s.pool.QueryRow(ctx, `SELECT id,password_hash,role FROM users WHERE email=$1`, req.Email).
		Scan(&userID, &hash, &role)
	// Same error + dummy verify for unknown email vs wrong password.
	if err != nil {
		_ = platform.VerifyPassword(req.Password, dummyHash(s))
		writeErr(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS", "Email or password is incorrect", nil)
		return
	}
	if !platform.VerifyPassword(req.Password, hash) {
		writeErr(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS", "Email or password is incorrect", nil)
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	sess, err := s.issueSession(ctx, tx, userID, role, req.deviceLabel())
	if err != nil {
		s.fail(w, r, err)
		return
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
	sess["user"] = user
	sess["onboardingCompleted"] = user["onboardingCompleted"]
	sess["emailVerified"] = user["emailVerified"]
	sess["verificationRequired"] = user["verificationRequired"]
	writeJSON(w, http.StatusOK, sess)
}

var (
	cachedDummy     string
	cachedDummyOnce sync.Once
)

func dummyHash(s *Server) string {
	cachedDummyOnce.Do(func() {
		cachedDummy, _ = s.cfg.HashPassword("dummy-password-for-timing")
	})
	return cachedDummy
}

type refreshReq struct {
	RefreshToken string `json:"refreshToken"`
}

// refresh rotates the token; presenting an already-used token revokes
// the whole family + session (reuse detection, PRD §4.1).
func (s *Server) refresh(w http.ResponseWriter, r *http.Request) {
	var req refreshReq
	if !decode(w, r, &req) {
		return
	}
	if !s.rateLimitAuth(w, r, "") {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var tokenID, sessionID, familyID, userID, role string
	var expiresAt time.Time
	var usedAt, revokedAt, sessionRevoked *time.Time
	err = tx.QueryRow(ctx, `SELECT rt.id,rt.session_id,rt.family_id,rt.expires_at,rt.used_at,rt.revoked_at,
		s.user_id,s.revoked_at,u.role
		FROM refresh_tokens rt JOIN auth_sessions s ON s.id=rt.session_id
		JOIN users u ON u.id=s.user_id WHERE rt.token_hash=$1 FOR UPDATE OF rt`,
		platform.HashToken(req.RefreshToken)).
		Scan(&tokenID, &sessionID, &familyID, &expiresAt, &usedAt, &revokedAt, &userID, &sessionRevoked, &role)
	if err != nil {
		writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED", "Refresh token is invalid", nil)
		return
	}
	if usedAt != nil {
		// Reuse of a rotated token: assume theft, kill the family.
		if _, err := tx.Exec(ctx, `UPDATE refresh_tokens SET revoked_at=now() WHERE family_id=$1`, familyID); err != nil {
			s.fail(w, r, err)
			return
		}
		if _, err := tx.Exec(ctx, `UPDATE auth_sessions SET revoked_at=now(),revoke_reason='token_reuse' WHERE id=$1`, sessionID); err != nil {
			s.fail(w, r, err)
			return
		}
		_ = audit(ctx, tx, userID, "auth.token_reuse_detected", sessionID, map[string]any{})
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
		s.log.Warn("refresh token reuse detected; family revoked", "user_id", userID)
		writeErr(w, r, http.StatusUnauthorized, "TOKEN_REUSE_DETECTED",
			"An old refresh token was reused; all sessions were revoked", nil)
		return
	}
	if revokedAt != nil || sessionRevoked != nil || s.now().After(expiresAt) {
		writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED", "Refresh token has expired or was revoked", nil)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE refresh_tokens SET used_at=now() WHERE id=$1`, tokenID); err != nil {
		s.fail(w, r, err)
		return
	}
	newRefresh := platform.RandomToken("rt_")
	if _, err := tx.Exec(ctx, `INSERT INTO refresh_tokens(id,session_id,family_id,token_hash,expires_at)
		VALUES($1,$2,$3,$4,$5)`, platform.NewUUID(), sessionID, familyID,
		platform.HashToken(newRefresh), s.now().Add(s.cfg.RefreshTTL)); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE auth_sessions SET last_active_at=now() WHERE id=$1`, sessionID); err != nil {
		s.fail(w, r, err)
		return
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
	access, exp := s.cfg.SignAccess(userID, sessionID, role, s.now())
	writeJSON(w, http.StatusOK, map[string]any{
		"accessToken": access, "accessTokenExpiresAt": iso(exp),
		"refreshToken": newRefresh, "user": user,
		"onboardingCompleted":  user["onboardingCompleted"],
		"emailVerified":        user["emailVerified"],
		"verificationRequired": user["verificationRequired"],
	})
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	cl := claims(r)
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `UPDATE auth_sessions SET revoked_at=now(),revoke_reason='logout' WHERE id=$1`, cl.SessionID); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE refresh_tokens SET revoked_at=now() WHERE session_id=$1`, cl.SessionID); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
