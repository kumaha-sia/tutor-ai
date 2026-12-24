package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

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
		adapter, hasAdapter := s.adapters.Get(key)
		keyConfigured := hasKey || ((key == "gemini_live" || key == "gemini_text") && s.cfg.GeminiAPIKey != "")
		readyForLive := enabled && hasAdapter && keyConfigured && budget > 0 &&
			adapter.ValidModel(model)
		// Text generation has no voice adapter; readiness is key +
		// model + budget. cost_per_minute is read as the per-request
		// estimate for this capability (ADR-5 alias below).
		ready := readyForLive
		if cap == textCapability {
			ready = enabled && keyConfigured && budget > 0 && model != ""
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
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "konfigurasi provider tidak valid", nil)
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
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "provider tidak dikenal untuk kemampuan ini", nil)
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
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "apiKey terlalu pendek", nil)
		return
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
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "provider tidak dikenal", nil)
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

func (s *Server) grantPlan(w http.ResponseWriter, r *http.Request) {
	var req grantReq
	if !decode(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Reason) == "" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "alasan grant wajib", nil)
		return
	}
	if req.PlanID == "" {
		req.PlanID = "premium"
	}
	until, err := time.Parse(time.RFC3339, req.Until)
	if err != nil || !until.After(s.now()) {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "until harus waktu RFC3339 di masa depan", nil)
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
	var planSecs int
	var planInterval string
	if err := tx.QueryRow(ctx, `SELECT voice_seconds,billing_interval FROM plans WHERE slug=$1`, req.PlanID).Scan(&planSecs, &planInterval); err != nil {
		if isNoRows(err) {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "plan tidak dikenal", nil)
			return
		}
		s.fail(w, r, err)
		return
	}
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users WHERE id=$1)`, userID).Scan(&exists); err != nil || !exists {
		s.fail(w, r, errNotFound)
		return
	}
	entID := platform.NewUUID()
	if _, err := tx.Exec(ctx, `INSERT INTO entitlements(id,user_id,plan_slug,source,reason,starts_at,ends_at)
		VALUES($1,$2,$3,'manual_grant',$4,$5,$6)`, entID, userID, req.PlanID, req.Reason, s.now(), until); err != nil {
		s.fail(w, r, err)
		return
	}
	grantIdem := "grant:" + entID
	if planInterval == "year" {
		// Annual: monthly grants, topped up by ensureEntitlement.
		grantIdem = "grant:" + entID + ":" + s.now().UTC().Format("2006-01")
	}
	if err := ledgerInsert(ctx, tx, userID, entID, "", "grant", planSecs, grantIdem, "grant manual admin: "+req.Reason); err != nil {
		s.fail(w, r, err)
		return
	}
	_ = notify(ctx, tx, userID, "subscription", "Premium activated",
		"Your "+req.PlanID+" plan is active until "+req.Until+".")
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
	if strings.TrimSpace(req.Reason) == "" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "alasan cabut wajib", nil)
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
	cursor, limit := pagination(r)
	rows, err := s.pool.Query(r.Context(), `SELECT id,COALESCE(actor_id::text,''),action,target,detail,created_at
		FROM audit_log WHERE ($1='' OR created_at<$1::timestamptz)
		ORDER BY created_at DESC,id DESC LIMIT $2`, cursor, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	var last time.Time
	for rows.Next() {
		var id, actor, action, target string
		var detail json.RawMessage
		var at time.Time
		if err := rows.Scan(&id, &actor, &action, &target, &detail, &at); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{"id": id, "actorId": actor, "action": action,
			"target": target, "detail": detail, "createdAt": iso(at)})
		last = at
	}
	var next any
	if len(items) > limit {
		items = items[:limit]
		next = iso(last)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": next})
}
