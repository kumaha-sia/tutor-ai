package httpapi

// Analitik produk (docs/bmad/63-64): event client allowlist +
// consent analytics terkini wajib + property terstruktur pendek
// (tanpa PII/teks bebas, batch ditolak utuh bila ada yang invalid),
// dan agregat admin yang funnel/retensinya dihitung dari tabel
// operasional nyata, bukan hanya event client.

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

var analyticsEventNames = []string{
	"app_opened", "onboarding_started", "onboarding_completed",
	"lesson_started", "lesson_completed", "voice_started", "voice_completed",
	"paywall_viewed", "checkout_started", "premium_activated",
	"review_completed", "notification_opened",
	"trial_started", "trial_ended", "streak_freeze_used",
}

// recordServerAnalytics mencatat event aktivasi dari server
// (trial_started/trial_ended/streak_freeze_used) hanya bila consent
// analytics terkini ada — pola consent yang sama dengan event
// client; tanpa consent tidak ada baris analitik. Idempotency key
// deterministik membuat pencatatan sekali per kejadian.
func recordServerAnalytics(ctx context.Context, tx pgx.Tx, userID, name, idemKey string) error {
	if !currentConsent(ctx, tx, userID, "analytics") {
		return nil
	}
	_, err := tx.Exec(ctx, `INSERT INTO analytics_events
		(id,user_id,event_name,idempotency_key,properties)
		VALUES($1,$2,$3,$4,'{}') ON CONFLICT (user_id,idempotency_key) DO NOTHING`,
		platform.NewUUID(), userID, name, idemKey)
	return err
}

var analyticsEventAllowlist = func() map[string]bool {
	out := map[string]bool{}
	for _, name := range analyticsEventNames {
		out[name] = true
	}
	return out
}()

// Property yang disimpan: token pendek terstruktur saja. Termasuk
// kunci yang benar-benar dikirim klien mobile (docs/bmad/65:
// platform/locale/appVersion/surface/kind/deepLink + boolean
// firstCompletion/passed) — QA 67 menemukan kunci-kunci itu
// diterima 202 tapi dibuang diam-diam, jadi event kehilangan
// konteksnya tanpa sinyal apa pun ke klien.
var analyticsPropertyAllowlist = map[string]bool{
	"level": true, "lessonSlug": true, "plan": true, "provider": true,
	"durationBucket": true, "scoreBucket": true, "source": true,
	"platform": true, "locale": true, "appVersion": true,
	"surface": true, "kind": true, "deepLink": true,
	"firstCompletion": true, "passed": true,
}

// Kunci boolean mobile: disimpan sebagai "true"/"false".
var analyticsBoolProperties = map[string]bool{
	"firstCompletion": true, "passed": true,
}

// Nilai enum terkunci untuk property konteks (M3): source/surface/
// kind/deepLink hanya boleh nilai yang benar-benar diproduksi klien,
// bukan token bebas yang bisa menyelundupkan teks/PII terstruktur.
var analyticsEnumProperties = map[string]map[string]bool{
	"source": {
		"app": true, "home": true, "onboarding": true, "lesson": true,
		"voice": true, "review": true, "paywall": true, "checkout": true,
		"notification": true, "profile": true,
	},
	"surface": {
		"plan-overview": true, "plan-comparison": true, "home": true,
		"lesson": true, "voice": true, "review": true, "onboarding": true,
		"profile": true, "notifications": true, "subscription": true,
	},
	"kind": {
		"reminder": true, "streak": true, "review": true,
		"recommendation": true, "subscription": true, "payment": true,
		"product": true, "system": true,
	},
	"deepLink": {
		"inbox": true, "review": true, "subscription": true, "home": true,
	},
}

var (
	// Nilai property hanya token pendek terstruktur: email, kalimat
	// bebas, transkrip, dan PII lain tidak lolos pola ini.
	analyticsPropertyValueRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:/+\-]{0,63}$`)
	analyticsIdemKeyRe       = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:\-]{0,127}$`)
)

const (
	maxAnalyticsBatch    = 50
	maxAnalyticsBodyByte = 64 << 10
)

type analyticsEventReq struct {
	IdempotencyKey string                     `json:"idempotencyKey"`
	Name           string                     `json:"name"`
	Properties     map[string]json.RawMessage `json:"properties"`
	// Alias wire klien mobile (docs/bmad/65): eventId/eventName.
	EventID   string `json:"eventId"`
	EventName string `json:"eventName"`
}

// normalized mengembalikan (nama, idempotencyKey, properties tersimpan).
// Hanya property allowlist terkunci yang disimpan (lessonId->lessonSlug,
// planId->plan); property lain dibuang, tidak pernah disimpan.
// Nilai property tersimpan wajib string token pendek; PII/teks bebas
// di sana membuat ok=false dan seluruh batch ditolak.
func (ev analyticsEventReq) normalized() (name, key string, props map[string]string, badProps []string) {
	name = ev.Name
	if name == "" {
		name = ev.EventName
	}
	key = ev.IdempotencyKey
	if key == "" {
		key = ev.EventID
	}
	props = map[string]string{}
	for rawKey, rawValue := range ev.Properties {
		storedKey := rawKey
		switch rawKey {
		case "lessonId":
			storedKey = "lessonSlug"
		case "planId":
			storedKey = "plan"
		}
		if !analyticsPropertyAllowlist[storedKey] {
			continue // dibuang, tidak disimpan
		}
		var value string
		if analyticsBoolProperties[storedKey] {
			var b bool
			if err := json.Unmarshal(rawValue, &b); err == nil {
				if b {
					value = "true"
				} else {
					value = "false"
				}
			}
		}
		if value == "" {
			enum, isEnum := analyticsEnumProperties[storedKey]
			if err := json.Unmarshal(rawValue, &value); err != nil ||
				!analyticsPropertyValueRe.MatchString(value) ||
				(storedKey == "level" && !validLevels[value]) ||
				(isEnum && !enum[value]) ||
				(analyticsBoolProperties[storedKey] && value != "true" && value != "false") {
				badProps = append(badProps, rawKey)
				continue
			}
		}
		props[storedKey] = value
	}
	return name, key, props, badProps
}

// postAnalyticsEvents menerima batch event. Timestamp selalu server
// (created_at DB); replay idempotencyKey yang sama dihitung
// duplicates, bukan baris baru.
func (s *Server) postAnalyticsEvents(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	if !s.rl.allow("analytics:"+userID, 120, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many requests", nil)
		return
	}
	if ct := r.Header.Get("Content-Type"); ct != "" &&
		!hasJSONContentType(ct) {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR",
			"Content-Type must be application/json", nil)
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxAnalyticsBodyByte))
	if err != nil {
		writeErr(w, r, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE",
			"Request body is too large", nil)
		return
	}
	var req struct {
		Events []analyticsEventReq `json:"events"`
	}
	if err := jsonUnmarshalStrict(raw, &req); err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid request body", nil)
		return
	}
	// Consent dicek sebelum validasi isi: tanpa consent analytics
	// terkini tidak ada event yang diterima sama sekali.
	if !currentConsent(r.Context(), s.pool, userID, "analytics") {
		writeErr(w, r, http.StatusForbidden, "CONSENT_REQUIRED",
			"Analytics consent is required", map[string]any{"kind": "analytics"})
		return
	}
	fields := map[string]string{}
	if len(req.Events) == 0 || len(req.Events) > maxAnalyticsBatch {
		fields["events"] = "Must contain between 1 and 50 events"
	}
	type normalizedEvent struct {
		name, key string
		props     map[string]string
	}
	normalized := make([]normalizedEvent, 0, len(req.Events))
	for i, ev := range req.Events {
		prefix := "events." + strconv.Itoa(i)
		name, key, props, badProps := ev.normalized()
		if !analyticsEventAllowlist[name] {
			fields[prefix+".name"] = "Unknown analytics event"
		}
		if !analyticsIdemKeyRe.MatchString(key) {
			fields[prefix+".idempotencyKey"] = "A short idempotency key is required"
		}
		for _, bad := range badProps {
			fields[prefix+".properties."+bad] = "Must be a short structured value"
		}
		normalized = append(normalized, normalizedEvent{name, key, props})
	}
	if len(fields) > 0 {
		s.fail(w, r, validationErr(fields))
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	accepted := 0
	for _, ev := range normalized {
		rawProps, _ := json.Marshal(ev.props)
		tag, err := tx.Exec(ctx, `INSERT INTO analytics_events
			(id,user_id,event_name,idempotency_key,properties)
			VALUES($1,$2,$3,$4,$5) ON CONFLICT (user_id,idempotency_key) DO NOTHING`,
			platform.NewUUID(), userID, ev.name, ev.key, rawProps)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		accepted += int(tag.RowsAffected())
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusAccepted, map[string]any{
		"accepted": accepted, "duplicates": len(req.Events) - accepted,
	})
}

func hasJSONContentType(ct string) bool {
	return strings.HasPrefix(strings.ToLower(ct), "application/json")
}

// --- admin analytics ---

// adminAnalytics: funnel cohort terdaftar dalam jendela (days hari
// kalender UTC termasuk hari ini) dari tabel operasional, retensi
// exact-day D1/D7/D30 dari daily_activity (rate disupresi bila
// eligible < 5), event counts/users, seri harian, agregat push.
func (s *Server) adminAnalytics(w http.ResponseWriter, r *http.Request) {
	days := 30
	if v := r.URL.Query().Get("days"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 365 {
			writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR",
				"days must be an integer between 1 and 365", nil)
			return
		}
		days = n
	}
	ctx := r.Context()
	now := s.now().UTC()
	from := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC).
		AddDate(0, 0, -(days - 1))

	// Funnel cohort: registered -> onboardingCompleted ->
	// lessonCompleted -> voiceCompleted -> premiumPaid.
	var registered, onboarded, lessonDone, voiceDone, premiumPaid int
	err := s.pool.QueryRow(ctx, `SELECT
		COUNT(*),
		COUNT(*) FILTER (WHERE EXISTS(SELECT 1 FROM learner_profiles p
			WHERE p.user_id=u.id AND (p.onboarding_status='selesai'
				OR p.onboarding_completed_at IS NOT NULL))),
		COUNT(*) FILTER (WHERE EXISTS(SELECT 1 FROM lesson_progress lp
			WHERE lp.user_id=u.id AND lp.state='selesai')),
		COUNT(*) FILTER (WHERE EXISTS(SELECT 1 FROM voice_sessions vs
			WHERE vs.user_id=u.id AND vs.status IN ('ended','cutoff')
			  AND COALESCE(vs.settled_seconds,vs.active_seconds)>0)),
		COUNT(*) FILTER (WHERE EXISTS(SELECT 1 FROM payment_orders po
			WHERE po.user_id=u.id AND po.paid_at IS NOT NULL
			  AND po.status<>'refunded'))
		FROM users u
		WHERE u.role='learner' AND u.created_at>=$1 AND u.created_at<=$2`,
		from, now).Scan(&registered, &onboarded, &lessonDone, &voiceDone, &premiumPaid)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	step := func(key string, count, previous int) map[string]any {
		var fromPrev, fromRegistered any
		if previous > 0 {
			fromPrev = float64(count) / float64(previous)
		}
		if registered > 0 {
			fromRegistered = float64(count) / float64(registered)
		}
		return map[string]any{
			"key": key, "count": count,
			"conversionFromPrevious":   fromPrev,
			"conversionFromRegistered": fromRegistered,
		}
	}
	funnel := []map[string]any{
		step("registered", registered, registered),
		step("onboardingCompleted", onboarded, registered),
		step("lessonCompleted", lessonDone, onboarded),
		step("voiceCompleted", voiceDone, lessonDone),
		step("premiumPaid", premiumPaid, voiceDone),
	}
	var premiumActive, trialActive int
	if err := s.pool.QueryRow(ctx, `SELECT
		COUNT(DISTINCT user_id) FILTER (WHERE source<>'trial'),
		COUNT(DISTINCT user_id) FILTER (WHERE source='trial')
		FROM entitlements WHERE plan_slug<>'free' AND revoked_at IS NULL
		  AND starts_at<=$1 AND ends_at>$1`, now).Scan(&premiumActive, &trialActive); err != nil {
		s.fail(w, r, err)
		return
	}

	// Retensi exact-day: aktif tepat N hari sesudah tanggal daftar
	// (UTC). Kohort = learner yang hari ke-N-nya jatuh dalam
	// jendela (daftar di [from-N, hari ini-N]), jadi D30 bermakna
	// juga pada days=30. Rate disupresi (null) bila eligible < 5
	// supaya angka kecil tidak dibaca sebagai persentase pasti.
	retention := []map[string]any{}
	for _, n := range []int{1, 7, 30} {
		var eligible, retained int
		err := s.pool.QueryRow(ctx, `SELECT
			COUNT(*),
			COUNT(*) FILTER (WHERE EXISTS(SELECT 1 FROM daily_activity da
					WHERE da.user_id=u.id
					  AND da.activity_date=(u.created_at AT TIME ZONE 'UTC')::date + $3::int))
			FROM users u
			WHERE u.role='learner' AND u.created_at>=$1 AND u.created_at<=$2
			  AND (u.created_at AT TIME ZONE 'UTC')::date + $3::int <= $4::date`,
			from.AddDate(0, 0, -n), now, n, now.Format("2006-01-02")).Scan(&eligible, &retained)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		var rate any
		suppressed := eligible < 5
		if !suppressed {
			rate = float64(retained) / float64(eligible)
		}
		retention = append(retention, map[string]any{
			"day": n, "eligible": eligible, "retained": retained,
			"rate": rate, "suppressed": suppressed,
		})
	}

	// Event counts/users dalam jendela (semua nama allowlist, nol
	// tetap tampil supaya bentuk respons stabil).
	eventCounts := map[string]map[string]any{}
	for _, name := range analyticsEventNames {
		eventCounts[name] = map[string]any{"name": name, "eventName": name, "count": 0, "users": 0}
	}
	rows, err := s.pool.Query(ctx, `SELECT event_name,COUNT(*),COUNT(DISTINCT user_id)
		FROM analytics_events WHERE created_at>=$1 AND created_at<=$2
		GROUP BY event_name`, from, now)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for rows.Next() {
		var name string
		var count, users int
		if err := rows.Scan(&name, &count, &users); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		eventCounts[name] = map[string]any{"name": name, "eventName": name, "count": count, "users": users}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	events := []map[string]any{}
	for _, name := range analyticsEventNames {
		events = append(events, eventCounts[name])
	}

	// Seri harian: registrasi + pengguna aktif (daily_activity,
	// tanggal lokal learner) + event analitik + penyelesaian
	// lesson/voice/payment per tanggal UTC (pengguna unik/hari).
	type dayCounts struct {
		registrations, activeUsers, analyticsEvents  int
		lessonCompleted, voiceCompleted, premiumPaid int
	}
	byDay := map[string]*dayCounts{}
	dayOf := func(t time.Time) *dayCounts {
		key := t.UTC().Format("2006-01-02")
		if byDay[key] == nil {
			byDay[key] = &dayCounts{}
		}
		return byDay[key]
	}
	seriesQueries := []struct {
		sql   string
		apply func(*dayCounts, int)
	}{
		{`SELECT (created_at AT TIME ZONE 'UTC')::date,COUNT(*) FROM users
		  WHERE role='learner' AND created_at>=$1 AND created_at<=$2 GROUP BY 1`,
			func(d *dayCounts, n int) { d.registrations = n }},
		{`SELECT activity_date,COUNT(DISTINCT user_id) FROM daily_activity
		  WHERE activity_date>=$1::date AND activity_date<=$2::date GROUP BY 1`,
			func(d *dayCounts, n int) { d.activeUsers = n }},
		{`SELECT (created_at AT TIME ZONE 'UTC')::date,COUNT(*) FROM analytics_events
		  WHERE created_at>=$1 AND created_at<=$2 GROUP BY 1`,
			func(d *dayCounts, n int) { d.analyticsEvents = n }},
		{`SELECT (completed_at AT TIME ZONE 'UTC')::date,COUNT(DISTINCT user_id)
		  FROM lesson_progress WHERE state='selesai'
		    AND completed_at>=$1 AND completed_at<=$2 GROUP BY 1`,
			func(d *dayCounts, n int) { d.lessonCompleted = n }},
		{`SELECT (ended_at AT TIME ZONE 'UTC')::date,COUNT(DISTINCT user_id)
		  FROM voice_sessions WHERE status IN ('ended','cutoff')
		    AND COALESCE(settled_seconds,active_seconds)>0
		    AND ended_at>=$1 AND ended_at<=$2 GROUP BY 1`,
			func(d *dayCounts, n int) { d.voiceCompleted = n }},
		{`SELECT (paid_at AT TIME ZONE 'UTC')::date,COUNT(DISTINCT user_id)
		  FROM payment_orders WHERE paid_at IS NOT NULL AND status<>'refunded'
		    AND paid_at>=$1 AND paid_at<=$2 GROUP BY 1`,
			func(d *dayCounts, n int) { d.premiumPaid = n }},
	}
	for _, q := range seriesQueries {
		rows, err := s.pool.Query(ctx, q.sql, from, now)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		for rows.Next() {
			var day time.Time
			var count int
			if err := rows.Scan(&day, &count); err != nil {
				rows.Close()
				s.fail(w, r, err)
				return
			}
			q.apply(dayOf(day), count)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	dailySeries := []map[string]any{}
	for i := 0; i < days; i++ {
		day := from.AddDate(0, 0, i)
		counts := byDay[day.Format("2006-01-02")]
		if counts == nil {
			counts = &dayCounts{}
		}
		dailySeries = append(dailySeries, map[string]any{
			"date":       day.Format("2006-01-02"),
			"registered": counts.registrations, "registrations": counts.registrations,
			"activeUsers": counts.activeUsers, "analyticsEvents": counts.analyticsEvents,
			"lessonCompleted": counts.lessonCompleted,
			"voiceCompleted":  counts.voiceCompleted,
			"premiumPaid":     counts.premiumPaid,
		})
	}

	// Agregat push dalam jendela + perangkat kini + ready provider.
	pushByStatus := map[string]int{"pending": 0, "sending": 0, "sent": 0, "failed": 0, "skipped": 0}
	pushByProvider := map[string]map[string]int{}
	skipReasons := map[string]int{}
	rows, err = s.pool.Query(ctx, `SELECT provider,status,skip_reason,COUNT(*)
		FROM push_deliveries WHERE created_at>=$1 AND created_at<=$2
		GROUP BY provider,status,skip_reason`, from, now)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for rows.Next() {
		var provider, status, skipReason string
		var count int
		if err := rows.Scan(&provider, &status, &skipReason, &count); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		pushByStatus[status] += count
		if pushByProvider[provider] == nil {
			pushByProvider[provider] = map[string]int{}
		}
		pushByProvider[provider][status] += count
		if skipReason != "" {
			skipReasons[skipReason] += count
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	pushByKind := map[string]int{}
	rows, err = s.pool.Query(ctx, `SELECT n.kind,COUNT(*) FROM push_deliveries d
		JOIN notifications n ON n.id=d.notification_id
		WHERE d.created_at>=$1 AND d.created_at<=$2 GROUP BY n.kind`, from, now)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for rows.Next() {
		var kind string
		var count int
		if err := rows.Scan(&kind, &count); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		pushByKind[kind] = count
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	var receiptErrors, devicesActive, devicesRevoked, devicesInvalid int
	if err := s.pool.QueryRow(ctx, `SELECT
		(SELECT COUNT(*) FROM push_deliveries
			WHERE receipt_status='error' AND created_at>=$1 AND created_at<=$2),
		(SELECT COUNT(*) FROM push_devices WHERE status='active'),
		(SELECT COUNT(*) FROM push_devices WHERE status='revoked'),
		(SELECT COUNT(*) FROM push_devices WHERE status='invalid')`,
		from, now).Scan(&receiptErrors, &devicesActive, &devicesRevoked, &devicesInvalid); err != nil {
		s.fail(w, r, err)
		return
	}
	configs := s.loadPushProviderConfigs(ctx, s.pool)
	providers := []map[string]any{}
	for _, key := range []string{expoProviderKey, fcmProviderKey} {
		cfg := configs[key]
		providers = append(providers, map[string]any{
			"providerKey": key, "enabled": cfg.Enabled, "ready": cfg.ready(),
		})
	}

	// Pendaftaran per atribusi UTM first-touch (doc 84): grup nyata
	// dari kolom users.utm_* dalam jendela yang sama dengan funnel.
	// Source kosong = daftar langsung/tanpa kampanye (termasuk user
	// sebelum migrasi 0034 dan pendaftaran native); UI melabelinya,
	// server tidak mengarang nama source.
	registrationsBySource := []map[string]any{}
	rows, err = s.pool.Query(ctx, `SELECT utm_source,utm_medium,utm_campaign,COUNT(*)
		FROM users
		WHERE role='learner' AND created_at>=$1 AND created_at<=$2
		GROUP BY utm_source,utm_medium,utm_campaign
		ORDER BY COUNT(*) DESC, utm_source, utm_medium, utm_campaign`, from, now)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for rows.Next() {
		var source, medium, campaign string
		var count int
		if err := rows.Scan(&source, &medium, &campaign, &count); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		registrationsBySource = append(registrationsBySource, map[string]any{
			"source": source, "medium": medium, "campaign": campaign,
			"registrations": count,
		})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}

	// Bentuk respons melayani kontrak docs/bmad/64 sekaligus
	// pembacaan halaman admin (docs/bmad/66): funnel/retention
	// sebagai objek hitungan + steps/buckets rinci di dalamnya.
	writeJSON(w, http.StatusOK, map[string]any{
		"generatedAt": iso(now),
		"days":        days,
		"window": map[string]any{
			"days": days, "from": iso(from), "to": iso(now),
		},
		"funnel": map[string]any{
			"registered":          registered,
			"onboardingCompleted": onboarded,
			"lessonCompleted":     lessonDone,
			"voiceCompleted":      voiceDone,
			"premiumPaid":         premiumPaid,
			"premiumActive":       premiumActive,
			"trialActive":         trialActive,
			"steps":               funnel,
		},
		"premiumActive": premiumActive,
		"trialActive":   trialActive,
		"retention": map[string]any{
			"d1": retention[0], "d7": retention[1], "d30": retention[2],
			"buckets": retention,
		},
		"events":      events,
		"daily":       dailySeries,
		"dailySeries": dailySeries,
		// Doc 84: pendaftaran per source/medium/campaign UTM.
		"registrationsBySource": registrationsBySource,
		"push": map[string]any{
			"configured":         anyPushReady(configs),
			"providers":          providers,
			"deliveriesByStatus": pushByStatus,
			"byStatus":           pushByStatus,
			"byProvider":         pushByProvider,
			"byKind":             pushByKind,
			"skipReasons":        skipReasons,
			"receiptErrors":      receiptErrors,
			"devices":            devicesActive + devicesRevoked + devicesInvalid,
			"activeDevices":      devicesActive,
			"deviceCounts": map[string]any{
				"active": devicesActive, "revoked": devicesRevoked, "invalid": devicesInvalid,
			},
		},
		"notes": []string{
			"Funnel cohort = learner terdaftar dalam jendela; langkah sesudahnya dari tabel operasional (onboarding status, lesson_progress selesai, voice_sessions ended/cutoff >0 detik, payment_orders paid).",
			"Retensi exact-day dari daily_activity terhadap tanggal daftar UTC; kohort = hari ke-N jatuh dalam jendela; rate disupresi bila eligible < 5.",
			"Event analitik hanya dari pengguna dengan consent analytics terkini saat event diterima; bukan denominator funnel.",
			"Delivery skipped tidak pernah dikirim (mis. provider belum konfigurasi); sent = diterima provider, receipt error dicatat terpisah.",
			"Pendaftaran per source = atribusi UTM first-touch dari landing saat register (doc 84); source kosong berarti langsung/tanpa kampanye, bukan data hilang yang dikarang.",
		},
	})
}
