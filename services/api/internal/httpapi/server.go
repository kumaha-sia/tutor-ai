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
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/curriculum"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/voiceprovider"
)

type Server struct {
	cfg  *platform.Config
	pool *pgxpool.Pool
	log  *slog.Logger
	now  func() time.Time
	rl   *rateLimiter

	adapters   *voiceprovider.Registry
	payAdapter paymentAdapter // tests inject a fake gateway
	pushSender pushSender     // tests inject a fake Expo/FCM sender
	// pushCursor: keyset rotation scheduler push (L2, push.go).
	pushCursorMu sync.Mutex
	pushCursor   string
	live         *liveRegistry
	// mailSender, when set (tests), replaces the SMTP sender and
	// counts as configured delivery. Production uses env SMTP only.
	mailSender func(to, subject, body string) error
	// textBaseURL is the Gemini generateContent base (dev/test
	// override via cfg; production default in text_tutor.go).
	textBaseURL string
	textHTTP    *http.Client
	// curriculumDir holds the authored level files
	// (content/curriculum/<level>.json); tests point it at a
	// temp dir.
	curriculumDir string
	// Voice tunables (production defaults in New; tests shrink them).
	minSessionSecs int
	streamTokenTTL time.Duration
	wrapUpSecs     int
	heartbeatEvery time.Duration
	idleWarnAfter  time.Duration
	idleEndAfter   time.Duration
}

func New(cfg *platform.Config, pool *pgxpool.Pool) *Server {
	registry := voiceprovider.NewRegistry(
		voiceprovider.NewGemini(cfg.GeminiLiveWSURL),
		voiceprovider.NewOpenAI(cfg.OpenAIRealtimeWSURL),
		voiceprovider.NewDeepgram(cfg.DeepgramAgentWSURL),
	)
	registry.AddPronunciation(voiceprovider.NewAzure(cfg.AzureSpeechBaseURL))
	registry.AddTTS(voiceprovider.NewCartesia(cfg.CartesiaBaseURL))
	s := &Server{
		cfg: cfg, pool: pool, log: slog.Default(), now: time.Now, rl: newRateLimiter(),
		adapters:      registry,
		live:          newLiveRegistry(cfg.VoiceMaxConcurrent),
		textBaseURL:   cfg.GeminiTextBaseURL,
		textHTTP:      &http.Client{Timeout: 30 * time.Second},
		curriculumDir: curriculum.ResolveDir(cfg.CurriculumDir),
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
	// Push sender nyata membaca base URL dari cfg saat kirim dan jam
	// dari s.now (tes mengganti keduanya / inject fake utuh).
	s.pushSender = newHTTPPushSender(cfg, func() time.Time { return s.now() })
	return s
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/health", s.rateLimitedIP("health", 300, s.health))
	mux.HandleFunc("GET /healthz", s.rateLimitedIP("health", 300, s.liveness))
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
	mux.HandleFunc("GET /v1/me/adaptive", s.auth(s.getAdaptive))
	mux.HandleFunc("POST /v1/me/vocabulary-reviews/{id}", s.auth(s.postVocabularyReview))
	mux.HandleFunc("GET /v1/plans", s.rateLimitedIP("public", 120, s.listPlans))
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
	mux.HandleFunc("DELETE /v1/auth/sessions", s.auth(s.revokeAllAuthSessions))
	mux.HandleFunc("PUT /v1/me/bookmarks/{id}", s.auth(s.putBookmark))
	mux.HandleFunc("DELETE /v1/me/bookmarks/{id}", s.auth(s.deleteBookmark))
	mux.HandleFunc("PUT /v1/me/writing-drafts/{id}", s.auth(s.putWritingDraft))
	mux.HandleFunc("POST /v1/reports", s.auth(s.createReport))
	mux.HandleFunc("POST /v1/me/consents", s.auth(s.postConsent))
	mux.HandleFunc("GET /v1/me/consents", s.auth(s.getConsents))
	mux.HandleFunc("GET /v1/voice/availability", s.auth(s.voiceAvailability))
	mux.HandleFunc("POST /v1/voice/sessions", s.auth(s.createVoiceSession))
	mux.HandleFunc("GET /v1/voice/sessions/{id}", s.auth(s.getVoiceSession))
	mux.HandleFunc("GET /v1/voice/sessions/{id}/stream", s.voiceStream)
	mux.HandleFunc("POST /v1/voice/reservations", s.auth(s.createReservation))
	mux.HandleFunc("POST /v1/voice/reservations/{id}/heartbeat", s.auth(s.heartbeat))
	mux.HandleFunc("POST /v1/voice/reservations/{id}/settle", s.auth(s.settleReservation))
	mux.HandleFunc("POST /v1/webhooks/voice/{providerKey}", s.rateLimitedIP("webhook", 60, s.voiceWebhook))
	mux.HandleFunc("GET /v1/admin/overview", s.admin(s.adminOverview))
	mux.HandleFunc("GET /v1/admin/users", s.admin(s.adminListUsers))
	mux.HandleFunc("GET /v1/admin/providers", s.admin(s.listProviders))
	mux.HandleFunc("PUT /v1/admin/providers/{capability}/{providerKey}", s.admin(s.putProvider))
	mux.HandleFunc("PUT /v1/admin/providers/{capability}/{providerKey}/api-key", s.admin(s.putProviderKey))
	mux.HandleFunc("POST /v1/admin/users/{id}/grant-plan", s.admin(s.grantPlan))
	mux.HandleFunc("POST /v1/admin/users/{id}/revoke-plan", s.admin(s.revokePlan))
	mux.HandleFunc("GET /v1/admin/audit-log", s.admin(s.auditLog))
	mux.HandleFunc("GET /v1/admin/curriculum/status", s.admin(s.curriculumStatus))
	mux.HandleFunc("POST /v1/admin/curriculum/{level}/validate", s.admin(s.validateCurriculum))
	mux.HandleFunc("POST /v1/admin/curriculum/{level}/import", s.admin(s.importCurriculum))
	mux.HandleFunc("POST /v1/auth/verify-email", s.auth(s.verifyEmail))
	mux.HandleFunc("POST /v1/auth/verify-email/resend", s.auth(s.resendVerification))
	mux.HandleFunc("POST /v1/auth/forgot-password", s.forgotPassword)
	mux.HandleFunc("POST /v1/auth/reset-password", s.resetPassword)
	mux.HandleFunc("POST /v1/auth/change-password", s.auth(s.changePassword))
	mux.HandleFunc("POST /v1/auth/reauth", s.auth(s.reauth))
	mux.HandleFunc("DELETE /v1/me", s.auth(s.deleteMe))
	mux.HandleFunc("GET /v1/milestones", s.auth(s.listMilestones))
	mux.HandleFunc("GET /v1/me/milestones", s.auth(s.listMyMilestones))
	mux.HandleFunc("GET /v1/faqs", s.rateLimitedIP("public", 120, s.listFaqs))
	mux.HandleFunc("GET /v1/legal/{doc}", s.rateLimitedIP("public", 120, s.getLegal))
	mux.HandleFunc("GET /v1/pronunciation/phrases", s.auth(s.listPronunciationPhrases))
	mux.HandleFunc("POST /v1/pronunciation/assess", s.auth(s.assessPronunciation))
	mux.HandleFunc("POST /v1/tts/synthesize", s.auth(s.synthesizeTTS))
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
	mux.HandleFunc("POST /v1/me/subscription/checkout", s.auth(s.createCheckout))
	mux.HandleFunc("GET /v1/me/subscription/orders/{id}", s.auth(s.getPaymentOrder))
	mux.HandleFunc("POST /v1/webhooks/payments/midtrans", s.rateLimitedIP("webhook", 120, s.paymentWebhook))
	mux.HandleFunc("GET /v1/admin/payment-gateway", s.admin(s.adminPaymentConfig))
	mux.HandleFunc("PUT /v1/admin/payment-gateway", s.admin(s.adminPutPaymentConfig))
	mux.HandleFunc("GET /v1/admin/payments", s.admin(s.adminListPayments))
	mux.HandleFunc("POST /v1/admin/payments/{id}/refund", s.admin(s.adminRefundPayment))
	mux.HandleFunc("POST /v1/me/subscription/cancel", s.auth(s.cancelSubscription))
	mux.HandleFunc("POST /v1/me/subscription/uncancel", s.auth(s.uncancelSubscription))
	mux.HandleFunc("POST /v1/me/data-export", s.auth(s.requestDataExport))
	mux.HandleFunc("GET /v1/me/data-export/{id}", s.auth(s.getDataExport))
	mux.HandleFunc("GET /v1/me/data-export/{id}/download", s.downloadDataExport)
	mux.HandleFunc("POST /v1/me/lessons/{id}/start", s.auth(s.startLesson))
	mux.HandleFunc("PUT /v1/me/lessons/{id}/step", s.auth(s.saveLessonStep))
	mux.HandleFunc("PUT /v1/me/lessons/{id}/answers/{qid}", s.auth(s.saveLessonAnswer))
	mux.HandleFunc("DELETE /v1/me/lessons/{id}/answers", s.auth(s.clearLessonAnswers))
	mux.HandleFunc("POST /v1/me/lessons/{id}/complete", s.auth(s.completeLesson))
	mux.HandleFunc("GET /v1/me/bookmarks", s.auth(s.listBookmarks))
	mux.HandleFunc("GET /v1/me/writing-drafts/{id}", s.auth(s.getWritingDraft))
	mux.HandleFunc("GET /v1/me/skills/{skill}", s.auth(s.getSkillDetail))
	mux.HandleFunc("POST /v1/support/messages", s.auth(s.createSupportMessage))
	mux.HandleFunc("GET /v1/admin/support/messages", s.admin(s.listSupportMessages))
	// Push notifikasi + analitik produk (docs/bmad/63-64).
	mux.HandleFunc("PUT /v1/me/push-devices", s.auth(s.putPushDevice))
	mux.HandleFunc("DELETE /v1/me/push-devices/{id}", s.auth(s.deletePushDevice))
	mux.HandleFunc("GET /v1/me/push-status", s.auth(s.getPushStatus))
	mux.HandleFunc("POST /v1/analytics/events", s.auth(s.postAnalyticsEvents))
	mux.HandleFunc("GET /v1/admin/analytics", s.admin(s.adminAnalytics))
	// MFA admin TOTP toggle (default off; step-up per sesi).
	mux.HandleFunc("GET /v1/admin/mfa", s.adminMFAExempt(s.adminMFAStatus))
	mux.HandleFunc("POST /v1/admin/mfa/enroll", s.admin(s.adminMFAEnroll))
	mux.HandleFunc("POST /v1/admin/mfa/enroll/confirm", s.admin(s.adminMFAEnrollConfirm))
	mux.HandleFunc("POST /v1/admin/mfa/verify", s.adminMFAExempt(s.adminMFAVerify))
	mux.HandleFunc("POST /v1/admin/mfa/disable", s.admin(s.adminMFADisable))
	mux.HandleFunc("POST /v1/admin/mfa/recovery-codes", s.admin(s.adminMFARecoveryCodes))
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
	return s.withRequestID(s.withSecurityHeaders(s.withCORS(handler)))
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
			code, msg := "NOT_FOUND", "Endpoint not found"
			if rec.status == http.StatusMethodNotAllowed {
				code, msg = "METHOD_NOT_ALLOWED", "Method not allowed for this endpoint"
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

// health is readiness (database reachable); liveness never touches
// the database so an orchestrator can tell a wedged process from a
// database outage.
func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	if err := s.pool.Ping(r.Context()); err != nil {
		writeErr(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "Database unreachable", nil)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
}

func (s *Server) liveness(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
}

// withSecurityHeaders sets conservative headers on every API response.
// The API serves JSON (and one WebSocket upgrade), never HTML.
func (s *Server) withSecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		h.Set("Cache-Control", "no-store")
		if r.TLS != nil || s.forwardedProto(r) == "https" {
			h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		next.ServeHTTP(w, r)
	})
}

// forwardedProto returns X-Forwarded-Proto only when the immediate
// peer is a configured trusted proxy; otherwise "".
func (s *Server) forwardedProto(r *http.Request) string {
	if !s.cfg.IsTrustedProxy(remoteIP(r)) {
		return ""
	}
	proto := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Proto"), ",")[0])
	if proto == "https" || proto == "http" {
		return proto
	}
	return ""
}

func remoteIP(r *http.Request) net.IP {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	return net.ParseIP(host)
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

// writeErr is the single error-envelope boundary (docs/bmad/52):
// code/status/shape never change with language; message and
// details.fields are localized to the request language.
func writeErr(w http.ResponseWriter, r *http.Request, status int, code, msg string, details map[string]any) {
	lang := requestLang(r)
	body := map[string]any{"error": map[string]any{
		"code": code, "message": translate(lang, msg), "requestId": requestID(r),
	}}
	if details != nil {
		body["error"].(map[string]any)["details"] = translateDetails(lang, details)
	}
	writeJSON(w, status, body)
}

func (s *Server) fail(w http.ResponseWriter, r *http.Request, err error) {
	var ae *apiErr
	if errors.As(err, &ae) {
		writeErr(w, r, ae.status, ae.code, ae.message, ae.details)
		return
	}
	// PF07-S2: a malformed UUID in the path is a not-found, not a
	// 500 (Postgres 22P02 invalid_text_representation).
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "22P02" {
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "Not found", nil)
		return
	}
	s.log.Error("internal", "request_id", requestID(r), "err", err.Error())
	writeErr(w, r, http.StatusInternalServerError, "INTERNAL", "Internal error", nil)
}

type ctxKey int

const (
	ctxRequestID ctxKey = iota
	ctxClaims
	ctxClientIP
	ctxUserAgent
	ctxLang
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

func validRequestID(id string) bool {
	if id == "" || len(id) > 128 {
		return false
	}
	for _, c := range id {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' ||
			c == '-' || c == '_' || c == '.') {
			return false
		}
	}
	return true
}

func (s *Server) withRequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-Id")
		if !validRequestID(id) {
			id = "req_" + platform.NewUUID()
		}
		w.Header().Set("X-Request-Id", id)
		ctx := context.WithValue(r.Context(), ctxRequestID, id)
		// Audit rows record who acted from where (audit 47 M2).
		ctx = context.WithValue(ctx, ctxClientIP, s.clientIP(r))
		ua := r.UserAgent()
		if len(ua) > 512 {
			ua = ua[:512]
		}
		ctx = context.WithValue(ctx, ctxUserAgent, ua)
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
			writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED", "Token is invalid or has expired", nil)
			return
		}
		// Session must still be active, and the role is read fresh
		// from the database so demoting an admin takes effect
		// immediately instead of at access-token expiry.
		// Role is read fresh (demotion is immediate) and the stored
		// language preference rides along for i18n (docs/bmad/52):
		// appLanguage > ui_language > users.locale.
		var role, locale, uiLanguage, appLanguage string
		err = s.pool.QueryRow(r.Context(),
			`SELECT u.role,u.locale,COALESCE(p.ui_language,''),
			        COALESCE(up.prefs->'accessibility'->>'appLanguage','')
			 FROM auth_sessions s JOIN users u ON u.id=s.user_id
			 LEFT JOIN learner_profiles p ON p.user_id=u.id
			 LEFT JOIN user_preferences up ON up.user_id=u.id
			 WHERE s.id=$1 AND s.user_id=$2 AND s.revoked_at IS NULL`,
			cl.SessionID, cl.Subject).Scan(&role, &locale, &uiLanguage, &appLanguage)
		if err != nil {
			writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED", "This session was revoked", nil)
			return
		}
		cl.Role = role
		ctx := context.WithValue(r.Context(), ctxClaims, cl)
		if lang := storedLang(appLanguage, uiLanguage, locale); lang != "" {
			ctx = context.WithValue(ctx, ctxLang, lang)
		}
		next(w, r.WithContext(ctx))
	}
}

// admin adalah gerbang endpoint admin: auth + role admin + rate
// limit + step-up MFA. Bila MFA admin itu aktif dan sesi ini belum
// terverifikasi MFA, ditolak 403 MFA_REQUIRED — login tetap terbit
// sesi, verifikasi kode adalah langkah terpisah per sesi.
func (s *Server) admin(next http.HandlerFunc) http.HandlerFunc {
	return s.adminGate(next, true)
}

// adminMFAExempt sama seperti admin tanpa step-up MFA: hanya untuk
// GET /v1/admin/mfa (status) dan POST /v1/admin/mfa/verify, supaya
// admin yang belum terverifikasi bisa melihat status + verifikasi.
func (s *Server) adminMFAExempt(next http.HandlerFunc) http.HandlerFunc {
	return s.adminGate(next, false)
}

func (s *Server) adminGate(next http.HandlerFunc, requireMFA bool) http.HandlerFunc {
	return s.auth(func(w http.ResponseWriter, r *http.Request) {
		if claims(r).Role != "admin" {
			writeErr(w, r, http.StatusForbidden, "FORBIDDEN", "Admin only", nil)
			return
		}
		// Admin mutations/reads were unlimited (audit 47 M1).
		if !s.rl.allow("admin:"+claims(r).Subject, 120, time.Minute, s.now()) ||
			!s.rl.allow("admin-ip:"+s.clientIP(r), 300, time.Minute, s.now()) {
			w.Header().Set("Retry-After", "60")
			writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many admin requests", nil)
			return
		}
		if requireMFA {
			enabled, verified, err := s.mfaSessionState(r.Context(), claims(r).Subject, claims(r).SessionID)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			if enabled && !verified {
				writeErr(w, r, http.StatusForbidden, "MFA_REQUIRED",
					"MFA verification is required for this session", nil)
				return
			}
		}
		if r.Method == http.MethodGet {
			if action, ok := adminReadActions[r.URL.Path]; ok {
				s.auditAdminRead(w, r, action, next)
				return
			}
		}
		next(w, r)
	})
}

// rateLimitedIP bounds unauthenticated surfaces per client IP:
// public catalog/legal endpoints and the voice webhook
// (audit 47 M1/M10).
func (s *Server) rateLimitedIP(scope string, max int, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.rl.allow(scope+":"+s.clientIP(r), max, time.Minute, s.now()) {
			w.Header().Set("Retry-After", "60")
			writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many requests", nil)
			return
		}
		next(w, r)
	}
}

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if ct := r.Header.Get("Content-Type"); ct != "" &&
		!strings.HasPrefix(strings.ToLower(ct), "application/json") {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR",
			"Content-Type must be application/json", nil)
		return false
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		// Never echo parser internals to the client.
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid request body", nil)
		return false
	}
	if dec.More() {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR",
			"Request body must be a single JSON object", nil)
		return false
	}
	return true
}

// pagination parses limit/cursor. An invalid limit is a client error
// (ok=false), not a silent default.
func pagination(r *http.Request) (cursor string, limit int) {
	limit = 20
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 1 && n <= 100 {
			limit = n
		}
	}
	return r.URL.Query().Get("cursor"), limit
}

func paginationOK(w http.ResponseWriter, r *http.Request) (string, int, bool) {
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err != nil || n < 1 || n > 100 {
			writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR",
				"limit must be an integer between 1 and 100", nil)
			return "", 0, false
		}
	}
	cursor, limit := pagination(r)
	return cursor, limit, true
}

// timeCursor is the opaque composite cursor for (created_at DESC,
// id DESC) lists: "<rfc3339nano>|<id>". A bare timestamp (older
// clients) is still accepted.
func parseTimeCursor(cursor string) (time.Time, string, error) {
	if cursor == "" {
		return time.Time{}, "", nil
	}
	ts, id, _ := strings.Cut(cursor, "|")
	at, err := time.Parse(time.RFC3339Nano, ts)
	if err != nil {
		// Older cursors were whole-second RFC3339.
		at, err = time.Parse(time.RFC3339, ts)
		if err != nil {
			return time.Time{}, "", err
		}
	}
	return at, id, nil
}

func makeTimeCursor(at time.Time, id string) string {
	return at.UTC().Format(time.RFC3339Nano) + "|" + id
}

// clientIP is the rate-limit identity. X-Forwarded-For is believed
// only when the immediate peer is a configured trusted proxy; then
// the chain is walked right-to-left past trusted hops and the first
// untrusted address is the client. Without trusted proxies the
// header is ignored entirely (spoof-proof default).
func (s *Server) clientIP(r *http.Request) string {
	peer := remoteIP(r)
	if peer == nil {
		return r.RemoteAddr
	}
	if !s.cfg.IsTrustedProxy(peer) {
		return peer.String()
	}
	parts := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
	for i := len(parts) - 1; i >= 0; i-- {
		ip := net.ParseIP(strings.TrimSpace(parts[i]))
		if ip == nil {
			continue
		}
		if !s.cfg.IsTrustedProxy(ip) {
			return ip.String()
		}
	}
	return peer.String()
}

// rateLimiter: in-memory sliding window per key (single instance).
// Keys are evicted once their window empties and the whole map is
// swept periodically, so attacker-chosen keys (emails, IPs) cannot
// grow memory without bound.
type rateLimiter struct {
	mu        sync.Mutex
	hits      map[string][]time.Time
	maxWindow time.Duration
	lastSweep time.Time
}

func newRateLimiter() *rateLimiter { return &rateLimiter{hits: map[string][]time.Time{}} }

func (rl *rateLimiter) allow(key string, max int, window time.Duration, now time.Time) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	if window > rl.maxWindow {
		rl.maxWindow = window
	}
	if len(rl.hits) > 4096 && now.Sub(rl.lastSweep) > time.Minute {
		rl.lastSweep = now
		cut := now.Add(-rl.maxWindow)
		for k, times := range rl.hits {
			if len(times) == 0 || !times[len(times)-1].After(cut) {
				delete(rl.hits, k)
			}
		}
	}
	cut := now.Add(-window)
	kept := rl.hits[key][:0]
	for _, t := range rl.hits[key] {
		if t.After(cut) {
			kept = append(kept, t)
		}
	}
	if len(kept) >= max {
		if len(kept) == 0 {
			delete(rl.hits, key)
		} else {
			rl.hits[key] = kept
		}
		return false
	}
	rl.hits[key] = append(kept, now)
	return true
}

// rateLimitExpensive bounds costly provider/payment endpoints per
// account AND per IP (SECURITY_GATE item 5, docs/bmad/78): a valid
// account hammering voice/TTS/pronunciation/tutor/writing/checkout
// hits 429 before burning provider budget, and many accounts behind
// one IP (bot farm) hit the IP ceiling (3x the account ceiling).
// Quota/budget remain the daily cost fence; this is the burst fence.
func (s *Server) rateLimitExpensive(w http.ResponseWriter, r *http.Request, scope string, maxPerUser int) bool {
	if !s.rl.allow(scope+":"+claims(r).Subject, maxPerUser, time.Minute, s.now()) ||
		!s.rl.allow(scope+"-ip:"+s.clientIP(r), maxPerUser*3, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many requests", nil)
		return false
	}
	return true
}

// rateLimitUser is the shared per-account limiter for sensitive
// password-bearing endpoints (change/export/delete/reauth).
func (s *Server) rateLimitUser(w http.ResponseWriter, r *http.Request, scope, userID string, max int, window time.Duration) bool {
	if !s.rl.allow(scope+":"+userID, max, window, s.now()) ||
		!s.rl.allow(scope+"-ip:"+s.clientIP(r), max*3, window, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many attempts", nil)
		return false
	}
	return true
}

func (s *Server) rateLimitAuth(w http.ResponseWriter, r *http.Request, email string) bool {
	now := s.now()
	if !s.rl.allow("ip:"+s.clientIP(r), 30, time.Minute, now) ||
		(email != "" && !s.rl.allow("email:"+email, 10, time.Minute, now)) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many attempts", nil)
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
	ip, _ := ctx.Value(ctxClientIP).(string)
	ua, _ := ctx.Value(ctxUserAgent).(string)
	_, err := tx.Exec(ctx, `INSERT INTO audit_log(id,actor_id,action,target,detail,ip_address,user_agent)
		VALUES($1,$2,$3,$4,$5,$6,$7)`,
		platform.NewUUID(), actor, action, target, raw, ip, ua)
	return err
}

func iso(t time.Time) string { return t.UTC().Format(time.RFC3339) }

var errNotFound = errf(http.StatusNotFound, "NOT_FOUND", "Not found")

func isNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

func fmtErr(format string, args ...any) error { return fmt.Errorf(format, args...) }

func jsonUnmarshalStrict(body []byte, v any) error {
	dec := json.NewDecoder(strings.NewReader(string(body)))
	dec.DisallowUnknownFields()
	return dec.Decode(v)
}
