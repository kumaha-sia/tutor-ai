package httpapi

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// Admin: provider configuration per capability, encrypted write-only
// API keys, daily budget fence, manual entitlement grants, audit log.
// Every mutation is audited without secrets (PRD §4.8).

func (s *Server) listProviders(w http.ResponseWriter, r *http.Request) {
	out, err := s.providersJSON(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) providersJSON(r *http.Request) (map[string]any, error) {
	today := s.now().UTC().Truncate(24 * time.Hour)
	rows, err := s.pool.Query(r.Context(), `SELECT p.capability,p.provider_key,p.priority,p.enabled,
		p.model,p.voice,p.cost_per_minute_micro_usd,p.daily_budget_micro_usd,p.on_budget_exceeded,
		p.api_key_last4,p.api_key_ciphertext IS NOT NULL,
		COALESCE(d.spent_micro_usd,0),COALESCE(d.reserved_micro_usd,0)
		FROM provider_configs p LEFT JOIN provider_daily_spend d
		ON d.capability=p.capability AND d.provider_key=p.provider_key AND d.spend_date=$1
		ORDER BY p.capability,p.priority`, today)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byCap := map[string][]map[string]any{}
	order := []string{}
	for rows.Next() {
		var cap, key, model, voice, onBudget, last4 string
		var prio int
		var enabled, hasKey bool
		var cost, budget, spent, reserved int64
		if err := rows.Scan(&cap, &key, &prio, &enabled, &model, &voice, &cost, &budget,
			&onBudget, &last4, &hasKey, &spent, &reserved); err != nil {
			return nil, err
		}
		warning := budget > 0 && (spent+reserved)*100 >= budget*80
		if _, ok := byCap[cap]; !ok {
			order = append(order, cap)
		}
		masked := ""
		if last4 != "" {
			masked = "••••" + last4
		}
		// Honest readiness for the live path: a configured provider
		// without a compiled adapter is not a fallback.
		_, isRealtime := s.adapters.Get(key)
		hasAdapter := s.adapters.HasAdapter(key)
		keyConfigured := hasKey || ((key == "gemini_live" || key == "gemini_text") && s.cfg.GeminiAPIKey != "")
		readyForLive := enabled && isRealtime && keyConfigured && budget > 0 && cost > 0 &&
			s.adapters.ValidModelFor(key, model)
		// Text generation has no voice adapter; readiness is key +
		// model + budget. cost_per_minute is read as the per-request
		// estimate for this capability (ADR-5 alias below).
		ready := readyForLive
		if cap == pronCapability || cap == ttsCapability {
			ready = enabled && hasAdapter && keyConfigured && budget > 0 && cost > 0 &&
				s.adapters.ValidModelFor(key, model) && (cap != ttsCapability || voice != "")
		}
		if cap == textCapability {
			// Only gemini_text has a compiled text adapter; any
			// other row is never ready (its key is never routed).
			ready = key == "gemini_text" && enabled && keyConfigured && budget > 0 && cost > 0 && model != ""
		}
		if cap == pushCapability {
			// Adapter push terkompilasi (Expo + FCM HTTP v1).
			// Ready jujur: expo cukup enabled (access token
			// opsional); fcm wajib key service account + model
			// project id bukan placeholder seed.
			hasAdapter = key == expoProviderKey || key == fcmProviderKey
			ready = pushProviderReady(key, enabled, hasKey, model)
			readyForLive = false
		}
		byCap[cap] = append(byCap[cap], map[string]any{
			"providerKey": key, "priority": prio, "enabled": enabled,
			"model": model, "voice": voice, "costPerMinuteMicroUsd": cost,
			"dailyBudgetMicroUsd": budget, "onBudgetExceeded": onBudget,
			"apiKeyMasked": masked, "apiKeyConfigured": keyConfigured,
			"adapterRegistered": hasAdapter, "readyForLive": readyForLive, "ready": ready,
			"costPerRequestMicroUsd": cost,
			"spentTodayMicroUsd":     spent,
			"reservedTodayMicroUsd":  reserved, "budgetWarning": warning,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	caps := []map[string]any{}
	for _, cap := range order {
		caps = append(caps, map[string]any{"capability": cap, "providers": byCap[cap]})
	}
	return map[string]any{"capabilities": caps}, nil
}

var modelIDRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$`)

type providerPatch struct {
	Priority              *int    `json:"priority"`
	Enabled               *bool   `json:"enabled"`
	Model                 *string `json:"model"`
	Voice                 *string `json:"voice"`
	CostPerMinuteMicroUsd *int64  `json:"costPerMinuteMicroUsd"`
	DailyBudgetMicroUsd   *int64  `json:"dailyBudgetMicroUsd"`
	OnBudgetExceeded      *string `json:"onBudgetExceeded"`
}

func (s *Server) putProvider(w http.ResponseWriter, r *http.Request) {
	capability, key := r.PathValue("capability"), r.PathValue("providerKey")
	var patch providerPatch
	if !decode(w, r, &patch) {
		return
	}
	if (patch.CostPerMinuteMicroUsd != nil && *patch.CostPerMinuteMicroUsd < 0) ||
		(patch.DailyBudgetMicroUsd != nil && *patch.DailyBudgetMicroUsd < 0) ||
		(patch.Priority != nil && *patch.Priority < 1) ||
		(patch.OnBudgetExceeded != nil && *patch.OnBudgetExceeded != "fallback" && *patch.OnBudgetExceeded != "reject") {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Invalid provider configuration", nil)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	killCapability := ""
	killedActive := 0
	var before map[string]any
	{
		var prio int
		var enabled bool
		var model, voice, onBudget string
		var cost, budget int64
		err := tx.QueryRow(ctx, `SELECT priority,enabled,model,voice,cost_per_minute_micro_usd,
			daily_budget_micro_usd,on_budget_exceeded FROM provider_configs
			WHERE capability=$1 AND provider_key=$2 FOR UPDATE`, capability, key).
			Scan(&prio, &enabled, &model, &voice, &cost, &budget, &onBudget)
		if isNoRows(err) {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Unknown provider for this capability", nil)
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		before = map[string]any{"priority": prio, "enabled": enabled, "model": model,
			"costPerMinuteMicroUsd": cost, "dailyBudgetMicroUsd": budget, "onBudgetExceeded": onBudget}
		if patch.Priority != nil {
			prio = *patch.Priority
		}
		if patch.Enabled != nil {
			enabled = *patch.Enabled
		}
		if patch.Model != nil {
			model = *patch.Model
		}
		if patch.Voice != nil {
			voice = *patch.Voice
		}
		if patch.CostPerMinuteMicroUsd != nil {
			cost = *patch.CostPerMinuteMicroUsd
		}
		if patch.DailyBudgetMicroUsd != nil {
			budget = *patch.DailyBudgetMicroUsd
		}
		if patch.OnBudgetExceeded != nil {
			onBudget = *patch.OnBudgetExceeded
		}
		// Merged state must stay inside the cost fence: an enabled
		// provider needs a positive per-unit cost, a positive daily
		// budget, a model, and URL-safe model/voice identifiers (the
		// model is interpolated into provider URLs).
		if !modelIDRe.MatchString(model) || (voice != "" && !modelIDRe.MatchString(voice)) {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"model/voice must be plain identifiers (letters, digits, . _ - /)", nil)
			return
		}
		if enabled && (cost <= 0 || budget <= 0 || model == "") {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"An enabled provider needs costPerMinuteMicroUsd > 0, dailyBudgetMicroUsd > 0 and a model; disable it first to zero the fence", nil)
			return
		}
		if _, err := tx.Exec(ctx, `UPDATE provider_configs SET priority=$3,enabled=$4,model=$5,voice=$6,
			cost_per_minute_micro_usd=$7,daily_budget_micro_usd=$8,on_budget_exceeded=$9,
			updated_by=$10,updated_at=now() WHERE capability=$1 AND provider_key=$2`,
			capability, key, prio, enabled, model, voice, cost, budget, onBudget, claims(r).Subject); err != nil {
			s.fail(w, r, err)
			return
		}
		after := map[string]any{"priority": prio, "enabled": enabled, "model": model,
			"costPerMinuteMicroUsd": cost, "dailyBudgetMicroUsd": budget, "onBudgetExceeded": onBudget}
		if err := audit(ctx, tx, claims(r).Subject, "provider.update", capability+"/"+key,
			map[string]any{"before": before, "after": after}); err != nil {
			s.fail(w, r, err)
			return
		}
		// Kill switch: if no enabled provider remains for the capability,
		// active reservations are cut off and their seconds released.
		// Live sessions that are streaming are disconnected from the
		// registry after commit and settle from server-measured active
		// duration; reserved-but-never-connected live sessions settle 0.
		if !enabled {
			var remaining int
			if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM provider_configs
				WHERE capability=$1 AND enabled=true`, capability).Scan(&remaining); err != nil {
				s.fail(w, r, err)
				return
			}
			if remaining == 0 {
				killCapability = capability
				rows, err := tx.Query(ctx, `SELECT qr.id,qr.user_id,qr.entitlement_id,qr.capability,
					qr.provider_key,qr.reserved_seconds,qr.settled_seconds,qr.est_cost_micro_usd,
					qr.spend_date,qr.status,qr.heartbeat_at,qr.expires_at,qr.created_at,
					COALESCE(vs.id::text,''),COALESCE(vs.status,'')
					FROM quota_reservations qr
					LEFT JOIN voice_sessions vs ON vs.reservation_id=qr.id
					WHERE qr.capability=$1 AND qr.status='active' FOR UPDATE OF qr`, capability)
				if err != nil {
					s.fail(w, r, err)
					return
				}
				type activeRow struct {
					res           *reservation
					sessionID     string
					sessionStatus string
				}
				var actives []activeRow
				for rows.Next() {
					var a activeRow
					res := &reservation{}
					if err := rows.Scan(&res.ID, &res.UserID, &res.EntitlementID, &res.Capability,
						&res.ProviderKey, &res.ReservedSeconds, &res.SettledSeconds, &res.EstCostMicro,
						&res.SpendDate, &res.Status, &res.HeartbeatAt, &res.ExpiresAt, &res.CreatedAt,
						&a.sessionID, &a.sessionStatus); err != nil {
						rows.Close()
						s.fail(w, r, err)
						return
					}
					a.res = res
					actives = append(actives, a)
				}
				rows.Close()
				if err := rows.Err(); err != nil {
					s.fail(w, r, err)
					return
				}
				for _, a := range actives {
					switch {
					case a.sessionStatus == "active":
						killedActive++ // disconnected via registry below
					case a.sessionStatus == "reserved":
						if err := closeReservation(ctx, tx, a.res, "cutoff", 0,
							"kill switch kemampuan oleh admin"); err != nil {
							s.fail(w, r, err)
							return
						}
						if _, err := tx.Exec(ctx, `UPDATE voice_sessions SET status='cutoff',
							end_reason='kill_switch',ended_at=now(),active_seconds=0,
							settled_seconds=0,updated_at=now() WHERE id=$1`, a.sessionID); err != nil {
							s.fail(w, r, err)
							return
						}
					default:
						used := int(s.now().Sub(a.res.CreatedAt).Seconds())
						if err := closeReservation(ctx, tx, a.res, "cutoff", used,
							"kill switch kemampuan oleh admin"); err != nil {
							s.fail(w, r, err)
							return
						}
					}
				}
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	if killCapability != "" {
		killedActive = s.live.killCapability(killCapability)
	}
	out, err := s.providersJSON(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out["killedActiveSessions"] = killedActive
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) putProviderKey(w http.ResponseWriter, r *http.Request) {
	capability, key := r.PathValue("capability"), r.PathValue("providerKey")
	var req struct {
		APIKey string `json:"apiKey"`
	}
	if !decode(w, r, &req) {
		return
	}
	if len(req.APIKey) < 8 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "apiKey is too short", nil)
		return
	}
	// Key fcm adalah service-account JSON utuh; tolak yang tidak
	// bisa dipakai sekarang, bukan saat push pertama gagal.
	if capability == pushCapability && key == fcmProviderKey {
		if _, err := parseFCMServiceAccount(req.APIKey); err != nil {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"apiKey for fcm must be a Firebase service account JSON with client_email and private_key", nil)
			return
		}
	}
	ct, err := s.cfg.EncryptSecret(req.APIKey)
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
	tag, err := tx.Exec(ctx, `UPDATE provider_configs SET api_key_ciphertext=$3,api_key_last4=$4,
		updated_by=$5,updated_at=now() WHERE capability=$1 AND provider_key=$2`,
		capability, key, ct, req.APIKey[len(req.APIKey)-4:], claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Unknown provider", nil)
		return
	}
	// Audit records the act, never the key (not even last4 in detail).
	if err := audit(ctx, tx, claims(r).Subject, "provider.api_key.rotate", capability+"/"+key, map[string]any{}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"capability": capability, "providerKey": key,
		"apiKeyMasked": platform.MaskLast4(req.APIKey),
	})
}

type grantReq struct {
	PlanID string `json:"planId"`
	Until  string `json:"until"`
	Reason string `json:"reason"`
}

// grantPlan is idempotent and overlap-safe (audit 47 H5): an
// Idempotency-Key replay, or an identical active grant (same plan,
// same until — the double-click/retry case), returns the existing
// entitlement without granting seconds twice. A different active
// premium grant conflicts (revoke first) instead of stacking.
// until is bounded to 366 days; long grants refill monthly via
// monthlyRefill so quota matches the granted duration.
func (s *Server) grantPlan(w http.ResponseWriter, r *http.Request) {
	var req grantReq
	if !decode(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Reason) == "" || len(req.Reason) > 500 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "A grant reason is required (max 500 characters)", nil)
		return
	}
	if req.PlanID == "" {
		req.PlanID = "premium"
	}
	now := s.now()
	until, err := time.Parse(time.RFC3339, req.Until)
	if err != nil || !until.After(now) || until.After(now.AddDate(0, 0, 366)) {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "until must be a future RFC3339 time at most 366 days ahead", nil)
		return
	}
	idem := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if len(idem) > 200 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Idempotency-Key is too long", nil)
		return
	}
	userID := r.PathValue("id")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	// Serialize grants per user on the user row.
	var lockedID string
	if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, userID).Scan(&lockedID); err != nil {
		s.fail(w, r, errNotFound)
		return
	}
	var planSecs int
	var planInterval string
	if err := tx.QueryRow(ctx, `SELECT voice_seconds,billing_interval FROM plans WHERE slug=$1`, req.PlanID).Scan(&planSecs, &planInterval); err != nil {
		if isNoRows(err) {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Unknown plan", nil)
			return
		}
		s.fail(w, r, err)
		return
	}
	if req.PlanID == "free" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "The free plan cannot be granted", nil)
		return
	}
	// Replay / overlap check against the active premium grant.
	var activeID, activePlan, activeSource string
	var activeEnds time.Time
	var activeIdem *string
	err = tx.QueryRow(ctx, `SELECT id,plan_slug,ends_at,grant_idempotency_key,source FROM entitlements
		WHERE user_id=$1 AND plan_slug<>'free' AND revoked_at IS NULL
		  AND starts_at<=$2 AND ends_at>$2
		ORDER BY created_at DESC LIMIT 1`, userID, now).
		Scan(&activeID, &activePlan, &activeEnds, &activeIdem, &activeSource)
	if err == nil && activeSource == "trial" {
		// Grant manual saat trial bukan konflik: trial dicabut dan
		// grant manual menggantikannya. Marker trial:<user> tetap
		// di baris tercabut, jadi trial tidak pernah terbit ulang;
		// sesudah grant berakhir pengguna turun ke free-once.
		if _, err := tx.Exec(ctx, `UPDATE entitlements SET revoked_at=$2 WHERE id=$1`,
			activeID, now); err != nil {
			s.fail(w, r, err)
			return
		}
		err = pgx.ErrNoRows // trial dicabut: lanjut buat grant manual
	}
	if err == nil {
		sameKey := idem != "" && activeIdem != nil && *activeIdem == idem
		identical := activePlan == req.PlanID &&
			activeEnds.Sub(until) < time.Minute && until.Sub(activeEnds) < time.Minute
		if sameKey || identical {
			if err := tx.Commit(ctx); err != nil {
				s.fail(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"userId": userID, "planId": activePlan,
				"until":          activeEnds.UTC().Format(time.RFC3339),
				"grantedSeconds": 0, "idempotentReplay": true,
			})
			return
		}
		writeErr(w, r, http.StatusConflict, "CONFLICT",
			"User already has an active premium grant; revoke it before granting a different one",
			map[string]any{"activePlanId": activePlan, "activeUntil": activeEnds.UTC().Format(time.RFC3339)})
		return
	} else if !isNoRows(err) {
		s.fail(w, r, err)
		return
	}
	entID := platform.NewUUID()
	var idemVal any
	if idem != "" {
		idemVal = idem
	}
	if _, err := tx.Exec(ctx, `INSERT INTO entitlements(id,user_id,plan_slug,source,reason,starts_at,ends_at,grant_idempotency_key)
		VALUES($1,$2,$3,'manual_grant',$4,$5,$6,$7)`, entID, userID, req.PlanID, req.Reason, now, until, idemVal); err != nil {
		s.fail(w, r, err)
		return
	}
	// First period's seconds now; monthly-refill grants (annual or
	// >35 days) are topped up per calendar month by
	// ensureEntitlement under the same monthly idempotency key.
	grantIdem := "grant:" + entID
	if planInterval == "year" || until.Sub(now) > 35*24*time.Hour {
		grantIdem = "grant:" + entID + ":" + now.UTC().Format("2006-01")
	}
	if err := ledgerInsert(ctx, tx, userID, entID, "", "grant", planSecs, grantIdem, "grant manual admin: "+req.Reason); err != nil {
		s.fail(w, r, err)
		return
	}
	planName := req.PlanID
	_ = tx.QueryRow(ctx, `SELECT name FROM plans WHERE slug=$1`, req.PlanID).Scan(&planName)
	if err := s.notify(ctx, tx, userID, "subscription", "Premium activated",
		"Your "+planName+" plan is active until "+until.UTC().Format("2006-01-02")+"."); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := audit(ctx, tx, claims(r).Subject, "entitlement.grant", userID,
		map[string]any{"planId": req.PlanID, "until": req.Until, "reason": req.Reason}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"userId": userID, "planId": req.PlanID, "until": req.Until,
		"grantedSeconds": planSecs,
	})
}

func (s *Server) revokePlan(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Reason string `json:"reason"`
	}
	if r.ContentLength > 0 && !decode(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Reason) == "" || len(req.Reason) > 500 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "A revoke reason is required (max 500 characters)", nil)
		return
	}
	userID := r.PathValue("id")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var lockedID string
	if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, userID).Scan(&lockedID); err != nil {
		s.fail(w, r, errNotFound)
		return
	}
	tag, err := tx.Exec(ctx, `UPDATE entitlements SET revoked_at=now()
		WHERE user_id=$1 AND plan_slug<>'free' AND revoked_at IS NULL AND ends_at>now()`, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := audit(ctx, tx, claims(r).Subject, "entitlement.revoke", userID,
		map[string]any{"reason": req.Reason, "revoked": tag.RowsAffected()}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"userId": userID, "revoked": tag.RowsAffected()})
}

func (s *Server) auditLog(w http.ResponseWriter, r *http.Request) {
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	cursorAt, cursorID, err := parseTimeCursor(cursor)
	if err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor", nil)
		return
	}
	rows, err := s.pool.Query(r.Context(), `SELECT id,COALESCE(actor_id::text,''),action,target,detail,created_at,ip_address,user_agent
		FROM audit_log
		WHERE ($1::timestamptz IS NULL OR (created_at, id) < ($1::timestamptz, NULLIF($2,'')::uuid)
		       OR ($2='' AND created_at < $1::timestamptz))
		ORDER BY created_at DESC,id DESC LIMIT $3`, nullTime(cursorAt, cursor), cursorID, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	type stamp struct {
		at time.Time
		id string
	}
	var stamps []stamp
	for rows.Next() {
		var id, actor, action, target, ip, ua string
		var detail json.RawMessage
		var at time.Time
		if err := rows.Scan(&id, &actor, &action, &target, &detail, &at, &ip, &ua); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{"id": id, "actorId": actor, "action": action,
			"target": target, "detail": detail, "createdAt": iso(at),
			"ipAddress": ip, "userAgent": ua})
		stamps = append(stamps, stamp{at, id})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	var next any
	if len(items) > limit {
		items = items[:limit]
		last := stamps[limit-1]
		next = makeTimeCursor(last.at, last.id)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": next})
}
