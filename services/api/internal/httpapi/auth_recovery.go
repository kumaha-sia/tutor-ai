package httpapi

// Gelombang 2 (docs/bmad/20 §5): account recovery with honest email.
// Outbox always exists; SMTP sender only when env is complete;
// otherwise forgot/resend answer 503 EMAIL_NOT_CONFIGURED and the
// operator path is `adminctl issue-reset-code|issue-verify-code`.
// Codes are 6 digits, HMAC-hashed at rest, single-use, expiring,
// attempt-limited. Plaintext codes exist only in the encrypted outbox
// payload (deleted after send) and the one-time adminctl print.

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"net/smtp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

func (s *Server) emailConfigured() bool {
	return s.cfg.EmailConfigured() || s.mailSender != nil
}

func newSixDigitCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

// issueAuthCode invalidates previous unused codes of the kind, stores
// the new code hashed, and queues the email in the outbox (encrypted
// payload). Returns the plaintext code for the adminctl path only;
// HTTP handlers never return it.
func (s *Server) issueAuthCode(ctx context.Context, tx pgx.Tx, userID, email, kind string) (string, error) {
	code, err := newSixDigitCode()
	if err != nil {
		return "", err
	}
	return code, s.storeAuthCode(ctx, tx, userID, email, kind, code)
}

func (s *Server) storeAuthCode(ctx context.Context, tx pgx.Tx, userID, email, kind, code string) error {
	if _, err := tx.Exec(ctx, `UPDATE auth_codes SET used_at=now()
		WHERE user_id=$1 AND kind=$2 AND used_at IS NULL`, userID, kind); err != nil {
		return err
	}
	ttl := 15 * time.Minute
	if kind == "reset" {
		ttl = 30 * time.Minute
	}
	if _, err := tx.Exec(ctx, `INSERT INTO auth_codes(id,user_id,kind,code_hash,expires_at)
		VALUES($1,$2,$3,$4,$5)`, platform.NewUUID(), userID, kind,
		s.cfg.HashAuthCode(userID, kind, code), s.now().Add(ttl)); err != nil {
		return err
	}
	payload, _ := json.Marshal(map[string]string{"code": code, "kind": kind})
	ct, err := s.cfg.EncryptSecret(string(payload))
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO email_outbox(id,user_id,recipient,template,payload_ciphertext)
		VALUES($1,$2,$3,$4,$5)`, platform.NewUUID(), userID, email, kind+"_code", ct)
	return err
}

// codeIssueAllowed enforces resend cooldown + daily cap per account.
func (s *Server) codeIssueAllowed(ctx context.Context, tx pgx.Tx, userID, kind string) (bool, error) {
	var last *time.Time
	var today int
	err := tx.QueryRow(ctx, `SELECT MAX(created_at),
		COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now()))
		FROM auth_codes WHERE user_id=$1 AND kind=$2`, userID, kind).Scan(&last, &today)
	if err != nil {
		return false, err
	}
	if today >= 5 {
		return false, nil
	}
	if last != nil && s.now().Sub(*last) < 60*time.Second {
		return false, nil
	}
	return true, nil
}

// verifyAuthCode checks and consumes a code. Wrong attempts are
// counted (and the code burns at 5) inside the caller's transaction,
// which the handler commits even on failure.
func (s *Server) verifyAuthCode(ctx context.Context, tx pgx.Tx, userID, kind, code string) (bool, error) {
	var id string
	var hash []byte
	var attempts int
	err := tx.QueryRow(ctx, `SELECT id,code_hash,attempts FROM auth_codes
		WHERE user_id=$1 AND kind=$2 AND used_at IS NULL AND expires_at>$3
		ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, userID, kind, s.now()).
		Scan(&id, &hash, &attempts)
	if isNoRows(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	want := s.cfg.HashAuthCode(userID, kind, strings.TrimSpace(code))
	if subtle.ConstantTimeCompare(hash, want) == 1 {
		_, err := tx.Exec(ctx, `UPDATE auth_codes SET used_at=now() WHERE id=$1`, id)
		return err == nil, err
	}
	attempts++
	if attempts >= 5 {
		_, err = tx.Exec(ctx, `UPDATE auth_codes SET attempts=$2, used_at=now() WHERE id=$1`, id, attempts)
	} else {
		_, err = tx.Exec(ctx, `UPDATE auth_codes SET attempts=$2 WHERE id=$1`, id, attempts)
	}
	return false, err
}

func emailNotConfigured(w http.ResponseWriter, r *http.Request) {
	writeErr(w, r, http.StatusServiceUnavailable, "EMAIL_NOT_CONFIGURED",
		"Email delivery is not configured yet; ask the operator for a manual recovery code", nil)
}

func (s *Server) verifyEmail(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Code string `json:"code"`
	}
	if !decode(w, r, &req) {
		return
	}
	userID := claims(r).Subject
	if !s.rl.allow("verify:"+userID, 10, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many attempts", nil)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var verifiedAt *time.Time
	if err := tx.QueryRow(ctx, `SELECT email_verified_at FROM users WHERE id=$1 FOR UPDATE`, userID).Scan(&verifiedAt); err != nil {
		s.fail(w, r, err)
		return
	}
	if verifiedAt != nil {
		_ = tx.Commit(ctx)
		writeJSON(w, http.StatusOK, map[string]any{"emailVerified": true})
		return
	}
	ok, err := s.verifyAuthCode(ctx, tx, userID, "verify", req.Code)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !ok {
		_ = tx.Commit(ctx) // persist attempt counting
		writeErr(w, r, http.StatusBadRequest, "INVALID_CODE", "That code is invalid or has expired", nil)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE users SET email_verified_at=now() WHERE id=$1`, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"emailVerified": true})
}

func (s *Server) resendVerification(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	var email string
	var verifiedAt *time.Time
	if err := s.pool.QueryRow(ctx, `SELECT email,email_verified_at FROM users WHERE id=$1`, userID).
		Scan(&email, &verifiedAt); err != nil {
		s.fail(w, r, err)
		return
	}
	if verifiedAt != nil {
		writeJSON(w, http.StatusOK, map[string]any{"emailVerified": true})
		return
	}
	if !s.emailConfigured() {
		emailNotConfigured(w, r)
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	allowed, err := s.codeIssueAllowed(ctx, tx, userID, "verify")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !allowed {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED",
			"Wait before requesting a new code (max 5 per day)", nil)
		return
	}
	if _, err := s.issueAuthCode(ctx, tx, userID, email, "verify"); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	s.triggerOutbox()
	writeJSON(w, http.StatusAccepted, map[string]any{"status": "accepted"})
}

func (s *Server) forgotPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if !decode(w, r, &req) {
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if !s.rateLimitAuth(w, r, req.Email) {
		return
	}
	if !s.emailConfigured() {
		// Same answer for every email: no account enumeration, and no
		// claim that anything was sent.
		emailNotConfigured(w, r)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var userID string
	err = tx.QueryRow(ctx, `SELECT id FROM users WHERE email=$1`, req.Email).Scan(&userID)
	if err == nil {
		if allowed, err := s.codeIssueAllowed(ctx, tx, userID, "reset"); err == nil && allowed {
			if _, err := s.issueAuthCode(ctx, tx, userID, req.Email, "reset"); err != nil {
				s.fail(w, r, err)
				return
			}
		}
	} else if !isNoRows(err) {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	s.triggerOutbox()
	// Generic 202 whether or not the account exists.
	writeJSON(w, http.StatusAccepted, map[string]any{"status": "accepted"})
}

func (s *Server) resetPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email       string `json:"email"`
		Code        string `json:"code"`
		Token       string `json:"token"` // legacy mobile field name for the code
		NewPassword string `json:"newPassword"`
	}
	if !decode(w, r, &req) {
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	code := req.Code
	if code == "" {
		code = req.Token
	}
	if !s.rateLimitAuth(w, r, req.Email) {
		return
	}
	if req.Email == "" || code == "" {
		s.fail(w, r, validationErr(map[string]string{
			"email": "Email is required", "code": "Code is required"}))
		return
	}
	if len(req.NewPassword) < 10 {
		s.fail(w, r, validationErr(map[string]string{
			"newPassword": "Password must be at least 10 characters"}))
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var userID string
	err = tx.QueryRow(ctx, `SELECT id FROM users WHERE email=$1 FOR UPDATE`, req.Email).Scan(&userID)
	if isNoRows(err) {
		writeErr(w, r, http.StatusBadRequest, "INVALID_CODE", "That code is invalid or has expired", nil)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	ok, err := s.verifyAuthCode(ctx, tx, userID, "reset", code)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !ok {
		_ = tx.Commit(ctx)
		writeErr(w, r, http.StatusBadRequest, "INVALID_CODE", "That code is invalid or has expired", nil)
		return
	}
	hash, err := s.cfg.HashPassword(req.NewPassword)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE users SET password_hash=$2 WHERE id=$1`, userID, hash); err != nil {
		s.fail(w, r, err)
		return
	}
	// Reset revokes every session + refresh token.
	if _, err := tx.Exec(ctx, `UPDATE auth_sessions SET revoked_at=now(),revoke_reason='password_reset'
		WHERE user_id=$1 AND revoked_at IS NULL`, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE refresh_tokens SET revoked_at=now()
		WHERE session_id IN (SELECT id FROM auth_sessions WHERE user_id=$1) AND revoked_at IS NULL`, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	_ = audit(ctx, tx, userID, "auth.password_reset", userID, map[string]any{})
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) changePassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if !decode(w, r, &req) {
		return
	}
	if len(req.NewPassword) < 10 {
		s.fail(w, r, validationErr(map[string]string{
			"newPassword": "Password must be at least 10 characters"}))
		return
	}
	userID := claims(r).Subject
	if !s.rateLimitUser(w, r, "change-password", userID, 10, time.Minute) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var hash string
	if err := tx.QueryRow(ctx, `SELECT password_hash FROM users WHERE id=$1 FOR UPDATE`, userID).Scan(&hash); err != nil {
		s.fail(w, r, err)
		return
	}
	if !platform.VerifyPassword(req.CurrentPassword, hash) {
		writeErr(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS", "Current password is incorrect", nil)
		return
	}
	newHash, err := s.cfg.HashPassword(req.NewPassword)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE users SET password_hash=$2 WHERE id=$1`, userID, newHash); err != nil {
		s.fail(w, r, err)
		return
	}
	// Other sessions revoked; the current one continues.
	if _, err := tx.Exec(ctx, `UPDATE auth_sessions SET revoked_at=now(),revoke_reason='password_change'
		WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL`, userID, claims(r).SessionID); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE refresh_tokens SET revoked_at=now()
		WHERE session_id IN (SELECT id FROM auth_sessions WHERE user_id=$1 AND id<>$2)
		AND revoked_at IS NULL`, userID, claims(r).SessionID); err != nil {
		s.fail(w, r, err)
		return
	}
	_ = audit(ctx, tx, userID, "auth.password_change", userID, map[string]any{})
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "changed"})
}

func (s *Server) reauth(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Password string `json:"password"`
	}
	if !decode(w, r, &req) {
		return
	}
	userID := claims(r).Subject
	if !s.rl.allow("reauth:"+userID, 10, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many attempts", nil)
		return
	}
	ctx := r.Context()
	var hash string
	if err := s.pool.QueryRow(ctx, `SELECT password_hash FROM users WHERE id=$1`, userID).Scan(&hash); err != nil {
		s.fail(w, r, err)
		return
	}
	if !platform.VerifyPassword(req.Password, hash) {
		writeErr(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS", "Password is incorrect", nil)
		return
	}
	token := platform.RandomToken("reauth_")
	expires := s.now().Add(10 * time.Minute)
	if _, err := s.pool.Exec(ctx, `INSERT INTO reauth_tokens(id,user_id,token_hash,expires_at)
		VALUES($1,$2,$3,$4)`, platform.NewUUID(), userID, platform.HashToken(token), expires); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"reauthToken": token, "expiresAt": iso(expires)})
}

// consumeReauth validates + burns a reauth token (single use).
func (s *Server) consumeReauth(ctx context.Context, tx pgx.Tx, userID, token string) (bool, error) {
	if token == "" {
		return false, nil
	}
	tag, err := tx.Exec(ctx, `UPDATE reauth_tokens SET used_at=now()
		WHERE user_id=$1 AND token_hash=$2 AND used_at IS NULL AND expires_at>$3`,
		userID, platform.HashToken(token), s.now())
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}

// verifyPasswordOrReauth gates sensitive actions (export/delete):
// either the account password or a fresh single-use reauth token.
func (s *Server) verifyPasswordOrReauth(ctx context.Context, tx pgx.Tx, userID, password, reauthToken string) (bool, error) {
	if reauthToken != "" {
		return s.consumeReauth(ctx, tx, userID, reauthToken)
	}
	if password == "" {
		return false, nil
	}
	var hash string
	if err := tx.QueryRow(ctx, `SELECT password_hash FROM users WHERE id=$1`, userID).Scan(&hash); err != nil {
		return false, err
	}
	return platform.VerifyPassword(password, hash), nil
}

// --- outbox worker + SMTP sender ---

// triggerOutbox kicks the worker without blocking the request on
// SMTP deadlines (audit H-7). The background ticker is the backstop.
func (s *Server) triggerOutbox() {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		s.processOutbox(ctx)
	}()
}

// processOutbox claims rows atomically (queued, or sending with a
// stale claim from a crashed worker) so concurrent workers — the
// 30s ticker plus request-triggered kicks — can never send the same
// email twice. 'failed' is terminal: never retried (audit H-7).
func (s *Server) processOutbox(ctx context.Context) {
	if !s.emailConfigured() {
		return
	}
	rows, err := s.pool.Query(ctx, `UPDATE email_outbox SET status='sending',claimed_at=$1
		WHERE id IN (
			SELECT id FROM email_outbox
			WHERE (status='queued' AND next_attempt_at<=$1)
			   OR (status='sending' AND claimed_at < $1 - interval '5 minutes')
			ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED
		)
		RETURNING id,recipient,template,payload_ciphertext,attempts`, s.now())
	if err != nil {
		s.log.Error("outbox claim", "err", err.Error())
		return
	}
	type item struct {
		id, recipient, template string
		payload                 []byte
		attempts                int
	}
	var items []item
	for rows.Next() {
		var it item
		if err := rows.Scan(&it.id, &it.recipient, &it.template, &it.payload, &it.attempts); err == nil {
			items = append(items, it)
		}
	}
	rows.Close()
	for _, it := range items {
		plain, err := s.cfg.DecryptSecret(it.payload)
		if err != nil {
			_, _ = s.pool.Exec(ctx, `UPDATE email_outbox SET status='failed',last_error='payload unreadable',claimed_at=NULL
				WHERE id=$1`, it.id)
			continue
		}
		var payload map[string]string
		_ = json.Unmarshal([]byte(plain), &payload)
		subject, body := composeCodeEmail(it.template, payload["code"])
		if err := s.sendMail(it.recipient, subject, body); err != nil {
			attempts := it.attempts + 1
			status := "queued"
			if attempts >= 5 {
				status = "failed"
			}
			backoff := time.Duration(1<<attempts) * time.Minute
			_, _ = s.pool.Exec(ctx, `UPDATE email_outbox SET status=$2,attempts=$3,
				next_attempt_at=$4,last_error=$5,claimed_at=NULL WHERE id=$1`,
				it.id, status, attempts, s.now().Add(backoff), truncateErr(err))
			continue
		}
		// Payload (with the code) is deleted after a successful send.
		_, _ = s.pool.Exec(ctx, `UPDATE email_outbox SET status='sent',sent_at=now(),
			payload_ciphertext=NULL,claimed_at=NULL WHERE id=$1`, it.id)
	}
}

func truncateErr(err error) string {
	msg := err.Error()
	if len(msg) > 200 {
		msg = msg[:200]
	}
	return msg
}

func composeCodeEmail(template, code string) (subject, body string) {
	if template == "reset_code" {
		return "LERIVO password reset code",
			"Your LERIVO password reset code is " + code + ". It expires in 30 minutes. " +
				"If you did not request this, ignore this email."
	}
	return "Verify your LERIVO email",
		"Your LERIVO email verification code is " + code + ". It expires in 15 minutes."
}

func (s *Server) sendMail(to, subject, body string) error {
	if s.mailSender != nil {
		return s.mailSender(to, subject, body)
	}
	cfg := s.cfg
	addr := net.JoinHostPort(cfg.SMTPHost, cfg.SMTPPort)
	conn, err := net.DialTimeout("tcp", addr, 10*time.Second)
	if err != nil {
		return err
	}
	_ = conn.SetDeadline(time.Now().Add(20 * time.Second))
	client, err := smtp.NewClient(conn, cfg.SMTPHost)
	if err != nil {
		return err
	}
	defer client.Close()
	if ok, _ := client.Extension("STARTTLS"); ok {
		if err := client.StartTLS(&tls.Config{ServerName: cfg.SMTPHost, MinVersion: tls.VersionTLS12}); err != nil {
			return err
		}
	}
	if err := client.Auth(smtp.PlainAuth("", cfg.SMTPUsername, cfg.SMTPPassword, cfg.SMTPHost)); err != nil {
		return err
	}
	if err := client.Mail(cfg.SMTPFrom); err != nil {
		return err
	}
	if err := client.Rcpt(to); err != nil {
		return err
	}
	wc, err := client.Data()
	if err != nil {
		return err
	}
	msg := "From: " + cfg.SMTPFrom + "\r\nTo: " + to + "\r\nSubject: " + subject +
		"\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n" + body + "\r\n"
	if _, err := wc.Write([]byte(msg)); err != nil {
		return err
	}
	if err := wc.Close(); err != nil {
		return err
	}
	return client.Quit()
}
