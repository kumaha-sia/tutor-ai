package httpapi

// MFA admin TOTP (toggle oleh admin sendiri, default off semua).
// Model step-up per sesi: login tetap terbit sesi; s.admin()
// menolak 403 MFA_REQUIRED bila MFA aktif dan sesi belum
// terverifikasi, kecuali GET status + POST verify. Secret hanya
// tampil sekali saat enroll (terenkripsi AES-GCM di DB), recovery
// codes hanya tampil sekali saat dibuat (hash HMAC di DB), audit
// mencatat aksi tanpa secret/kode.

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base32"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

const (
	mfaPendingTTL    = 10 * time.Minute
	mfaMaxFailures   = 10
	mfaLockout       = 15 * time.Minute
	mfaRecoveryCount = 10
	mfaIssuer        = "LERIVO"
	recoveryCodeKind = "mfa-recovery"
)

// mfaSessionState reports (MFA enabled for user, this session
// already MFA-verified).
func (s *Server) mfaSessionState(ctx context.Context, userID, sessionID string) (bool, bool, error) {
	var enabled, verified bool
	err := s.pool.QueryRow(ctx, `SELECT
		EXISTS(SELECT 1 FROM admin_mfa WHERE user_id=$1 AND enabled_at IS NOT NULL),
		EXISTS(SELECT 1 FROM auth_sessions WHERE id=$2 AND user_id=$1
			AND mfa_verified_at IS NOT NULL)`,
		userID, sessionID).Scan(&enabled, &verified)
	return enabled, verified, err
}

// mfaFields is the login/me shape: mfaEnabled (toggle admin ini),
// mfaRequired (sesi ini harus verifikasi dulu), mfaSessionVerified.
func mfaFields(enabled, verified bool) map[string]any {
	return map[string]any{
		"mfaEnabled":         enabled,
		"mfaRequired":        enabled && !verified,
		"mfaSessionVerified": verified,
	}
}

type adminMFARow struct {
	secretCT, pendingCT []byte
	pendingExpiresAt    *time.Time
	enabledAt           *time.Time
	lastCounter         *int64
	failedAttempts      int
	lockedUntil         *time.Time
}

func loadAdminMFA(ctx context.Context, tx pgx.Tx, userID string, forUpdate bool) (*adminMFARow, error) {
	q := `SELECT secret_ciphertext,pending_secret_ciphertext,pending_expires_at,
		enabled_at,last_counter,failed_attempts,locked_until
		FROM admin_mfa WHERE user_id=$1`
	if forUpdate {
		q += ` FOR UPDATE`
	}
	var row adminMFARow
	err := tx.QueryRow(ctx, q, userID).Scan(&row.secretCT, &row.pendingCT,
		&row.pendingExpiresAt, &row.enabledAt, &row.lastCounter,
		&row.failedAttempts, &row.lockedUntil)
	if isNoRows(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

func (s *Server) adminMFAStatus(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	row, err := loadAdminMFA(ctx, tx, userID, false)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	enabled := row != nil && row.enabledAt != nil
	pending := row != nil && !enabled && len(row.pendingCT) > 0 &&
		row.pendingExpiresAt != nil && row.pendingExpiresAt.After(s.now())
	var recoveryRemaining int
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM mfa_recovery_codes
		WHERE user_id=$1 AND used_at IS NULL`, userID).Scan(&recoveryRemaining); err != nil {
		s.fail(w, r, err)
		return
	}
	var sessionVerified bool
	if err := tx.QueryRow(ctx, `SELECT mfa_verified_at IS NOT NULL FROM auth_sessions
		WHERE id=$1 AND user_id=$2`, claims(r).SessionID, userID).Scan(&sessionVerified); err != nil {
		s.fail(w, r, err)
		return
	}
	out := mfaFields(enabled, sessionVerified)
	out["enabled"] = enabled
	out["pending"] = pending
	out["sessionVerified"] = sessionVerified
	out["recoveryCodesRemaining"] = recoveryRemaining
	var pendingExpiresAt, enabledAt, lockedUntil any
	if pending {
		pendingExpiresAt = iso(*row.pendingExpiresAt)
	}
	if enabled {
		enabledAt = iso(*row.enabledAt)
	}
	if row != nil && row.lockedUntil != nil && row.lockedUntil.After(s.now()) {
		lockedUntil = iso(*row.lockedUntil)
	}
	out["pendingExpiresAt"] = pendingExpiresAt
	out["enabledAt"] = enabledAt
	out["lockedUntil"] = lockedUntil
	writeJSON(w, http.StatusOK, out)
}

// verifyAdminPassword checks the admin's own password inside tx.
func verifyAdminPassword(ctx context.Context, tx pgx.Tx, userID, password string) (bool, error) {
	if password == "" {
		return false, nil
	}
	var hash string
	if err := tx.QueryRow(ctx, `SELECT password_hash FROM users WHERE id=$1`, userID).Scan(&hash); err != nil {
		return false, err
	}
	return verifyPassword(password, hash), nil
}

func (s *Server) adminMFAEnroll(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Password string `json:"password"`
	}
	if !decode(w, r, &req) {
		return
	}
	userID := claims(r).Subject
	if !s.rateLimitUser(w, r, "admin-mfa", userID, 30, time.Minute) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	row, err := loadAdminMFA(ctx, tx, userID, true)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if row != nil && row.enabledAt != nil {
		writeErr(w, r, http.StatusConflict, "CONFLICT",
			"MFA is already enabled; disable it before enrolling again", nil)
		return
	}
	ok, err := verifyAdminPassword(ctx, tx, userID, req.Password)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !ok {
		writeErr(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS",
			"Password is incorrect", nil)
		return
	}
	secret, err := platform.GenerateTOTPSecret()
	if err != nil {
		s.fail(w, r, err)
		return
	}
	ct, err := s.cfg.EncryptSecret(secret)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	expires := s.now().Add(mfaPendingTTL)
	if _, err := tx.Exec(ctx, `INSERT INTO admin_mfa
		(user_id,pending_secret_ciphertext,pending_expires_at)
		VALUES($1,$2,$3)
		ON CONFLICT (user_id) DO UPDATE SET
			pending_secret_ciphertext=EXCLUDED.pending_secret_ciphertext,
			pending_expires_at=EXCLUDED.pending_expires_at,
			updated_at=now()`,
		userID, ct, expires); err != nil {
		s.fail(w, r, err)
		return
	}
	var email string
	_ = tx.QueryRow(ctx, `SELECT email FROM users WHERE id=$1`, userID).Scan(&email)
	if err := audit(ctx, tx, userID, "admin_mfa.enroll_started", userID, map[string]any{}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	// Secret + URI tampil sekali ini saja; tidak pernah dibaca balik.
	writeJSON(w, http.StatusOK, map[string]any{
		"secret": secret, "otpauthUri": platform.TOTPAuthURI(secret, email, mfaIssuer),
		"expiresAt": iso(expires),
	})
}

// generateRecoveryCodes returns plaintext codes (shown once) and
// stores only their HMAC hashes, replacing any previous set.
func (s *Server) generateRecoveryCodes(ctx context.Context, tx pgx.Tx, userID string) ([]string, error) {
	if _, err := tx.Exec(ctx, `DELETE FROM mfa_recovery_codes WHERE user_id=$1`, userID); err != nil {
		return nil, err
	}
	codes := make([]string, 0, mfaRecoveryCount)
	for i := 0; i < mfaRecoveryCount; i++ {
		raw := make([]byte, 10) // 80-bit, base32 16 char
		if _, err := rand.Read(raw); err != nil {
			return nil, err
		}
		plain := base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(raw)
		display := plain[:4] + "-" + plain[4:8] + "-" + plain[8:12] + "-" + plain[12:]
		if _, err := tx.Exec(ctx, `INSERT INTO mfa_recovery_codes(id,user_id,code_hash)
			VALUES($1,$2,$3)`, platform.NewUUID(), userID,
			s.cfg.HashAuthCode(userID, recoveryCodeKind, plain)); err != nil {
			return nil, err
		}
		codes = append(codes, display)
	}
	return codes, nil
}

func normalizeRecoveryCode(code string) string {
	return strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(code), "-", ""))
}

// revokeOtherSessions revokes every session except keepSessionID
// (plus their refresh tokens and push devices).
func (s *Server) revokeOtherSessions(ctx context.Context, tx pgx.Tx, userID, keepSessionID, reason string) error {
	rows, err := tx.Query(ctx, `SELECT id FROM auth_sessions
		WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL`, userID, keepSessionID)
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		if err := revokePushDevicesForSession(ctx, tx, id, s.now()); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE refresh_tokens SET revoked_at=now()
		WHERE session_id IN (SELECT id FROM auth_sessions WHERE user_id=$1 AND id<>$2)`,
		userID, keepSessionID); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE auth_sessions SET revoked_at=now(),revoke_reason=$3
		WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL`,
		userID, keepSessionID, reason)
	return err
}

func (s *Server) adminMFAEnrollConfirm(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Code string `json:"code"`
	}
	if !decode(w, r, &req) {
		return
	}
	userID := claims(r).Subject
	if !s.rateLimitUser(w, r, "admin-mfa", userID, 30, time.Minute) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	row, err := loadAdminMFA(ctx, tx, userID, true)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if row == nil || row.enabledAt != nil || len(row.pendingCT) == 0 ||
		row.pendingExpiresAt == nil || !row.pendingExpiresAt.After(s.now()) {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"No pending MFA enrollment; start enrollment again", nil)
		return
	}
	secret, err := s.cfg.DecryptSecret(row.pendingCT)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	counter, ok := platform.VerifyTOTP(secret, req.Code, s.now())
	if !ok {
		_ = audit(ctx, tx, userID, "admin_mfa.enroll_confirm_failed", userID, map[string]any{})
		_ = tx.Commit(ctx)
		writeErr(w, r, http.StatusUnauthorized, "INVALID_MFA_CODE",
			"MFA code is invalid", nil)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE admin_mfa SET
		secret_ciphertext=pending_secret_ciphertext,
		pending_secret_ciphertext=NULL,pending_expires_at=NULL,
		enabled_at=$2,last_counter=$3,failed_attempts=0,locked_until=NULL,
		updated_at=now() WHERE user_id=$1`,
		userID, s.now(), counter); err != nil {
		s.fail(w, r, err)
		return
	}
	codes, err := s.generateRecoveryCodes(ctx, tx, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE auth_sessions SET mfa_verified_at=$2
		WHERE id=$1 AND user_id=$3`, claims(r).SessionID, s.now(), userID); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.revokeOtherSessions(ctx, tx, userID, claims(r).SessionID, "mfa_enabled"); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := audit(ctx, tx, userID, "admin_mfa.enabled", userID, map[string]any{}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled": true, "mfaEnabled": true, "mfaRequired": false,
		"mfaSessionVerified": true, "recoveryCodes": codes,
	})
}

// checkMFACode verifies a TOTP or recovery code against the enabled
// MFA row (caller holds FOR UPDATE lock), enforcing lockout
// (10 gagal -> 15 menit), anti-replay last_counter, and one-time
// recovery codes. Returns method ("totp"/"recovery") on success.
// Failure bookkeeping is written in the same tx; the caller commits
// even on failure so counters/lockout persist.
func (s *Server) checkMFACode(ctx context.Context, tx pgx.Tx, userID string, row *adminMFARow, code string) (string, *apiErr, error) {
	now := s.now()
	if row.lockedUntil != nil && row.lockedUntil.After(now) {
		return "", &apiErr{http.StatusTooManyRequests, "MFA_LOCKED",
			"Too many failed MFA attempts; try again later",
			map[string]any{"lockedUntil": iso(*row.lockedUntil)}}, nil
	}
	if row.lockedUntil != nil && !row.lockedUntil.After(now) {
		// Lockout lewat: hitungan gagal mulai dari nol lagi.
		row.failedAttempts = 0
		row.lockedUntil = nil
	}
	secret, err := s.cfg.DecryptSecret(row.secretCT)
	if err != nil {
		return "", nil, err
	}
	method := ""
	if counter, ok := platform.VerifyTOTP(secret, code, now); ok &&
		(row.lastCounter == nil || counter > *row.lastCounter) {
		method = "totp"
		row.lastCounter = &counter
	} else if normalized := normalizeRecoveryCode(code); len(normalized) == 16 {
		// Recovery code: hash cocok + belum terpakai, sekali pakai.
		var codeID string
		var storedHash []byte
		err := tx.QueryRow(ctx, `SELECT id,code_hash FROM mfa_recovery_codes
			WHERE user_id=$1 AND used_at IS NULL AND code_hash=$2 FOR UPDATE`,
			userID, s.cfg.HashAuthCode(userID, recoveryCodeKind, normalized)).
			Scan(&codeID, &storedHash)
		if err == nil && subtle.ConstantTimeCompare(storedHash,
			s.cfg.HashAuthCode(userID, recoveryCodeKind, normalized)) == 1 {
			if _, err := tx.Exec(ctx, `UPDATE mfa_recovery_codes SET used_at=$2 WHERE id=$1`,
				codeID, now); err != nil {
				return "", nil, err
			}
			method = "recovery"
		} else if err != nil && !isNoRows(err) {
			return "", nil, err
		}
	}
	if method == "" {
		row.failedAttempts++
		var lockedUntil any
		if row.failedAttempts >= mfaMaxFailures {
			until := now.Add(mfaLockout)
			row.lockedUntil = &until
			lockedUntil = until
		}
		if _, err := tx.Exec(ctx, `UPDATE admin_mfa SET failed_attempts=$2,
			locked_until=$3,updated_at=now() WHERE user_id=$1`,
			userID, row.failedAttempts, lockedUntil); err != nil {
			return "", nil, err
		}
		if row.lockedUntil != nil {
			return "", &apiErr{http.StatusTooManyRequests, "MFA_LOCKED",
				"Too many failed MFA attempts; try again later",
				map[string]any{"lockedUntil": iso(*row.lockedUntil)}}, nil
		}
		return "", errf(http.StatusUnauthorized, "INVALID_MFA_CODE",
			"MFA code is invalid"), nil
	}
	if _, err := tx.Exec(ctx, `UPDATE admin_mfa SET failed_attempts=0,
		locked_until=NULL,last_counter=$2,updated_at=now() WHERE user_id=$1`,
		userID, row.lastCounter); err != nil {
		return "", nil, err
	}
	return method, nil, nil
}

// loadEnabledMFA is the shared prologue for verify/disable/
// recovery-codes: row must exist and be enabled.
func (s *Server) loadEnabledMFA(w http.ResponseWriter, r *http.Request, tx pgx.Tx, userID string) (*adminMFARow, bool) {
	row, err := loadAdminMFA(r.Context(), tx, userID, true)
	if err != nil {
		s.fail(w, r, err)
		return nil, false
	}
	if row == nil || row.enabledAt == nil {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"MFA is not enabled", nil)
		return nil, false
	}
	return row, true
}

func (s *Server) adminMFAVerify(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Code string `json:"code"`
	}
	if !decode(w, r, &req) {
		return
	}
	userID := claims(r).Subject
	if !s.rateLimitUser(w, r, "admin-mfa", userID, 30, time.Minute) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	row, ok := s.loadEnabledMFA(w, r, tx, userID)
	if !ok {
		return
	}
	method, apiErr, err := s.checkMFACode(ctx, tx, userID, row, req.Code)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if apiErr != nil {
		_ = audit(ctx, tx, userID, "admin_mfa.verify_failed", userID, map[string]any{})
		_ = tx.Commit(ctx) // counter gagal/lockout harus persisten
		s.fail(w, r, apiErr)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE auth_sessions SET mfa_verified_at=$2
		WHERE id=$1 AND user_id=$3`, claims(r).SessionID, s.now(), userID); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := audit(ctx, tx, userID, "admin_mfa.verified", userID,
		map[string]any{"method": method}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "method": method, "mfaEnabled": true,
		"mfaRequired": false, "mfaSessionVerified": true,
	})
}

// passwordAndCode is the shared prologue for disable/recovery-codes:
// password benar + kode MFA benar (lockout yang sama dengan verify).
func (s *Server) passwordAndCode(w http.ResponseWriter, r *http.Request, tx pgx.Tx, userID, password, code string) (*adminMFARow, bool) {
	ctx := r.Context()
	row, ok := s.loadEnabledMFA(w, r, tx, userID)
	if !ok {
		return nil, false
	}
	pwOK, err := verifyAdminPassword(ctx, tx, userID, password)
	if err != nil {
		s.fail(w, r, err)
		return nil, false
	}
	if !pwOK {
		writeErr(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS",
			"Password is incorrect", nil)
		return nil, false
	}
	_, apiErr, err := s.checkMFACode(ctx, tx, userID, row, code)
	if err != nil {
		s.fail(w, r, err)
		return nil, false
	}
	if apiErr != nil {
		_ = audit(ctx, tx, userID, "admin_mfa.verify_failed", userID, map[string]any{})
		_ = tx.Commit(ctx)
		s.fail(w, r, apiErr)
		return nil, false
	}
	return row, true
}

func (s *Server) adminMFADisable(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Password string `json:"password"`
		Code     string `json:"code"`
	}
	if !decode(w, r, &req) {
		return
	}
	userID := claims(r).Subject
	if !s.rateLimitUser(w, r, "admin-mfa", userID, 30, time.Minute) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, ok := s.passwordAndCode(w, r, tx, userID, req.Password, req.Code); !ok {
		return
	}
	if _, err := tx.Exec(ctx, `DELETE FROM mfa_recovery_codes WHERE user_id=$1`, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `DELETE FROM admin_mfa WHERE user_id=$1`, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE auth_sessions SET mfa_verified_at=NULL
		WHERE id=$1 AND user_id=$2`, claims(r).SessionID, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.revokeOtherSessions(ctx, tx, userID, claims(r).SessionID, "mfa_disabled"); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := audit(ctx, tx, userID, "admin_mfa.disabled", userID, map[string]any{}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled": false, "mfaEnabled": false, "mfaRequired": false,
		"mfaSessionVerified": false,
	})
}

func (s *Server) adminMFARecoveryCodes(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Password string `json:"password"`
		Code     string `json:"code"`
	}
	if !decode(w, r, &req) {
		return
	}
	userID := claims(r).Subject
	if !s.rateLimitUser(w, r, "admin-mfa", userID, 30, time.Minute) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, ok := s.passwordAndCode(w, r, tx, userID, req.Password, req.Code); !ok {
		return
	}
	codes, err := s.generateRecoveryCodes(ctx, tx, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := audit(ctx, tx, userID, "admin_mfa.recovery_codes_regenerated", userID, map[string]any{}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	// Kode baru tampil sekali ini; kode lama sudah tidak berlaku.
	writeJSON(w, http.StatusOK, map[string]any{"recoveryCodes": codes})
}
