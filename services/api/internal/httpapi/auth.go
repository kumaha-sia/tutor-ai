package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

var emailRe = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)

// PF03: a new password must be at least 10 characters and not be
// all whitespace (10 spaces was accepted and rated "Good" by the
// client strength meter). Audit 47 M11 adds a maximum: without one
// a near-1MB password is Argon2-hashed on every register/login.
// Returns the field error, or "".
const maxPasswordRunes = 128

func newPasswordError(pw string) string {
	if utf8.RuneCountInString(pw) < 10 {
		return "Password must be at least 10 characters"
	}
	if utf8.RuneCountInString(pw) > maxPasswordRunes {
		return "Password must be at most 128 characters"
	}
	if strings.TrimSpace(pw) == "" {
		return "Password cannot be only spaces"
	}
	return ""
}

// passwordTooLong guards verify paths (login/reauth/current
// password): anything far beyond the maximum a real password can
// have is rejected before the Argon2 verify runs.
func passwordTooLong(pw string) bool { return len(pw) > 512 }

// verifyPassword is VerifyPassword with the length guard applied.
func verifyPassword(pw, hash string) bool {
	if passwordTooLong(pw) {
		return false
	}
	return platform.VerifyPassword(pw, hash)
}

// dateOfBirthError validates the 16+ age gate (audit 47 H1): the
// register payload must carry dateOfBirth as YYYY-MM-DD and the
// learner must already be 16 on the server's current UTC date.
// Returns the field error, or "" when acceptable.
func dateOfBirthError(raw string, now time.Time) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "Enter your date of birth (you must be 16 or older)"
	}
	dob, err := time.Parse("2006-01-02", raw)
	if err != nil || dob.Format("2006-01-02") != raw {
		return "Date of birth must be YYYY-MM-DD"
	}
	today := time.Date(now.UTC().Year(), now.UTC().Month(), now.UTC().Day(),
		0, 0, 0, 0, time.UTC)
	if dob.After(today) {
		return "Date of birth cannot be in the future"
	}
	if dob.AddDate(16, 0, 0).After(today) {
		return "You must be 16 or older to use LERIVO"
	}
	if dob.AddDate(120, 0, 0).Before(today) {
		return "Enter a valid date of birth"
	}
	return ""
}

type credentials struct {
	Name       string `json:"name"`
	Email      string `json:"email"`
	Password   string `json:"password"`
	DeviceName string `json:"deviceName"`
	// Platform is part of the contract 04 §3 login body; the mobile
	// client always sends it. It is folded into the stored device
	// label (no separate column in this slice).
	Platform string `json:"platform"`
	// DateOfBirth (YYYY-MM-DD) is required at register for the 16+
	// age gate; login ignores it.
	DateOfBirth string `json:"dateOfBirth"`
	// Attribution is the UTM first-touch captured by the landing
	// page (doc 84); register stores it on the user, login ignores
	// it. Optional: absent means direct/no campaign.
	Attribution *attributionReq `json:"attribution"`
}

type attributionReq struct {
	UTMSource   string `json:"utmSource"`
	UTMMedium   string `json:"utmMedium"`
	UTMCampaign string `json:"utmCampaign"`
}

// UnmarshalJSON is deliberately tolerant (audit landing 2 Jan 2027):
// attribution must never block a signup, so a malformed shape —
// non-object, non-string field, or an extra field such as utmTerm
// from a future client — is dropped per field instead of failing
// the whole register decode (DisallowUnknownFields + strict string
// fields previously turned any of those into a 400).
func (a *attributionReq) UnmarshalJSON(data []byte) error {
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil // bukan objek: atribusi kosong, bukan error
	}
	str := func(key string) string {
		var v string
		if b, ok := raw[key]; ok && json.Unmarshal(b, &v) == nil {
			return v
		}
		return ""
	}
	a.UTMSource = str("utmSource")
	a.UTMMedium = str("utmMedium")
	a.UTMCampaign = str("utmCampaign")
	return nil
}

// utmTokenRe is the only shape stored for UTM values (same pattern
// as the client and the users_utm_*_token DB checks, migration
// 0034): short structured tokens, never free text or PII.
var utmTokenRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$`)

// cleanAttribution normalizes one UTM value. Invalid values become
// "" (dropped) instead of failing registration: attribution must
// never block a signup.
func cleanAttribution(v string) string {
	v = strings.TrimSpace(v)
	if !utmTokenRe.MatchString(v) {
		return ""
	}
	return v
}

func (a *attributionReq) cleaned() (source, medium, campaign string) {
	if a == nil {
		return "", "", ""
	}
	return cleanAttribution(a.UTMSource),
		cleanAttribution(a.UTMMedium),
		cleanAttribution(a.UTMCampaign)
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

// deviceLabelForRequest (QA29 S12): when the client sends no device
// fields, derive an honest label from the User-Agent instead of
// storing "" (which the session list then invented as "LERIVO
// mobile" even for web sign-ins).
func deviceLabelForRequest(c credentials, userAgent string) string {
	if label := c.deviceLabel(); label != "" {
		return label
	}
	ua := userAgent
	browser := "Web browser"
	switch {
	case strings.Contains(ua, "Edg/"):
		browser = "Edge"
	case strings.Contains(ua, "OPR/") || strings.Contains(ua, "Opera"):
		browser = "Opera"
	case strings.Contains(ua, "Firefox/"):
		browser = "Firefox"
	case strings.Contains(ua, "Chrome/") || strings.Contains(ua, "Chromium/"):
		browser = "Chrome"
	case strings.Contains(ua, "Safari/"):
		browser = "Safari"
	}
	osName := ""
	switch {
	case strings.Contains(ua, "Windows"):
		osName = "Windows"
	case strings.Contains(ua, "Android"):
		osName = "Android"
	case strings.Contains(ua, "iPhone") || strings.Contains(ua, "iPad"):
		osName = "iOS"
	case strings.Contains(ua, "Mac OS X") || strings.Contains(ua, "Macintosh"):
		osName = "macOS"
	case strings.Contains(ua, "Linux"):
		osName = "Linux"
	}
	if osName != "" {
		return browser + " on " + osName + " (web)"
	}
	return browser + " (web)"
}

// validDisplayName (QA29 S10): names are plain text. Markup/control
// characters are rejected at the door so dirty data never persists
// (renderers treat it as text today; exports/other clients may not).
func validDisplayName(name string) bool {
	name = strings.TrimSpace(name)
	if name == "" {
		return false
	}
	for _, r := range name {
		if r == '<' || r == '>' || r < 0x20 || r == 0x7f {
			return false
		}
	}
	return true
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
	// Sesi baru belum terverifikasi MFA: admin dengan MFA aktif
	// harus POST /v1/admin/mfa/verify sebelum endpoint admin lain.
	var mfaEnabled bool
	_ = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM admin_mfa
		WHERE user_id=$1 AND enabled_at IS NOT NULL)`, userID).Scan(&mfaEnabled)
	out := map[string]any{
		"accessToken": access, "accessTokenExpiresAt": iso(exp),
		"refreshToken": refresh,
	}
	for k, v := range mfaFields(mfaEnabled, false) {
		out[k] = v
	}
	return out, nil
}

// userJSON is the contract-04 UserProfile shape: locale,
// avatarInitials, estimatedLevel and honest emailVerified /
// verificationRequired (required only when SMTP delivery is actually
// configured — docs/bmad/20 §5.1).
func (s *Server) userJSON(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string) (map[string]any, error) {
	var id, email, name, role, status, locale, estimated, selfLevel string
	var assessed, mfaEnabled bool
	var created time.Time
	var verifiedAt, dateOfBirth *time.Time
	err := q.QueryRow(ctx, `SELECT u.id,u.email,u.name,u.role,u.created_at,p.onboarding_status,
		u.locale,u.email_verified_at,p.estimated_level,p.self_level,
		EXISTS(SELECT 1 FROM assessment_attempts a WHERE a.user_id=u.id
			AND a.status='submitted' AND a.type_slug IN ('placement','periodic-review')),
		u.date_of_birth,
		EXISTS(SELECT 1 FROM admin_mfa m WHERE m.user_id=u.id AND m.enabled_at IS NOT NULL)
		FROM users u JOIN learner_profiles p ON p.user_id=u.id WHERE u.id=$1`, userID).
		Scan(&id, &email, &name, &role, &created, &status, &locale, &verifiedAt, &estimated, &selfLevel, &assessed, &dateOfBirth, &mfaEnabled)
	if err != nil {
		return nil, err
	}
	verified := verifiedAt != nil
	var dob any
	if dateOfBirth != nil {
		dob = dateOfBirth.UTC().Format("2006-01-02")
	}
	// QA29 T2: a level that only came from the onboarding
	// self-estimate is provisional and must say so everywhere.
	levelSource := "none"
	if assessed {
		levelSource = "assessment"
	} else if selfLevel != "" {
		levelSource = "self-estimate"
	}
	return map[string]any{
		"id": id, "email": email, "name": name, "role": role,
		"avatarInitials":       avatarInitials(name),
		"locale":               locale,
		"estimatedLevel":       estimated,
		"levelSource":          levelSource,
		"selfLevel":            selfLevel,
		"emailVerified":        verified,
		"verificationRequired": s.emailConfigured() && !verified,
		"dateOfBirth":          dob,
		"joinedAt":             created.UTC().Format("2006-01-02"),
		"onboardingStatus":     onboardingStatusEN(status), "onboardingCompleted": status == "selesai",
		"mfaEnabled": mfaEnabled,
	}, nil
}

// onboardingStatusEN (QA29 S14): DB keeps the internal Indonesian
// state; the API speaks English like every other field.
func onboardingStatusEN(status string) string {
	switch status {
	case "selesai":
		return "completed"
	case "sedang":
		return "in_progress"
	default:
		return "not_started"
	}
}

func avatarInitials(name string) string {
	parts := strings.Fields(name)
	out := ""
	for _, p := range parts {
		if len([]rune(out)) >= 2 {
			break
		}
		for _, r := range p {
			// QA29 S10: initials are letters/digits only, never "<S".
			if unicode.IsLetter(r) || unicode.IsDigit(r) {
				out += strings.ToUpper(string(r))
			}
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
	if !validDisplayName(req.Name) {
		fields["name"] = "Enter your name (plain text, no < or >)"
	}
	if utf8.RuneCountInString(req.Name) > 100 {
		fields["name"] = "Name is too long"
	}
	if utf8.RuneCountInString(req.DeviceName) > 100 || utf8.RuneCountInString(req.Platform) > 50 {
		fields["deviceName"] = "Device name is too long"
	}
	if !emailRe.MatchString(req.Email) || len(req.Email) > 254 {
		fields["email"] = "Enter a valid email address"
	}
	if msg := newPasswordError(req.Password); msg != "" {
		fields["password"] = msg
	}
	if msg := dateOfBirthError(req.DateOfBirth, s.now()); msg != "" {
		fields["dateOfBirth"] = msg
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
	// L4: bahasa awal mengikuti Accept-Language register, supaya
	// welcome (dan notifikasi berikutnya) tidak selalu Indonesia
	// dari default kolom locale.
	lang := requestLang(r)
	locale := "id-ID"
	if lang == langEN {
		locale = "en-US"
	}
	userID := platform.NewUUID()
	utmSource, utmMedium, utmCampaign := req.Attribution.cleaned()
	if _, err := tx.Exec(ctx, `INSERT INTO users(id,email,password_hash,name,date_of_birth,locale,utm_source,utm_medium,utm_campaign)
		VALUES($1,$2,$3,$4,$5::date,$6,$7,$8,$9)`,
		userID, req.Email, hash, strings.TrimSpace(req.Name),
		strings.TrimSpace(req.DateOfBirth), locale,
		utmSource, utmMedium, utmCampaign); err != nil {
		if strings.Contains(err.Error(), "users_email_key") {
			writeErr(w, r, http.StatusConflict, "CONFLICT", "An account with this email already exists", nil)
			return
		}
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO learner_profiles(user_id,display_name,ui_language)
		VALUES($1,$2,$3)`,
		userID, strings.TrimSpace(req.Name), lang); err != nil {
		s.fail(w, r, err)
		return
	}
	// Profile + free entitlement + quota grant in the same transaction.
	if _, err := ensureEntitlement(ctx, tx, userID, s.now()); err != nil {
		s.fail(w, r, err)
		return
	}
	sess, err := s.issueSession(ctx, tx, userID, "learner", deviceLabelForRequest(req, r.UserAgent()))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// Welcome transaksional (kind system, bukan marketing); notify
	// menerjemahkan dari locale yang baru disimpan di atas (L4).
	if err := s.notify(ctx, tx, userID, "system", "Welcome to LERIVO",
		"Your account is ready. Take your first lesson whenever you are ready."); err != nil {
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
	for _, k := range []string{"mfaEnabled", "mfaRequired", "mfaSessionVerified"} {
		user[k] = sess[k]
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
	if !verifyPassword(req.Password, hash) {
		writeErr(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS", "Email or password is incorrect", nil)
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	sess, err := s.issueSession(ctx, tx, userID, role, deviceLabelForRequest(req, r.UserAgent()))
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
	for _, k := range []string{"mfaEnabled", "mfaRequired", "mfaSessionVerified"} {
		user[k] = sess[k]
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
	// Refresh mempertahankan sesi yang sama, termasuk status
	// verifikasi MFA-nya.
	var mfaEnabled, mfaVerified bool
	_ = s.pool.QueryRow(ctx, `SELECT
		EXISTS(SELECT 1 FROM admin_mfa WHERE user_id=$1 AND enabled_at IS NOT NULL),
		EXISTS(SELECT 1 FROM auth_sessions WHERE id=$2 AND mfa_verified_at IS NOT NULL)`,
		userID, sessionID).Scan(&mfaEnabled, &mfaVerified)
	out := map[string]any{
		"accessToken": access, "accessTokenExpiresAt": iso(exp),
		"refreshToken": newRefresh, "user": user,
		"onboardingCompleted":  user["onboardingCompleted"],
		"emailVerified":        user["emailVerified"],
		"verificationRequired": user["verificationRequired"],
	}
	for k, v := range mfaFields(mfaEnabled, mfaVerified) {
		out[k] = v
		user[k] = v
	}
	writeJSON(w, http.StatusOK, out)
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
	// Perangkat push yang terdaftar dari sesi ini ikut dicabut:
	// logout menghentikan push ke perangkat itu (docs/bmad/64).
	if err := revokePushDevicesForSession(ctx, tx, cl.SessionID, s.now()); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
