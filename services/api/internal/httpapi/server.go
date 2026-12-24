// Package httpapi translates HTTP <-> domain state for the first
// vertical slice (docs/bmad/01..04). Handlers are split by domain:
// auth, profile, catalog, assessment, progress, quota, admin.
// All authorization, scoring and quota decisions happen here on the
// server; the mobile client is untrusted.
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/voiceprovider"
)

type Server struct {
	cfg  *platform.Config
	pool *pgxpool.Pool
	log  *slog.Logger
	now  func() time.Time
	rl   *rateLimiter

	adapters *voiceprovider.Registry
	live     *liveRegistry
	// mailSender, when set (tests), replaces the SMTP sender and
	// counts as configured delivery. Production uses env SMTP only.
	mailSender func(to, subject, body string) error
	// textBaseURL is the Gemini generateContent base (dev/test
	// override via cfg; production default in text_tutor.go).
	textBaseURL string
	textHTTP    *http.Client
	// Voice tunables (production defaults in New; tests shrink them).
	minSessionSecs int
	streamTokenTTL time.Duration
	wrapUpSecs     int
	heartbeatEvery time.Duration
	idleWarnAfter  time.Duration
	idleEndAfter   time.Duration
}

func New(cfg *platform.Config, pool *pgxpool.Pool) *Server {
	return &Server{
		cfg: cfg, pool: pool, log: slog.Default(), now: time.Now, rl: newRateLimiter(),
		adapters:    voiceprovider.NewRegistry(voiceprovider.NewGemini(cfg.GeminiLiveWSURL)),
		live:        newLiveRegistry(cfg.VoiceMaxConcurrent),
		textBaseURL: cfg.GeminiTextBaseURL,
		textHTTP:    &http.Client{Timeout: 30 * time.Second},
		// docs/bmad/08 §4: min session 60s, stream token 60s single-use,
		// wrap_up at <=60s left, internal heartbeat 15s (TTL 90s),
		// idle warning 60s / polite end 90s.
		minSessionSecs: minSessionSeconds,
		streamTokenTTL: 60 * time.Second,
		wrapUpSecs:     60,
		heartbeatEvery: 15 * time.Second,
		idleWarnAfter:  60 * time.Second,
		idleEndAfter:   90 * time.Second,
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/health", s.health)
	mux.HandleFunc("GET /healthz", s.health)
	mux.HandleFunc("POST /v1/auth/register", s.register)
	mux.HandleFunc("POST /v1/auth/login", s.login)
	mux.HandleFunc("POST /v1/auth/refresh", s.refresh)
	mux.HandleFunc("POST /v1/auth/logout", s.auth(s.logout))
	mux.HandleFunc("GET /v1/me", s.auth(s.getMe))
	mux.HandleFunc("PATCH /v1/me", s.auth(s.patchMe))
	mux.HandleFunc("GET /v1/me/onboarding", s.auth(s.getOnboarding))
	mux.HandleFunc("PUT /v1/me/onboarding", s.auth(s.putOnboarding))
	mux.HandleFunc("GET /v1/courses", s.auth(s.listCourses))
	mux.HandleFunc("GET /v1/courses/{slug}", s.auth(s.getCourse))
	mux.HandleFunc("GET /v1/lessons", s.auth(s.listLessons))
	mux.HandleFunc("GET /v1/lessons/{slug}", s.auth(s.getLesson))
	mux.HandleFunc("POST /v1/lessons/{slug}/attempts", s.auth(s.startAttempt))
	mux.HandleFunc("POST /v1/attempts/{id}/submit", s.auth(s.submitAttempt))
	mux.HandleFunc("GET /v1/me/progress", s.auth(s.getProgress))
	mux.HandleFunc("GET /v1/plans", s.listPlans)
	mux.HandleFunc("GET /v1/me/subscription", s.auth(s.getSubscription))
	mux.HandleFunc("GET /v1/me/quota/ledger", s.auth(s.quotaLedger))
	mux.HandleFunc("GET /v1/tutor/modes", s.auth(s.listTutorModes))
	mux.HandleFunc("GET /v1/tutor/scenarios", s.auth(s.listTutorScenarios))
	mux.HandleFunc("GET /v1/tutor/scenarios/{id}", s.auth(s.getTutorScenario))
	// Bootstrap slice (audit 2026-12-24): routes mobile loads right
	// after register/login; previously 404 -> false error toast.
	mux.HandleFunc("GET /v1/me/preferences", s.auth(s.getPreferences))
	mux.HandleFunc("PATCH /v1/me/preferences", s.auth(s.patchPreferences))
	mux.HandleFunc("GET /v1/vocabulary", s.auth(s.listVocabulary))
	mux.HandleFunc("GET /v1/vocabulary/{id}", s.auth(s.getVocabulary))
	mux.HandleFunc("GET /v1/me/saved-vocabulary", s.auth(s.listSavedVocabulary))
	mux.HandleFunc("PUT /v1/me/saved-vocabulary/{id}", s.auth(s.putSavedVocabulary))
	mux.HandleFunc("DELETE /v1/me/saved-vocabulary/{id}", s.auth(s.deleteSavedVocabulary))
	mux.HandleFunc("GET /v1/me/notifications", s.auth(s.listNotifications))
	mux.HandleFunc("POST /v1/me/notifications/read-all", s.auth(s.markAllNotificationsRead))
	mux.HandleFunc("POST /v1/me/notifications/{id}/read", s.auth(s.markNotificationRead))
	mux.HandleFunc("GET /v1/me/history", s.auth(s.listHistory))
	mux.HandleFunc("GET /v1/assessments/results", s.auth(s.listAssessmentResults))
	mux.HandleFunc("GET /v1/conversations", s.auth(s.listConversations))
	mux.HandleFunc("GET /v1/auth/sessions", s.auth(s.listAuthSessions))
	mux.HandleFunc("DELETE /v1/auth/sessions/{id}", s.auth(s.revokeAuthSession))
	mux.HandleFunc("PUT /v1/me/bookmarks/{id}", s.auth(s.putBookmark))
	mux.HandleFunc("DELETE /v1/me/bookmarks/{id}", s.auth(s.deleteBookmark))
	mux.HandleFunc("PUT /v1/me/writing-drafts/{id}", s.auth(s.putWritingDraft))
	mux.HandleFunc("POST /v1/reports", s.auth(s.createReport))
	mux.HandleFunc("POST /v1/me/consents", s.auth(s.postConsent))
	mux.HandleFunc("GET /v1/me/consents", s.auth(s.getConsents))
	mux.HandleFunc("POST /v1/voice/sessions", s.auth(s.createVoiceSession))
	mux.HandleFunc("GET /v1/voice/sessions/{id}", s.auth(s.getVoiceSession))
	mux.HandleFunc("GET /v1/voice/sessions/{id}/stream", s.voiceStream)
	mux.HandleFunc("POST /v1/voice/reservations", s.auth(s.createReservation))
	mux.HandleFunc("POST /v1/voice/reservations/{id}/heartbeat", s.auth(s.heartbeat))
	mux.HandleFunc("POST /v1/voice/reservations/{id}/settle", s.auth(s.settleReservation))
	mux.HandleFunc("POST /v1/webhooks/voice/{providerKey}", s.voiceWebhook)
	mux.HandleFunc("GET /v1/admin/providers", s.admin(s.listProviders))
	mux.HandleFunc("PUT /v1/admin/providers/{capability}/{providerKey}", s.admin(s.putProvider))
	mux.HandleFunc("PUT /v1/admin/providers/{capability}/{providerKey}/api-key", s.admin(s.putProviderKey))
	mux.HandleFunc("POST /v1/admin/users/{id}/grant-plan", s.admin(s.grantPlan))
	mux.HandleFunc("POST /v1/admin/users/{id}/revoke-plan", s.admin(s.revokePlan))
	mux.HandleFunc("GET /v1/admin/audit-log", s.admin(s.auditLog))
	mux.HandleFunc("POST /v1/auth/verify-email", s.auth(s.verifyEmail))
	mux.HandleFunc("POST /v1/auth/verify-email/resend", s.auth(s.resendVerification))
	mux.HandleFunc("POST /v1/auth/forgot-password", s.forgotPassword)
	mux.HandleFunc("POST /v1/auth/reset-password", s.resetPassword)
	mux.HandleFunc("POST /v1/auth/change-password", s.auth(s.changePassword))
	mux.HandleFunc("POST /v1/auth/reauth", s.auth(s.reauth))
	mux.HandleFunc("DELETE /v1/me", s.auth(s.deleteMe))
	mux.HandleFunc("GET /v1/milestones", s.auth(s.listMilestones))
	mux.HandleFunc("GET /v1/me/milestones", s.auth(s.listMyMilestones))
	mux.HandleFunc("GET /v1/faqs", s.listFaqs)
	mux.HandleFunc("GET /v1/legal/{doc}", s.getLegal)
	mux.HandleFunc("GET /v1/pronunciation/phrases", s.auth(s.listPronunciationPhrases))
	mux.HandleFunc("POST /v1/conversations", s.auth(s.createConversation))
	mux.HandleFunc("GET /v1/conversations/{id}", s.auth(s.getConversation))
	mux.HandleFunc("POST /v1/conversations/{id}/messages", s.auth(s.postConversationMessage))
	mux.HandleFunc("POST /v1/conversations/{id}/end", s.auth(s.endConversation))
	mux.HandleFunc("POST /v1/writing/feedback", s.auth(s.writingFeedback))
	mux.HandleFunc("GET /v1/assessments/types", s.auth(s.listAssessmentTypes))
	mux.HandleFunc("POST /v1/assessments/attempts", s.auth(s.startAssessmentAttempt))
	mux.HandleFunc("PUT /v1/assessments/attempts/{id}/answers/{qid}", s.auth(s.saveAssessmentAnswer))
	mux.HandleFunc("POST /v1/assessments/attempts/{id}/submit", s.auth(s.submitAssessmentAttempt))
	mux.HandleFunc("POST /v1/assessments/attempts/{id}/abandon", s.auth(s.abandonAssessmentAttempt))
	mux.HandleFunc("GET /v1/assessments/results/{id}", s.auth(s.getAssessmentResult))
	mux.HandleFunc("GET /v1/assessments/results/{id}/review", s.auth(s.reviewAssessmentResult))
	mux.HandleFunc("POST /v1/me/subscription/cancel", s.auth(s.cancelSubscription))
	mux.HandleFunc("POST /v1/me/subscription/uncancel", s.auth(s.uncancelSubscription))
	mux.HandleFunc("POST /v1/me/data-export", s.auth(s.requestDataExport))
	mux.HandleFunc("GET /v1/me/data-export/{id}", s.auth(s.getDataExport))
	mux.HandleFunc("GET /v1/me/data-export/{id}/download", s.downloadDataExport)
	mux.HandleFunc("POST /v1/me/lessons/{id}/start", s.auth(s.startLesson))
	mux.HandleFunc("PUT /v1/me/lessons/{id}/step", s.auth(s.saveLessonStep))
	mux.HandleFunc("POST /v1/me/lessons/{id}/complete", s.auth(s.completeLesson))
	mux.HandleFunc("GET /v1/me/bookmarks", s.auth(s.listBookmarks))
	mux.HandleFunc("GET /v1/me/writing-drafts/{id}", s.auth(s.getWritingDraft))
	mux.HandleFunc("GET /v1/me/skills/{skill}", s.auth(s.getSkillDetail))
	mux.HandleFunc("POST /v1/support/messages", s.auth(s.createSupportMessage))
	mux.HandleFunc("GET /v1/admin/support/messages", s.admin(s.listSupportMessages))
	// The voice stream upgrades to WebSocket, which needs
	// http.Hijacker; bufferedResponse (envelope wrapper) does not
	// implement it, so the stream path bypasses that wrapper.
	enveloped := withMuxErrorEnvelope(mux)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isVoiceStreamPath(r.URL.Path) {
			mux.ServeHTTP(w, r)
			return
		}
		enveloped.ServeHTTP(w, r)
	})
	return s.withRequestID(s.withCORS(handler))
}

func isVoiceStreamPath(path string) bool {
	return strings.HasPrefix(path, "/v1/voice/sessions/") &&
		strings.HasSuffix(path, "/stream")
}

// withMuxErrorEnvelope rewrites ServeMux's plain-text 404/405 responses
// (unknown route / wrong method) into the §1.1 error envelope, keeping
// the status. Handler-written responses pass through untouched.
func withMuxErrorEnvelope(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rec := &bufferedResponse{header: http.Header{}, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		plain := strings.HasPrefix(rec.header.Get("Content-Type"), "text/plain")
		if plain && (rec.status == http.StatusNotFound || rec.status == http.StatusMethodNotAllowed) {
			code, msg := "NOT_FOUND", "endpoint tidak ditemukan"
			if rec.status == http.StatusMethodNotAllowed {
				code, msg = "METHOD_NOT_ALLOWED", "metode tidak diizinkan untuk endpoint ini"
			}
			writeErr(w, r, rec.status, code, msg, nil)
			return
		}
		for k, vs := range rec.header {
			w.Header()[k] = vs
		}
		w.WriteHeader(rec.status)
		_, _ = w.Write(rec.body)
	})
}

type bufferedResponse struct {
	header http.Header
	status int
	body   []byte
}

func (b *bufferedResponse) Header() http.Header    { return b.header }
func (b *bufferedResponse) WriteHeader(status int) { b.status = status }
func (b *bufferedResponse) Write(p []byte) (int, error) {
	b.body = append(b.body, p...)
	return len(p), nil
}

// withCORS lets the browser (Expo web) build call the API cross-origin.
// Auth is a Bearer header, not cookies, so credentials are never allowed.
// Origins must match CORS_ALLOWED_ORIGINS exactly; outside production,
// localhost/127.0.0.1 origins (any port) are allowed for development.
func (s *Server) withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && s.corsOriginAllowed(origin) {
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Add("Vary", "Origin")
			h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			h.Set("Access-Control-Allow-Headers",
				"Authorization, Content-Type, Idempotency-Key, X-Request-Id, Accept-Language")
			h.Set("Access-Control-Expose-Headers", "X-Request-Id, Retry-After")
			h.Set("Access-Control-Max-Age", "600")
		}
		if r.Method == http.MethodOptions &&
			r.Header.Get("Access-Control-Request-Method") != "" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) corsOriginAllowed(origin string) bool {
	for _, allowed := range s.cfg.CORSAllowedOrigins {
		if origin == allowed {
			return true
		}
	}
	if s.cfg.Env == "production" {
		return false
	}
	host := origin
	if i := strings.Index(host, "://"); i >= 0 {
		host = host[i+3:]
	}
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	return host == "localhost" || host == "127.0.0.1" || host == "[::1]"
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	if err := s.pool.Ping(r.Context()); err != nil {
		writeErr(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "database tidak terjangkau", nil)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
}

// --- envelope / errors (04-api-contract.md §1.1) ---

type apiErr struct {
	status  int
	code    string
	message string
	details map[string]any
}

func (e *apiErr) Error() string { return e.code + ": " + e.message }

func errf(status int, code, msg string) *apiErr { return &apiErr{status, code, msg, nil} }

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, r *http.Request, status int, code, msg string, details map[string]any) {
	body := map[string]any{"error": map[string]any{
		"code": code, "message": msg, "requestId": requestID(r),
	}}
	if details != nil {
		body["error"].(map[string]any)["details"] = details
	}
	writeJSON(w, status, body)
}

func (s *Server) fail(w http.ResponseWriter, r *http.Request, err error) {
	var ae *apiErr
	if errors.As(err, &ae) {
		writeErr(w, r, ae.status, ae.code, ae.message, ae.details)
		return
	}
	s.log.Error("internal", "request_id", requestID(r), "err", err.Error())
	writeErr(w, r, http.StatusInternalServerError, "INTERNAL", "kesalahan internal", nil)
}

type ctxKey int

const (
	ctxRequestID ctxKey = iota
	ctxClaims
)

func requestID(r *http.Request) string {
	if v, ok := r.Context().Value(ctxRequestID).(string); ok {
		return v
	}
	return ""
}

func claims(r *http.Request) *platform.Claims {
	return r.Context().Value(ctxClaims).(*platform.Claims)
}

func (s *Server) withRequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-Id")
		if id == "" {
			id = "req_" + platform.NewUUID()
		}
		w.Header().Set("X-Request-Id", id)
		ctx := context.WithValue(r.Context(), ctxRequestID, id)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// auth: deny-by-default; also checks the session is still active so
// logout/revocation takes effect immediately.
func (s *Server) auth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tok := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		cl, err := s.cfg.VerifyAccess(tok, s.now())
		if err != nil || tok == "" {
			writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED", "token tidak valid atau kedaluwarsa", nil)
			return
		}
		var active bool
		err = s.pool.QueryRow(r.Context(),
			`SELECT EXISTS(SELECT 1 FROM auth_sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL)`,
			cl.SessionID, cl.Subject).Scan(&active)
		if err != nil || !active {
			writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED", "sesi telah dicabut", nil)
			return
		}
		ctx := context.WithValue(r.Context(), ctxClaims, cl)
		next(w, r.WithContext(ctx))
	}
}

func (s *Server) admin(next http.HandlerFunc) http.HandlerFunc {
	return s.auth(func(w http.ResponseWriter, r *http.Request) {
		if claims(r).Role != "admin" {
			writeErr(w, r, http.StatusForbidden, "FORBIDDEN", "khusus admin", nil)
			return
		}
		next(w, r)
	})
}

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "body tidak valid: "+err.Error(), nil)
		return false
	}
	return true
}

func pagination(r *http.Request) (cursor string, limit int) {
	limit = 20
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 1 && n <= 100 {
			limit = n
		}
	}
	return r.URL.Query().Get("cursor"), limit
}

func clientIP(r *http.Request) string {
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}

// rateLimiter: in-memory token window per key (single instance slice).
type rateLimiter struct {
	mu   sync.Mutex
	hits map[string][]time.Time
}

func newRateLimiter() *rateLimiter { return &rateLimiter{hits: map[string][]time.Time{}} }

func (rl *rateLimiter) allow(key string, max int, window time.Duration, now time.Time) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	cut := now.Add(-window)
	kept := rl.hits[key][:0]
	for _, t := range rl.hits[key] {
		if t.After(cut) {
			kept = append(kept, t)
		}
	}
	if len(kept) >= max {
		rl.hits[key] = kept
		return false
	}
	rl.hits[key] = append(kept, now)
	return true
}

func (s *Server) rateLimitAuth(w http.ResponseWriter, r *http.Request, email string) bool {
	now := s.now()
	if !s.rl.allow("ip:"+clientIP(r), 30, time.Minute, now) ||
		(email != "" && !s.rl.allow("email:"+email, 10, time.Minute, now)) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "terlalu banyak percobaan", nil)
		return false
	}
	return true
}

func audit(ctx context.Context, tx pgx.Tx, actorID, action, target string, detail map[string]any) error {
	raw, _ := json.Marshal(detail)
	var actor any
	if actorID != "" {
		actor = actorID
	}
	_, err := tx.Exec(ctx, `INSERT INTO audit_log(id,actor_id,action,target,detail) VALUES($1,$2,$3,$4,$5)`,
		platform.NewUUID(), actor, action, target, raw)
	return err
}

func iso(t time.Time) string { return t.UTC().Format(time.RFC3339) }

var errNotFound = errf(http.StatusNotFound, "NOT_FOUND", "tidak ditemukan")

func isNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

func fmtErr(format string, args ...any) error { return fmt.Errorf(format, args...) }

func jsonUnmarshalStrict(body []byte, v any) error {
	dec := json.NewDecoder(strings.NewReader(string(body)))
	dec.DisallowUnknownFields()
	return dec.Decode(v)
}
