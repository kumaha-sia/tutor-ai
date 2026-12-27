package httpapi

// Push notifikasi (docs/bmad/63-64): registrasi perangkat, status,
// enqueue delivery dari notify(), scheduler reminder/streak/review,
// dan worker outbox claim/retry/receipt. Inbox selalu dibuat notify();
// push hanya untuk perangkat aktif yang kategorinya diizinkan
// preferensi (+ marketing consent untuk product). Provider belum
// konfigurasi = delivery skipped/not_configured, tidak pernah
// diklaim terkirim.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// --- preferensi + consent ---

type notificationPrefs struct {
	Reminders       bool
	Recommendations bool
	Subscription    bool
	ProductUpdates  bool
	ReminderTime    string // HH:MM lokal learner
	DailyGoalMin    int
}

// defaultNotificationPrefs: satu sumber default yang sama dengan UI
// mobile (DEFAULT_NOTIFICATION_PREFS di domain/format.ts): reminder
// 19:00, productUpdates OFF (marketing opt-in, tidak pernah default
// on). DailyGoalMin 0 = belum diatur di preferences (fallback
// daily_target_minutes profil, lalu 20).
func defaultNotificationPrefs() notificationPrefs {
	return notificationPrefs{
		Reminders: true, Recommendations: true, Subscription: true,
		ProductUpdates: false, ReminderTime: "19:00", DailyGoalMin: 0,
	}
}

// deepLinkForKind memetakan kind notifikasi ke deep link allowlist
// mobile (pushCore.ts PushDeepLink). Payload push wajib membawa
// deepLink ini; tanpa itu tap notifikasi diabaikan klien (H1).
func deepLinkForKind(kind string) string {
	switch kind {
	case "review":
		return "review"
	case "subscription", "payment":
		return "subscription"
	case "product", "system":
		return "inbox"
	default: // reminder, streak, recommendation
		return "home"
	}
}

type rowQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func loadNotificationPrefs(ctx context.Context, q rowQuerier, userID string) notificationPrefs {
	prefs := defaultNotificationPrefs()
	var raw []byte
	if err := q.QueryRow(ctx, `SELECT prefs FROM user_preferences WHERE user_id=$1`,
		userID).Scan(&raw); err != nil {
		return prefs
	}
	var doc map[string]any
	if json.Unmarshal(raw, &doc) != nil {
		return prefs
	}
	if notif, ok := doc["notifications"].(map[string]any); ok {
		if v, ok := notif["reminders"].(bool); ok {
			prefs.Reminders = v
		}
		if v, ok := notif["recommendations"].(bool); ok {
			prefs.Recommendations = v
		}
		if v, ok := notif["subscription"].(bool); ok {
			prefs.Subscription = v
		}
		if v, ok := notif["productUpdates"].(bool); ok {
			prefs.ProductUpdates = v
		}
		if v, ok := notif["reminderTime"].(string); ok && reminderTimeRe.MatchString(v) {
			prefs.ReminderTime = v
		}
	}
	if learning, ok := doc["learning"].(map[string]any); ok {
		if v, ok := learning["dailyGoalMinutes"].(float64); ok && v > 0 {
			prefs.DailyGoalMin = int(v)
		}
	}
	return prefs
}

// currentConsent: consent terakhir untuk kind itu, granted, dan
// policy_version masih versi terkini (teks lama bukan consent kini).
func currentConsent(ctx context.Context, q rowQuerier, userID, kind string) bool {
	var granted bool
	var version string
	err := q.QueryRow(ctx, `SELECT granted,policy_version FROM consents
		WHERE user_id=$1 AND kind=$2 ORDER BY recorded_at DESC LIMIT 1`,
		userID, kind).Scan(&granted, &version)
	if err != nil || !granted {
		return false
	}
	current, known := consentPolicyVersion(kind)
	return known && version == current
}

// pushCategoryAllowed memetakan kind notifikasi ke preferensi:
// reminders (reminder/streak/review, dan recommendation yang juga
// wajib recommendations on), subscription (subscription/payment),
// product (productUpdates + marketing consent). Kind system adalah
// transaksional (welcome, milestone, export-ready): tidak digerbangi
// marketing/preferensi kategori, hanya izin perangkat itu sendiri.
func pushCategoryAllowed(kind string, prefs notificationPrefs, marketingConsent bool) bool {
	switch kind {
	case "system":
		return true
	case "reminder", "streak", "review":
		return prefs.Reminders
	case "recommendation":
		return prefs.Reminders && prefs.Recommendations
	case "subscription", "payment":
		return prefs.Subscription
	case "product":
		return prefs.ProductUpdates && marketingConsent
	}
	return false
}

// --- konfigurasi provider ---

// loadPushProviderConfigs membaca baris push_notifications dan
// mendekripsi key server-side. Key yang tidak terbaca diperlakukan
// sebagai belum konfigurasi (delivery skipped, bukan kirim buta).
func (s *Server) loadPushProviderConfigs(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}) map[string]pushProviderConfig {
	out := map[string]pushProviderConfig{}
	rows, err := q.Query(ctx, `SELECT provider_key,model,enabled,
		cost_per_minute_micro_usd,daily_budget_micro_usd,api_key_ciphertext
		FROM provider_configs WHERE capability=$1`, pushCapability)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var cfg pushProviderConfig
		var ciphertext []byte
		if err := rows.Scan(&cfg.ProviderKey, &cfg.Model, &cfg.Enabled,
			&cfg.CostMicro, &cfg.BudgetMicro, &ciphertext); err != nil {
			continue
		}
		if len(ciphertext) > 0 {
			if plain, err := s.cfg.DecryptSecret(ciphertext); err == nil {
				cfg.APIKey = plain
				cfg.HasKey = true
			}
		}
		out[cfg.ProviderKey] = cfg
	}
	return out
}

func anyPushReady(configs map[string]pushProviderConfig) bool {
	for _, cfg := range configs {
		if cfg.ready() {
			return true
		}
	}
	return false
}

// enqueuePushDeliveries membuat satu delivery per perangkat aktif
// pengguna di transaksi notify() yang sama. Kategori yang mati /
// tanpa marketing consent = tidak ada delivery sama sekali; provider
// belum ready = delivery skipped/not_configured (tercatat jujur di
// agregat admin, inbox tetap jalan).
func (s *Server) enqueuePushDeliveries(ctx context.Context, tx pgx.Tx,
	userID, notificationID, kind string) error {
	prefs := loadNotificationPrefs(ctx, tx, userID)
	marketing := kind == "product" && currentConsent(ctx, tx, userID, "marketing")
	if !pushCategoryAllowed(kind, prefs, marketing) {
		return nil
	}
	rows, err := tx.Query(ctx, `SELECT id,provider FROM push_devices
		WHERE user_id=$1 AND status='active' AND enabled=true AND permission='granted'`,
		userID)
	if err != nil {
		return err
	}
	type device struct{ id, provider string }
	var devices []device
	for rows.Next() {
		var d device
		if err := rows.Scan(&d.id, &d.provider); err != nil {
			rows.Close()
			return err
		}
		devices = append(devices, d)
	}
	rows.Close()
	if err := rows.Err(); err != nil || len(devices) == 0 {
		return err
	}
	configs := s.loadPushProviderConfigs(ctx, tx)
	for _, d := range devices {
		cfg := configs[deviceProviderKey(d.provider)]
		status, skipReason := "pending", ""
		if !cfg.ready() {
			status, skipReason = "skipped", "not_configured"
		}
		if _, err := tx.Exec(ctx, `INSERT INTO push_deliveries
			(id,notification_id,device_id,user_id,provider,status,skip_reason,dedupe_key,next_attempt_at)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (dedupe_key) DO NOTHING`,
			platform.NewUUID(), notificationID, d.id, userID, d.provider,
			status, skipReason, notificationID+":"+d.id, s.now()); err != nil {
			return err
		}
	}
	return nil
}

// --- endpoint perangkat ---

var (
	expoTokenRe = regexp.MustCompile(`^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$`)
	fcmTokenRe  = regexp.MustCompile(`^[A-Za-z0-9_:.\-]{20,1000}$`)
	uuidRe      = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
)

const maxPushDevicesPerUser = 10

type pushDeviceReq struct {
	Token      string `json:"token"`
	Provider   string `json:"provider"`
	Platform   string `json:"platform"`
	Permission string `json:"permission"`
	Enabled    *bool  `json:"enabled"`
	// Metadata opsional dari klien mobile (docs/bmad/65).
	DeviceName string `json:"deviceName"`
	AppVersion string `json:"appVersion"`
	Locale     string `json:"locale"`
	Timezone   string `json:"timezone"`
}

// pushTokenLast4: 4 karakter terakhir isi token. Token Expo berbentuk
// ExponentPushToken[...], jadi kurung tutup tidak ikut (QA 67:
// sebelumnya last4 tampil "111]" — bukan 4 karakter token).
func pushTokenLast4(token string) string {
	inner := strings.TrimSuffix(token, "]")
	if len(inner) <= 4 {
		return inner
	}
	return inner[len(inner)-4:]
}

// putPushDevice registrasi/refresh token: idempoten per token hash,
// token yang sama pindah ke pengguna yang login terakhir, cap 10
// perangkat aktif per pengguna (tertua di-revoke). Token tidak
// pernah dikembalikan; hanya last4.
func (s *Server) putPushDevice(w http.ResponseWriter, r *http.Request) {
	var req pushDeviceReq
	if !decode(w, r, &req) {
		return
	}
	userID := claims(r).Subject
	if !s.rl.allow("push-device:"+userID, 60, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many requests", nil)
		return
	}
	token := strings.TrimSpace(req.Token)
	fields := map[string]string{}
	provider := req.Provider
	isExpo := expoTokenRe.MatchString(token)
	switch {
	case token == "" || len(token) > 4096 || strings.ContainsAny(token, " \t\r\n"):
		fields["token"] = "A valid push token is required"
	case isExpo:
		if provider == "" {
			provider = "expo"
		} else if provider != "expo" {
			fields["provider"] = "Expo tokens must use provider expo"
		}
	default:
		if provider == "" {
			provider = "fcm"
		} else if provider != "fcm" {
			fields["provider"] = "Native tokens must use provider fcm"
		}
		if provider == "fcm" && !fcmTokenRe.MatchString(token) {
			fields["token"] = "A valid push token is required"
		}
	}
	if req.Platform != "ios" && req.Platform != "android" {
		fields["platform"] = "Must be ios or android"
	}
	permission := req.Permission
	if permission == "" {
		permission = "granted"
	}
	if permission != "granted" && permission != "denied" && permission != "undetermined" {
		fields["permission"] = "Must be granted, denied, or undetermined"
	}
	if len(req.DeviceName) > 80 {
		fields["deviceName"] = "Device name is too long"
	}
	if len(req.AppVersion) > 32 {
		fields["appVersion"] = "App version is too long"
	}
	if req.Timezone != "" {
		if _, err := time.LoadLocation(req.Timezone); err != nil {
			fields["timezone"] = "Unknown timezone"
		}
	}
	if len(fields) > 0 {
		s.fail(w, r, validationErr(fields))
		return
	}
	enabled := permission == "granted" && (req.Enabled == nil || *req.Enabled)
	ciphertext, err := s.cfg.EncryptSecret(token)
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
	// Serialisasi per pengguna supaya cap 10 tidak balapan.
	if _, err := tx.Exec(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	now := s.now()
	var deviceID string
	err = tx.QueryRow(ctx, `INSERT INTO push_devices
		(id,user_id,session_id,provider,platform,token_ciphertext,token_hash,
		 token_last4,permission,device_name,app_version,enabled,status,
		 last_seen_at,created_at,updated_at)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'active',$13,$13,$13)
		ON CONFLICT (token_hash) DO UPDATE SET
		 user_id=EXCLUDED.user_id, session_id=EXCLUDED.session_id,
		 provider=EXCLUDED.provider, platform=EXCLUDED.platform,
		 token_ciphertext=EXCLUDED.token_ciphertext,
		 token_last4=EXCLUDED.token_last4, permission=EXCLUDED.permission,
		 device_name=EXCLUDED.device_name, app_version=EXCLUDED.app_version,
		 enabled=EXCLUDED.enabled, status='active',
		 revoked_at=NULL, invalid_at=NULL,
		 last_seen_at=EXCLUDED.last_seen_at, updated_at=EXCLUDED.updated_at
		RETURNING id`,
		platform.NewUUID(), userID, claims(r).SessionID, provider, req.Platform,
		ciphertext, platform.HashToken(token), pushTokenLast4(token),
		permission, strings.TrimSpace(req.DeviceName), strings.TrimSpace(req.AppVersion),
		enabled, now).Scan(&deviceID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// Cap: revoke perangkat aktif tertua (selain yang baru ini).
	var active int
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM push_devices
		WHERE user_id=$1 AND status='active'`, userID).Scan(&active); err != nil {
		s.fail(w, r, err)
		return
	}
	if active > maxPushDevicesPerUser {
		rows, err := tx.Query(ctx, `SELECT id FROM push_devices
			WHERE user_id=$1 AND status='active' AND id<>$2
			ORDER BY last_seen_at ASC, created_at ASC LIMIT $3`,
			userID, deviceID, active-maxPushDevicesPerUser)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		var evict []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err == nil {
				evict = append(evict, id)
			}
		}
		rows.Close()
		for _, id := range evict {
			if err := revokePushDeviceByID(ctx, tx, id, now); err != nil {
				s.fail(w, r, err)
				return
			}
		}
	}
	if req.Timezone != "" {
		// Timezone perangkat adalah timezone learner untuk scheduler.
		if _, err := tx.Exec(ctx, `UPDATE learner_profiles
			SET timezone=$2,updated_at=now() WHERE user_id=$1`,
			userID, req.Timezone); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	configs := s.loadPushProviderConfigs(ctx, tx)
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id": deviceID, "provider": provider, "platform": req.Platform,
		"permission": permission, "enabled": enabled, "status": "active",
		"deviceName": strings.TrimSpace(req.DeviceName),
		"appVersion": strings.TrimSpace(req.AppVersion),
		"tokenLast4": pushTokenLast4(token), "lastSeenAt": iso(now),
		"configured":     configs[deviceProviderKey(provider)].ready(),
		"pushConfigured": anyPushReady(configs),
	})
}

// deletePushDevice mencabut perangkat sendiri. Respons selalu sama
// (tanpa oracle): id milik orang lain / tidak ada / malformed tidak
// bisa dibedakan dari yang berhasil dicabut.
func (s *Server) deletePushDevice(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if uuidRe.MatchString(id) {
		ctx := r.Context()
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		defer tx.Rollback(ctx)
		var owned string
		err = tx.QueryRow(ctx, `SELECT id FROM push_devices
			WHERE id=$1 AND user_id=$2 FOR UPDATE`, id, claims(r).Subject).Scan(&owned)
		if err == nil {
			if err := revokePushDeviceByID(ctx, tx, id, s.now()); err != nil {
				s.fail(w, r, err)
				return
			}
			if err := tx.Commit(ctx); err != nil {
				s.fail(w, r, err)
				return
			}
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "revoked": true})
}

// getPushStatus: konfigurasi provider (ready jujur), perangkat
// sendiri (metadata tanpa token), dan preferensi notifikasi.
func (s *Server) getPushStatus(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := claims(r).Subject
	configs := s.loadPushProviderConfigs(ctx, s.pool)
	providers := []string{} // provider_key yang ready (kontrak mobile)
	providerDetails := []map[string]any{}
	for _, key := range []string{expoProviderKey, fcmProviderKey} {
		cfg := configs[key]
		if cfg.ready() {
			providers = append(providers, key)
		}
		providerDetails = append(providerDetails, map[string]any{
			"providerKey": key, "enabled": cfg.Enabled, "ready": cfg.ready(),
		})
	}
	rows, err := s.pool.Query(ctx, `SELECT id,provider,platform,permission,
		enabled,status,token_last4,device_name,app_version,last_seen_at,created_at
		FROM push_devices WHERE user_id=$1 AND status<>'revoked'
		ORDER BY last_seen_at DESC`, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	devices := []map[string]any{}
	for rows.Next() {
		var id, provider, platformName, permission, status, last4 string
		var deviceName, appVersion string
		var enabled bool
		var lastSeen, created time.Time
		if err := rows.Scan(&id, &provider, &platformName, &permission,
			&enabled, &status, &last4, &deviceName, &appVersion, &lastSeen, &created); err != nil {
			s.fail(w, r, err)
			return
		}
		devices = append(devices, map[string]any{
			"id": id, "provider": provider, "platform": platformName,
			"permission": permission, "enabled": enabled, "status": status,
			"deviceName": deviceName, "appVersion": appVersion,
			"tokenLast4": last4, "lastSeenAt": iso(lastSeen), "createdAt": iso(created),
		})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	prefs := loadNotificationPrefs(ctx, s.pool, userID)
	writeJSON(w, http.StatusOK, map[string]any{
		"configured":      anyPushReady(configs),
		"providers":       providers,
		"providerDetails": providerDetails,
		"devices":         devices,
		"preferences": map[string]any{
			"reminders": prefs.Reminders, "recommendations": prefs.Recommendations,
			"subscription": prefs.Subscription, "productUpdates": prefs.ProductUpdates,
			"reminderTime": prefs.ReminderTime,
		},
	})
}

// --- pencabutan perangkat ---

func cancelPendingDeliveries(ctx context.Context, tx pgx.Tx, deviceIDsSQL string, args ...any) error {
	_, err := tx.Exec(ctx, `UPDATE push_deliveries
		SET status='skipped',skip_reason='device_revoked',updated_at=now()
		WHERE status='pending' AND device_id IN (`+deviceIDsSQL+`)`, args...)
	return err
}

func revokePushDeviceByID(ctx context.Context, tx pgx.Tx, deviceID string, now time.Time) error {
	if err := cancelPendingDeliveries(ctx, tx, `SELECT $1::uuid`, deviceID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE push_devices
		SET status='revoked',enabled=false,revoked_at=$2,updated_at=$2
		WHERE id=$1 AND status<>'revoked'`, deviceID, now)
	return err
}

// revokePushDevicesForSession: logout / cabut sesi mencabut
// perangkat yang terdaftar dari sesi itu.
func revokePushDevicesForSession(ctx context.Context, tx pgx.Tx, sessionID string, now time.Time) error {
	if err := cancelPendingDeliveries(ctx, tx,
		`SELECT id FROM push_devices WHERE session_id=$1`, sessionID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE push_devices
		SET status='revoked',enabled=false,revoked_at=$2,updated_at=$2
		WHERE session_id=$1 AND status='active'`, sessionID, now)
	return err
}

// revokePushDevicesExceptSession: cabut semua sesi lain ikut
// mencabut perangkat sesi-sesi itu; sesi kini tetap.
func revokePushDevicesExceptSession(ctx context.Context, tx pgx.Tx, userID, keepSessionID string, now time.Time) error {
	if err := cancelPendingDeliveries(ctx, tx,
		`SELECT id FROM push_devices WHERE user_id=$1 AND session_id IS DISTINCT FROM $2::uuid`,
		userID, keepSessionID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE push_devices
		SET status='revoked',enabled=false,revoked_at=$3,updated_at=$3
		WHERE user_id=$1 AND session_id IS DISTINCT FROM $2::uuid AND status='active'`,
		userID, keepSessionID, now)
	return err
}

// --- scheduler reminder / streak / review ---

func learnerLocation(tz string) *time.Location {
	if tz != "" {
		if loc, err := time.LoadLocation(tz); err == nil {
			return loc
		}
	}
	return time.UTC
}

// evaluateReminderNudges adalah produsen bersama scheduler background
// dan lazy inbox read: pada/lewat reminderTime lokal learner,
// sekali per hari lokal (dedupe key sama, jadi tidak dobel),
// hanya bila goal hari ini belum tercapai. Streak-at-risk (>=2 hari,
// kemarin aktif, hari ini belum) menggantikan reminder generik;
// review due adalah nudge terpisah di jam yang sama.
func (s *Server) evaluateReminderNudges(ctx context.Context, userID string) error {
	prefs := loadNotificationPrefs(ctx, s.pool, userID)
	if !prefs.Reminders {
		return nil
	}
	var tz, uiLanguage, locale string
	var dailyTarget int
	_ = s.pool.QueryRow(ctx, `SELECT p.timezone,p.daily_target_minutes,
		COALESCE(p.ui_language,''),COALESCE(u.locale,'')
		FROM learner_profiles p JOIN users u ON u.id=p.user_id
		WHERE p.user_id=$1`, userID).Scan(&tz, &dailyTarget, &uiLanguage, &locale)
	if tz == "" {
		// Timezone belum diketahui: tunggu sampai perangkat/onboarding
		// melaporkannya. Reminder pada jam UTC bisa jatuh tengah malam
		// lokal learner (L3).
		return nil
	}
	if _, err := time.LoadLocation(tz); err != nil {
		return nil
	}
	goalMin := prefs.DailyGoalMin
	if goalMin <= 0 && dailyTarget > 0 {
		goalMin = dailyTarget
	}
	if goalMin <= 0 {
		goalMin = 20
	}
	loc := learnerLocation(tz)
	nowLocal := s.now().In(loc)
	var hh, mm int
	if _, err := fmt.Sscanf(prefs.ReminderTime, "%d:%d", &hh, &mm); err != nil {
		hh, mm = 19, 0
	}
	if nowLocal.Hour()*60+nowLocal.Minute() < hh*60+mm {
		return nil // belum jamnya di timezone learner
	}
	dayStart := time.Date(nowLocal.Year(), nowLocal.Month(), nowLocal.Day(), 0, 0, 0, 0, loc)
	localDate := nowLocal.Format("2006-01-02")
	var todaySeconds, dueReviews int
	if err := s.pool.QueryRow(ctx, `SELECT
		COALESCE((SELECT SUM(duration_seconds) FROM learning_activity_events
			WHERE user_id=$1 AND created_at>=$2),0),
		(SELECT COUNT(*) FROM vocabulary_reviews
			WHERE user_id=$1 AND due_at<=$3)`,
		userID, dayStart, s.now()).Scan(&todaySeconds, &dueReviews); err != nil {
		return err
	}
	// Streak freeze lazy di scheduler: kemarin terlewat diselamatkan
	// sebelum streak-at-risk dihitung (notifikasi freeze terpisah).
	if tx, err := s.pool.Begin(ctx); err == nil {
		if _, ferr := s.maybeApplyStreakFreeze(ctx, tx, userID, loc); ferr != nil {
			_ = tx.Rollback(ctx)
			return ferr
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
	} else {
		return err
	}
	goalMet := todaySeconds >= goalMin*60
	streak := 0
	if !goalMet {
		rows, err := s.pool.Query(ctx, `SELECT activity_date::text FROM daily_activity
			WHERE user_id=$1 AND activity_date>=$2::date`,
			userID, nowLocal.AddDate(0, 0, -62).Format("2006-01-02"))
		if err != nil {
			return err
		}
		activity := map[string]bool{}
		for rows.Next() {
			var d string
			if err := rows.Scan(&d); err == nil {
				activity[d] = true
			}
		}
		rows.Close()
		if err := freezeDates(ctx, s.pool, userID, activity); err != nil {
			return err
		}
		if !activity[localDate] {
			streak = streakDays(activity, s.now(), loc)
		}
	}
	// Produsen recommendation (M4): satu per hari lokal dari adaptive
	// recommendation yang sama dengan GET /v1/me/adaptive, hanya bila
	// toggle recommendations on dan belum dibuat hari ini (cek dedupe
	// dulu supaya komputasi mastery tidak jalan tiap tick).
	recTitle, recBody := "", ""
	if prefs.Recommendations {
		var exists bool
		_ = s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM notifications
			WHERE user_id=$1 AND dedupe_key=$2)`,
			userID, "recommendation:"+localDate).Scan(&exists)
		if !exists {
			if title, body, ok := s.recommendationNudge(ctx, userID,
				storedLang("", uiLanguage, locale)); ok {
				recTitle, recBody = title, body
			}
		}
	}
	if goalMet && dueReviews == 0 && recTitle == "" {
		return nil
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if !goalMet {
		if streak >= 2 {
			if _, err := s.notifyDeduped(ctx, tx, userID, "streak",
				"streak:"+localDate, "Your streak is at risk",
				fmt.Sprintf("You have a %d-day streak. A short lesson today keeps it alive.", streak)); err != nil {
				return err
			}
		} else {
			if _, err := s.notifyDeduped(ctx, tx, userID, "reminder",
				"reminder:"+localDate, "Time for today's English",
				"A short lesson keeps your streak alive."); err != nil {
				return err
			}
		}
	}
	if dueReviews > 0 {
		if _, err := s.notifyDeduped(ctx, tx, userID, "review",
			"review:"+localDate, "Vocabulary review due",
			fmt.Sprintf("%d words are ready to review.", dueReviews)); err != nil {
			return err
		}
	}
	if recTitle != "" {
		if _, err := s.notifyDeduped(ctx, tx, userID, "recommendation",
			"recommendation:"+localDate, recTitle, recBody); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// recommendationNudge mengambil rekomendasi adaptive teratas learner
// (mastery + path yang sama dengan endpoint adaptive) dan
// merendernya sebagai notifikasi. ok=false bila path selesai /
// tidak ada lesson yang bisa direkomendasikan.
func (s *Server) recommendationNudge(ctx context.Context, userID, lang string) (string, string, bool) {
	if lang == "" {
		lang = langID
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", "", false
	}
	defer tx.Rollback(ctx)
	var estimatedLevel string
	if err := tx.QueryRow(ctx, `SELECT estimated_level FROM learner_profiles
		WHERE user_id=$1`, userID).Scan(&estimatedLevel); err != nil {
		return "", "", false
	}
	req := (&http.Request{}).WithContext(ctx)
	mastery, err := s.loadMastery(req, tx, userID)
	if err != nil {
		return "", "", false
	}
	lessons, err := s.loadPathLessons(req, tx, userID)
	if err != nil {
		return "", "", false
	}
	premium, err := s.isPremiumUser(ctx, tx, userID)
	if err != nil {
		return "", "", false
	}
	unlockedRank, err := s.unlockedLevelRank(ctx, tx, userID, estimatedLevel)
	if err != nil {
		return "", "", false
	}
	recs := recommendLessons(lessons, mastery, estimatedLevel, unlockedRank, premium, lang, 1)
	if len(recs) == 0 {
		return "", "", false
	}
	title, _ := recs[0]["title"].(string)
	reason, _ := recs[0]["reason"].(string)
	if title == "" {
		return "", "", false
	}
	head := pick(lang, "Rekomendasi untukmu", "Recommended for you")
	body := title
	if reason != "" {
		body = title + " — " + reason
	}
	return head, body, true
}

const pushSchedulerBatch = 1000

// schedulePushNotifications berjalan tiap tick StartBackground untuk
// learner yang reminders-nya tidak mati. Dedupe per hari lokal
// membuat tick 30 detik aman. Rotasi adil (L2): keyset cursor per
// proses melanjutkan sesudah pengguna terakhir tick sebelumnya dan
// membungkus ke awal, jadi >1000 learner tidak starvation di urutan
// created_at yang sama tiap tick.
func (s *Server) schedulePushNotifications(ctx context.Context) {
	s.pushCursorMu.Lock()
	cursor := s.pushCursor
	s.pushCursorMu.Unlock()
	userIDs, err := s.pushSchedulerCandidates(ctx, cursor, pushSchedulerBatch)
	if err != nil {
		s.log.Error("push scheduler candidates", "err", err.Error())
		return
	}
	if len(userIDs) < pushSchedulerBatch && cursor != "" {
		// Bungkus ke awal supaya sisa batch terisi pengguna pertama.
		more, err := s.pushSchedulerCandidates(ctx, "", pushSchedulerBatch-len(userIDs))
		if err == nil {
			seen := map[string]bool{}
			for _, id := range userIDs {
				seen[id] = true
			}
			for _, id := range more {
				if !seen[id] {
					userIDs = append(userIDs, id)
				}
			}
		}
	}
	if len(userIDs) > 0 {
		s.pushCursorMu.Lock()
		s.pushCursor = userIDs[len(userIDs)-1]
		s.pushCursorMu.Unlock()
	}
	for _, userID := range userIDs {
		if ctx.Err() != nil {
			return
		}
		if err := s.evaluateReminderNudges(ctx, userID); err != nil {
			s.log.Error("push scheduler", "user_id", userID, "err", err.Error())
		}
	}
}

// pushSchedulerCandidates mengambil batch learner berikutnya sesudah
// cursor (id), urutan id stabil untuk keyset rotation.
func (s *Server) pushSchedulerCandidates(ctx context.Context, cursor string, limit int) ([]string, error) {
	rows, err := s.pool.Query(ctx, `SELECT u.id FROM users u
		LEFT JOIN user_preferences up ON up.user_id=u.id
		WHERE u.role='learner'
		  AND COALESCE(up.prefs->'notifications'->>'reminders','true')<>'false'
		  AND ($1='' OR u.id > $1::uuid)
		ORDER BY u.id LIMIT $2`, cursor, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var userIDs []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			userIDs = append(userIDs, id)
		}
	}
	return userIDs, rows.Err()
}

// --- worker outbox ---

const maxPushAttempts = 5

// processPushDeliveries claim delivery jatuh tempo (SKIP LOCKED,
// claim basi >5 menit diambil alih), lalu kirim satu per satu.
// Preferensi/consent/perangkat/konfigurasi dicek ulang saat kirim:
// opt-out sesudah enqueue tetap menghentikan pengiriman.
func (s *Server) processPushDeliveries(ctx context.Context) {
	now := s.now()
	rows, err := s.pool.Query(ctx, `UPDATE push_deliveries
		SET status='sending',claimed_at=$1,attempts=attempts+1,updated_at=$1
		WHERE id IN (
			SELECT id FROM push_deliveries
			WHERE (status='pending' AND next_attempt_at<=$1)
			   OR (status='sending' AND claimed_at < $1 - interval '5 minutes')
			ORDER BY next_attempt_at LIMIT 50 FOR UPDATE SKIP LOCKED
		) RETURNING id,attempts`, now)
	if err != nil {
		s.log.Error("push claim", "err", err.Error())
		return
	}
	type claim struct {
		id       string
		attempts int
	}
	var claims []claim
	for rows.Next() {
		var c claim
		if err := rows.Scan(&c.id, &c.attempts); err == nil {
			claims = append(claims, c)
		}
	}
	rows.Close()
	for _, c := range claims {
		if ctx.Err() != nil {
			return
		}
		s.deliverPush(ctx, c.id, c.attempts)
	}
}

func (s *Server) finishDelivery(ctx context.Context, id, status, skipReason, lastError string) {
	_, _ = s.pool.Exec(ctx, `UPDATE push_deliveries
		SET status=$2,skip_reason=$3,last_error=$4,claimed_at=NULL,updated_at=$5
		WHERE id=$1 AND status='sending'`,
		id, status, skipReason, truncateErrText(lastError), s.now())
}

func truncateErrText(msg string) string {
	if len(msg) > 200 {
		return msg[:200]
	}
	return msg
}

func (s *Server) deliverPush(ctx context.Context, deliveryID string, attempts int) {
	var userID, provider, title, body, kind string
	var deviceID, deviceUserID, deviceStatus, permission string
	var deviceEnabled bool
	var tokenCiphertext []byte
	err := s.pool.QueryRow(ctx, `SELECT d.user_id,d.provider,d.device_id,
		n.title,n.body,n.kind,dev.user_id,dev.status,dev.enabled,dev.permission,
		dev.token_ciphertext
		FROM push_deliveries d
		JOIN notifications n ON n.id=d.notification_id
		JOIN push_devices dev ON dev.id=d.device_id
		WHERE d.id=$1`, deliveryID).Scan(&userID, &provider, &deviceID,
		&title, &body, &kind, &deviceUserID, &deviceStatus, &deviceEnabled,
		&permission, &tokenCiphertext)
	if err != nil {
		s.finishDelivery(ctx, deliveryID, "failed", "", "delivery context unreadable")
		return
	}
	var notificationID string
	_ = s.pool.QueryRow(ctx, `SELECT notification_id FROM push_deliveries WHERE id=$1`,
		deliveryID).Scan(&notificationID)
	switch {
	case deviceUserID != userID:
		s.finishDelivery(ctx, deliveryID, "skipped", "device_moved", "")
		return
	case deviceStatus != "active" || !deviceEnabled || permission != "granted":
		s.finishDelivery(ctx, deliveryID, "skipped", "device_revoked", "")
		return
	}
	prefs := loadNotificationPrefs(ctx, s.pool, userID)
	marketing := kind == "product" && currentConsent(ctx, s.pool, userID, "marketing")
	if !pushCategoryAllowed(kind, prefs, marketing) {
		s.finishDelivery(ctx, deliveryID, "skipped", "opted_out", "")
		return
	}
	configs := s.loadPushProviderConfigs(ctx, s.pool)
	cfg := configs[deviceProviderKey(provider)]
	if !cfg.ready() {
		s.finishDelivery(ctx, deliveryID, "skipped", "not_configured", "")
		return
	}
	if !s.claimPushBudget(ctx, cfg) {
		s.finishDelivery(ctx, deliveryID, "skipped", "budget_exceeded", "")
		return
	}
	token, err := s.cfg.DecryptSecret(tokenCiphertext)
	if err != nil {
		s.finishDelivery(ctx, deliveryID, "failed", "", "device token unreadable")
		return
	}
	ticketID, sendErr := s.pushSender.Send(ctx, cfg, pushMessage{
		Token: token, Title: title, Body: body, Kind: kind,
		NotificationID: notificationID, DeepLink: deepLinkForKind(kind),
	})
	now := s.now()
	if sendErr == nil {
		receiptStatus := "ok" // FCM: tidak ada receipt API
		if provider == "expo" && ticketID != "" {
			receiptStatus = "pending"
		}
		_, _ = s.pool.Exec(ctx, `UPDATE push_deliveries
			SET status='sent',sent_at=$2,provider_ticket_id=$3,receipt_status=$4,
			    last_error='',claimed_at=NULL,updated_at=$2
			WHERE id=$1 AND status='sending'`,
			deliveryID, now, ticketID, receiptStatus)
		return
	}
	var perr *pushSendError
	isPushErr := false
	if e, ok := sendErr.(*pushSendError); ok {
		perr, isPushErr = e, true
	}
	if isPushErr && perr.invalid {
		_, _ = s.pool.Exec(ctx, `UPDATE push_devices
			SET status='invalid',enabled=false,invalid_at=$2,updated_at=$2 WHERE id=$1`,
			deviceID, now)
		s.finishDelivery(ctx, deliveryID, "failed", "", sendErr.Error())
		return
	}
	retryable := !isPushErr || perr.retryable
	if retryable && attempts < maxPushAttempts {
		backoff := time.Duration(1<<(attempts-1)) * time.Minute
		if backoff > 30*time.Minute {
			backoff = 30 * time.Minute
		}
		_, _ = s.pool.Exec(ctx, `UPDATE push_deliveries
			SET status='pending',next_attempt_at=$2,last_error=$3,
			    claimed_at=NULL,updated_at=$4
			WHERE id=$1 AND status='sending'`,
			deliveryID, now.Add(backoff), truncateErrText(sendErr.Error()), now)
		return
	}
	s.finishDelivery(ctx, deliveryID, "failed", "", sendErr.Error())
}

// claimPushBudget menegakkan pagar harian provider_configs
// (cost/pesan x budget harian, on_budget_exceeded=reject): spend
// dicatat sebelum kirim, konservatif saat kirim gagal/retry.
func (s *Server) claimPushBudget(ctx context.Context, cfg pushProviderConfig) bool {
	if cfg.CostMicro <= 0 {
		return true
	}
	if cfg.BudgetMicro <= 0 || cfg.CostMicro > cfg.BudgetMicro {
		return false
	}
	var spent int64
	err := s.pool.QueryRow(ctx, `INSERT INTO provider_daily_spend
		(spend_date,capability,provider_key,spent_micro_usd)
		VALUES($1,$2,$3,$4)
		ON CONFLICT (spend_date,capability,provider_key) DO UPDATE
		SET spent_micro_usd=provider_daily_spend.spent_micro_usd+EXCLUDED.spent_micro_usd
		WHERE provider_daily_spend.spent_micro_usd+EXCLUDED.spent_micro_usd <= $5
		RETURNING spent_micro_usd`,
		s.now().UTC().Format("2006-01-02"), pushCapability, cfg.ProviderKey,
		cfg.CostMicro, cfg.BudgetMicro).Scan(&spent)
	return err == nil
}

// processPushReceipts memeriksa receipt Expo untuk delivery terkirim
// (receipt biasanya tersedia beberapa menit sesudah ticket);
// DeviceNotRegistered di receipt menonaktifkan perangkat.
func (s *Server) processPushReceipts(ctx context.Context) {
	now := s.now()
	rows, err := s.pool.Query(ctx, `SELECT id,device_id,provider_ticket_id
		FROM push_deliveries
		WHERE provider='expo' AND status='sent' AND receipt_status='pending'
		  AND provider_ticket_id<>''
		  AND ((receipt_checked_at IS NULL AND sent_at < $1::timestamptz - interval '1 minute')
		    OR receipt_checked_at < $1::timestamptz - interval '15 minutes')
		ORDER BY sent_at LIMIT 50`, now)
	if err != nil {
		s.log.Error("push receipts", "err", err.Error())
		return
	}
	type item struct{ id, deviceID, ticketID string }
	var items []item
	for rows.Next() {
		var it item
		if err := rows.Scan(&it.id, &it.deviceID, &it.ticketID); err == nil {
			items = append(items, it)
		}
	}
	rows.Close()
	if len(items) == 0 {
		return
	}
	configs := s.loadPushProviderConfigs(ctx, s.pool)
	cfg := configs[expoProviderKey]
	if !cfg.ready() {
		return
	}
	for _, it := range items {
		receipt, err := s.pushSender.Receipt(ctx, cfg, it.ticketID)
		if err != nil {
			continue
		}
		if !receipt.Done {
			_, _ = s.pool.Exec(ctx, `UPDATE push_deliveries
				SET receipt_checked_at=$2,updated_at=$2 WHERE id=$1`, it.id, s.now())
			continue
		}
		status := "ok"
		if receipt.Invalid || receipt.Detail != "ok" {
			status = "error"
		}
		_, _ = s.pool.Exec(ctx, `UPDATE push_deliveries
			SET receipt_status=$2,receipt_checked_at=$3,last_error=$4,updated_at=$3
			WHERE id=$1`, it.id, status, s.now(),
			truncateErrText(map[bool]string{true: "receipt " + receipt.Detail, false: ""}[status == "error"]))
		if receipt.Invalid {
			_, _ = s.pool.Exec(ctx, `UPDATE push_devices
				SET status='invalid',enabled=false,invalid_at=$2,updated_at=$2 WHERE id=$1`,
				it.deviceID, s.now())
		}
	}
}
