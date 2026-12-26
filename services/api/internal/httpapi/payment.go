package httpapi

// Gateway pembayaran lokal: Midtrans Snap di belakang interface
// pembayaran. Checkout dibuat server-side (Server Key tidak pernah
// ke klien), status final hanya dari webhook terverifikasi
// signature_key = SHA512(order_id+status_code+gross_amount+secret)
// (secret = Signature Secret Key, fallback Server Key untuk akun
// lama). Belum dikonfigurasi admin -> 503 jujur, tidak ada order
// karangan. Akun/kredensial gateway asli dibuat Juragan sendiri.

import (
	"bytes"
	"context"
	"crypto/sha512"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

type paymentGatewayConfig struct {
	Provider, Environment, ClientKey string
	Enabled                          bool
	ServerKey, SignatureSecret       string
}

func (s *Server) loadPaymentConfig(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}) (*paymentGatewayConfig, error) {
	var c paymentGatewayConfig
	var serverCT, sigCT []byte
	err := q.QueryRow(ctx, `SELECT provider,environment,enabled,client_key,
		server_key_ciphertext,signature_secret_ciphertext
		FROM payment_gateway_configs WHERE provider='midtrans'`).
		Scan(&c.Provider, &c.Environment, &c.Enabled, &c.ClientKey, &serverCT, &sigCT)
	if err != nil {
		return nil, err
	}
	if len(serverCT) > 0 {
		if c.ServerKey, err = s.cfg.DecryptSecret(serverCT); err != nil {
			return nil, err
		}
	}
	if len(sigCT) > 0 {
		if c.SignatureSecret, err = s.cfg.DecryptSecret(sigCT); err != nil {
			return nil, err
		}
	}
	if c.SignatureSecret == "" {
		c.SignatureSecret = c.ServerKey
	}
	return &c, nil
}

func (c *paymentGatewayConfig) configured() bool {
	return c.Enabled && c.ServerKey != ""
}

func (s *Server) midtransBase(env string) string {
	if s.cfg.MidtransBaseURL != "" { // dev/test fake, ignored in prod
		return strings.TrimRight(s.cfg.MidtransBaseURL, "/")
	}
	if env == "production" {
		return "https://app.midtrans.com"
	}
	return "https://app.sandbox.midtrans.com"
}

type checkoutResult struct{ Token, RedirectURL string }

// paymentAdapter is the gateway interface; Midtrans Snap is the
// first implementation, Xendit can slot in behind the same shape.
type paymentAdapter interface {
	CreateCheckout(ctx context.Context, cfg *paymentGatewayConfig, orderID string, amount int64, planName, email, name string) (*checkoutResult, error)
	Refund(ctx context.Context, cfg *paymentGatewayConfig, orderID string, amount int64, reason string) error
}

type midtransAdapter struct {
	s      *Server
	client *http.Client
}

func (a *midtransAdapter) CreateCheckout(ctx context.Context, cfg *paymentGatewayConfig, orderID string, amount int64, planName, email, name string) (*checkoutResult, error) {
	body, _ := json.Marshal(map[string]any{
		"transaction_details": map[string]any{"order_id": orderID, "gross_amount": amount},
		"item_details":        []map[string]any{{"id": "lerivo-premium", "price": amount, "quantity": 1, "name": planName}},
		"customer_details":    map[string]any{"first_name": name, "email": email},
		"expiry":              map[string]any{"unit": "hours", "duration": 24},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		a.s.midtransBase(cfg.Environment)+"/snap/v1/transactions", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.SetBasicAuth(cfg.ServerKey, "")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	resp, err := a.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusCreated && resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("midtrans snap %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	var out struct {
		Token       string `json:"token"`
		RedirectURL string `json:"redirect_url"`
	}
	if err := json.Unmarshal(raw, &out); err != nil || out.RedirectURL == "" {
		return nil, fmt.Errorf("midtrans snap response tidak valid")
	}
	return &checkoutResult{Token: out.Token, RedirectURL: out.RedirectURL}, nil
}

func (a *midtransAdapter) Refund(ctx context.Context, cfg *paymentGatewayConfig, orderID string, amount int64, reason string) error {
	body, _ := json.Marshal(map[string]any{"refund_key": "refund-" + orderID, "amount": amount, "reason": reason})
	base := a.s.midtransBase(cfg.Environment)
	// Core API refund lives on api(.sandbox).midtrans.com; the dev
	// override base serves both in tests.
	if a.s.cfg.MidtransBaseURL == "" {
		if cfg.Environment == "production" {
			base = "https://api.midtrans.com"
		} else {
			base = "https://api.sandbox.midtrans.com"
		}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		base+"/v2/"+orderID+"/refund", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.SetBasicAuth(cfg.ServerKey, "")
	req.Header.Set("Content-Type", "application/json")
	resp, err := a.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	var out struct {
		StatusCode string `json:"status_code"`
	}
	_ = json.Unmarshal(raw, &out)
	if resp.StatusCode != http.StatusOK || (out.StatusCode != "" && out.StatusCode != "200") {
		return fmt.Errorf("midtrans refund %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	return nil
}

func (s *Server) paymentAdapter() paymentAdapter {
	if s.payAdapter != nil {
		return s.payAdapter
	}
	return &midtransAdapter{s: s, client: &http.Client{Timeout: 20 * time.Second}}
}

// createCheckout: POST /v1/me/subscription/checkout {planId}
func (s *Server) createCheckout(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PlanID string `json:"planId"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.PlanID == "" {
		req.PlanID = "premium"
	}
	ctx := r.Context()
	cfg, err := s.loadPaymentConfig(ctx, s.pool)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !cfg.configured() {
		writeErr(w, r, http.StatusServiceUnavailable, "PAYMENT_NOT_CONFIGURED",
			"Payment gateway is not configured yet", nil)
		return
	}
	userID := claims(r).Subject
	idem := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if len(idem) > 200 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Idempotency-Key is too long", nil)
		return
	}
	if idem != "" {
		var exID, exProvider, exPlan, exStatus, exURL string
		var exAmount int64
		var exExpires *time.Time
		err := s.pool.QueryRow(ctx, `SELECT id,provider_order_id,plan_slug,status,amount_minor,checkout_url,expires_at
			FROM payment_orders WHERE user_id=$1 AND idempotency_key=$2`, userID, idem).
			Scan(&exID, &exProvider, &exPlan, &exStatus, &exAmount, &exURL, &exExpires)
		if err == nil && exURL != "" {
			out := map[string]any{"orderId": exID, "providerOrderId": exProvider, "planId": exPlan,
				"amountMinor": exAmount, "currency": "IDR", "status": exStatus, "checkoutUrl": exURL,
				"idempotentReplay": true}
			if exExpires != nil {
				out["expiresAt"] = iso(*exExpires)
			}
			writeJSON(w, http.StatusOK, out)
			return
		}
	}
	var planName, interval, email, name string
	var amount int64
	var planSecs int
	err = s.pool.QueryRow(ctx, `SELECT p.name,p.billing_interval,p.price_minor,p.voice_seconds,u.email,u.name
		FROM plans p, users u WHERE p.slug=$1 AND u.id=$2`, req.PlanID, userID).
		Scan(&planName, &interval, &amount, &planSecs, &email, &name)
	if err != nil {
		if isNoRows(err) {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Unknown plan", nil)
			return
		}
		s.fail(w, r, err)
		return
	}
	if interval == "free" || amount <= 0 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "The free plan needs no checkout", nil)
		return
	}
	orderUUID := platform.NewUUID()
	providerOrderID := "LRV-" + strings.ReplaceAll(orderUUID, "-", "")[:24]
	expires := s.now().Add(24 * time.Hour)
	var idemVal any
	if idem != "" {
		idemVal = idem
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO payment_orders
		(id,user_id,plan_slug,provider_order_id,amount_minor,expires_at,idempotency_key)
		VALUES($1,$2,$3,$4,$5,$6,$7)`, orderUUID, userID, req.PlanID, providerOrderID, amount, expires, idemVal); err != nil {
		s.fail(w, r, err)
		return
	}
	res, err := s.paymentAdapter().CreateCheckout(ctx, cfg, providerOrderID, amount, planName, email, name)
	if err != nil {
		_, _ = s.pool.Exec(ctx, `UPDATE payment_orders SET status='failed',updated_at=now() WHERE id=$1`, orderUUID)
		s.log.Error("midtrans checkout gagal", "err", err, "order", providerOrderID)
		writeErr(w, r, http.StatusBadGateway, "PAYMENT_GATEWAY_ERROR",
			"Payment gateway could not create the checkout", nil)
		return
	}
	if _, err := s.pool.Exec(ctx, `UPDATE payment_orders SET checkout_url=$2,snap_token=$3,updated_at=now() WHERE id=$1`,
		orderUUID, res.RedirectURL, res.Token); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"orderId": orderUUID, "providerOrderId": providerOrderID, "planId": req.PlanID,
		"amountMinor": amount, "currency": "IDR", "status": "pending",
		"checkoutUrl": res.RedirectURL, "expiresAt": iso(expires),
	})
}

func paymentOrderJSON(id, plan, status string, amount int64, checkoutURL, paymentType string, paidAt, createdAt *time.Time) map[string]any {
	out := map[string]any{
		"orderId": id, "planId": plan, "status": status,
		"amountMinor": amount, "currency": "IDR",
		"checkoutUrl": checkoutURL, "paymentType": paymentType,
	}
	if paidAt != nil {
		out["paidAt"] = iso(*paidAt)
	}
	if createdAt != nil {
		out["createdAt"] = iso(*createdAt)
	}
	return out
}

func (s *Server) getPaymentOrder(w http.ResponseWriter, r *http.Request) {
	var id, plan, status, checkoutURL, paymentType string
	var amount int64
	var paidAt, createdAt *time.Time
	err := s.pool.QueryRow(r.Context(), `SELECT id,plan_slug,status,amount_minor,checkout_url,payment_type,paid_at,created_at
		FROM payment_orders WHERE id=$1 AND user_id=$2`, r.PathValue("id"), claims(r).Subject).
		Scan(&id, &plan, &status, &amount, &checkoutURL, &paymentType, &paidAt, &createdAt)
	if err != nil {
		if isNoRows(err) {
			s.fail(w, r, errNotFound)
			return
		}
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, paymentOrderJSON(id, plan, status, amount, checkoutURL, paymentType, paidAt, createdAt))
}

type midtransNotification struct {
	OrderID           string `json:"order_id"`
	StatusCode        string `json:"status_code"`
	GrossAmount       string `json:"gross_amount"`
	SignatureKey      string `json:"signature_key"`
	TransactionStatus string `json:"transaction_status"`
	FraudStatus       string `json:"fraud_status"`
	PaymentType       string `json:"payment_type"`
	TransactionID     string `json:"transaction_id"`
	RefundAmount      string `json:"refund_amount"`
}

func midtransSignature(orderID, statusCode, grossAmount, secret string) string {
	sum := sha512.Sum512([]byte(orderID + statusCode + grossAmount + secret))
	return hex.EncodeToString(sum[:])
}

// paymentWebhook: POST /v1/webhooks/payments/midtrans (publik,
// signature adalah autentikasinya). Idempoten: payload sama tidak
// diproses dua kali, transisi paid hanya sekali.
func (s *Server) paymentWebhook(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid notification", nil)
		return
	}
	var n midtransNotification
	if err := json.Unmarshal(raw, &n); err != nil || n.OrderID == "" {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid notification", nil)
		return
	}
	ctx := r.Context()
	cfg, err := s.loadPaymentConfig(ctx, s.pool)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if cfg.SignatureSecret == "" {
		writeErr(w, r, http.StatusServiceUnavailable, "PAYMENT_NOT_CONFIGURED",
			"Payment gateway is not configured yet", nil)
		return
	}
	expected := midtransSignature(n.OrderID, n.StatusCode, n.GrossAmount, cfg.SignatureSecret)
	if !strings.EqualFold(expected, n.SignatureKey) {
		writeErr(w, r, http.StatusForbidden, "INVALID_SIGNATURE", "Invalid payment signature", nil)
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	hashSum := sha512.Sum512(raw)
	tag, err := tx.Exec(ctx, `INSERT INTO payment_webhook_events
		(id,provider,provider_order_id,transaction_status,fraud_status,payload_hash,payload)
		VALUES($1,'midtrans',$2,$3,$4,$5,$6) ON CONFLICT (payload_hash) DO NOTHING`,
		platform.NewUUID(), n.OrderID, n.TransactionStatus, n.FraudStatus,
		hex.EncodeToString(hashSum[:]), raw)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if tag.RowsAffected() == 0 { // replay persis: sudah diproses
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "duplicate": true})
		return
	}
	var orderID, userID, planSlug, status string
	var amount int64
	err = tx.QueryRow(ctx, `SELECT id,user_id,plan_slug,status,amount_minor FROM payment_orders
		WHERE provider_order_id=$1 FOR UPDATE`, n.OrderID).
		Scan(&orderID, &userID, &planSlug, &status, &amount)
	if err != nil {
		if isNoRows(err) {
			// Order tak dikenal: catat event, jawab 200 supaya
			// gateway berhenti retry, tanpa mengaktifkan apa pun.
			if err := tx.Commit(ctx); err != nil {
				s.fail(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "unknownOrder": true})
			return
		}
		s.fail(w, r, err)
		return
	}
	// gross_amount Midtrans berformat "49000.00"; harus persis order.
	gross, perr := strconv.ParseFloat(n.GrossAmount, 64)
	if perr != nil || int64(gross+0.5) != amount {
		writeErr(w, r, http.StatusBadRequest, "AMOUNT_MISMATCH", "Payment amount does not match the order", nil)
		return
	}
	now := s.now()
	paid := n.StatusCode == "200" && n.FraudStatus != "challenge" && n.FraudStatus != "deny" &&
		(n.TransactionStatus == "settlement" || n.TransactionStatus == "capture")
	switch {
	case paid && status == "pending":
		if err := s.activatePaidOrder(ctx, tx, orderID, userID, planSlug, n, raw, now); err != nil {
			s.fail(w, r, err)
			return
		}
	case n.TransactionStatus == "refund" || n.TransactionStatus == "partial_refund" ||
		n.TransactionStatus == "chargeback" || n.TransactionStatus == "partial_chargeback":
		if err := s.applyRefund(ctx, tx, orderID, userID, amount, n, raw, now); err != nil {
			s.fail(w, r, err)
			return
		}
	case status == "pending":
		newStatus := ""
		switch n.TransactionStatus {
		case "expire":
			newStatus = "expired"
		case "cancel":
			newStatus = "cancelled"
		case "deny", "failure":
			newStatus = "failed"
		case "capture":
			if n.FraudStatus == "deny" {
				newStatus = "failed"
			}
		}
		if newStatus != "" {
			if _, err := tx.Exec(ctx, `UPDATE payment_orders SET status=$2,payment_type=$3,
				provider_transaction_id=$4,last_notification=$5,updated_at=now() WHERE id=$1`,
				orderID, newStatus, n.PaymentType, n.TransactionID, raw); err != nil {
				s.fail(w, r, err)
				return
			}
		} else {
			if _, err := tx.Exec(ctx, `UPDATE payment_orders SET payment_type=$2,
				provider_transaction_id=$3,last_notification=$4,updated_at=now() WHERE id=$1`,
				orderID, n.PaymentType, n.TransactionID, raw); err != nil {
				s.fail(w, r, err)
				return
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// activatePaidOrder extends/creates the premium entitlement exactly
// once per order (caller holds the order row lock and status was
// pending). Renewal extends from the current end, never overlaps.
func (s *Server) activatePaidOrder(ctx context.Context, tx pgx.Tx, orderID, userID, planSlug string, n midtransNotification, raw []byte, now time.Time) error {
	if _, err := tx.Exec(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, userID); err != nil {
		return err
	}
	var planSecs int
	var interval, planName string
	if err := tx.QueryRow(ctx, `SELECT voice_seconds,billing_interval,name FROM plans WHERE slug=$1`, planSlug).
		Scan(&planSecs, &interval, &planName); err != nil {
		return err
	}
	period := func(from time.Time) time.Time {
		if interval == "year" {
			return from.AddDate(1, 0, 0)
		}
		return from.AddDate(0, 1, 0)
	}
	var entID string
	var endsAt time.Time
	err := tx.QueryRow(ctx, `SELECT id,ends_at FROM entitlements
		WHERE user_id=$1 AND plan_slug<>'free' AND revoked_at IS NULL
		  AND starts_at<=$2 AND ends_at>$2
		ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, userID, now).Scan(&entID, &endsAt)
	if err == nil {
		newEnd := period(endsAt)
		if _, err := tx.Exec(ctx, `UPDATE entitlements SET plan_slug=$2,source='midtrans',
			ends_at=$3,cancelled_at=NULL WHERE id=$1`, entID, planSlug, newEnd); err != nil {
			return err
		}
		// Perpanjangan melewati 35 hari total -> refill bulanan
		// ensureEntitlement yang memberi detik; grant sekali di sini
		// hanya untuk periode berjalan bila belum ada grant bulan ini.
		idem := "grant:" + entID + ":" + now.UTC().Format("2006-01")
		if err := ledgerInsert(ctx, tx, userID, entID, "", "grant", planSecs, idem,
			"pembayaran premium "+planSlug); err != nil {
			return err
		}
		endsAt = newEnd
	} else if isNoRows(err) {
		entID = platform.NewUUID()
		endsAt = period(now)
		if _, err := tx.Exec(ctx, `INSERT INTO entitlements(id,user_id,plan_slug,source,reason,starts_at,ends_at)
			VALUES($1,$2,$3,'midtrans',$4,$5,$6)`, entID, userID, planSlug,
			"order "+n.OrderID, now, endsAt); err != nil {
			return err
		}
		grantIdem := "grant:" + entID
		if interval == "year" {
			grantIdem = "grant:" + entID + ":" + now.UTC().Format("2006-01")
		}
		if err := ledgerInsert(ctx, tx, userID, entID, "", "grant", planSecs, grantIdem,
			"pembayaran premium "+planSlug); err != nil {
			return err
		}
	} else {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE payment_orders SET status='paid',payment_type=$2,
		provider_transaction_id=$3,entitlement_id=$4,paid_at=$5,last_notification=$6,updated_at=now()
		WHERE id=$1`, orderID, n.PaymentType, n.TransactionID, entID, now, raw); err != nil {
		return err
	}
	if _, err := s.notifyDeduped(ctx, tx, userID, "payment", "payment:"+orderID,
		"Premium activated",
		"Your "+planName+" plan is active until "+endsAt.UTC().Format("2006-01-02")+"."); err != nil {
		return err
	}
	return audit(ctx, tx, userID, "payment.paid", orderID,
		map[string]any{"planId": planSlug, "providerOrderId": n.OrderID, "until": endsAt.UTC().Format(time.RFC3339)})
}

func (s *Server) applyRefund(ctx context.Context, tx pgx.Tx, orderID, userID string, amount int64, n midtransNotification, raw []byte, now time.Time) error {
	refundAmt := amount
	if n.RefundAmount != "" {
		if v, err := strconv.ParseFloat(n.RefundAmount, 64); err == nil {
			refundAmt = int64(v + 0.5)
		}
	}
	full := n.TransactionStatus == "refund" || n.TransactionStatus == "chargeback" || refundAmt >= amount
	newStatus := "partially_refunded"
	if full {
		newStatus = "refunded"
	}
	var entID *string
	if err := tx.QueryRow(ctx, `UPDATE payment_orders SET status=$2,refund_amount_minor=$3,
		refunded_at=$4,last_notification=$5,updated_at=now() WHERE id=$1
		RETURNING entitlement_id`, orderID, newStatus, refundAmt, now, raw).Scan(&entID); err != nil {
		return err
	}
	if full && entID != nil {
		// Refund penuh mencabut akses dari order ini; entitlement
		// manual/store lain tidak disentuh karena hanya id ini.
		if _, err := tx.Exec(ctx, `UPDATE entitlements SET revoked_at=$2 WHERE id=$1 AND revoked_at IS NULL`,
			*entID, now); err != nil {
			return err
		}
		if _, err := s.notifyDeduped(ctx, tx, userID, "payment", "payment-refund:"+orderID,
			"Premium refunded",
			"Your payment was refunded and Premium access from that order has ended."); err != nil {
			return err
		}
	}
	return audit(ctx, tx, userID, "payment.refund", orderID,
		map[string]any{"full": full, "refundAmountMinor": refundAmt, "providerOrderId": n.OrderID})
}

// --- Admin ---

func (s *Server) adminPaymentConfig(w http.ResponseWriter, r *http.Request) {
	var env, clientKey, serverLast4, sigLast4 string
	var enabled bool
	err := s.pool.QueryRow(r.Context(), `SELECT environment,enabled,client_key,server_key_last4,signature_secret_last4
		FROM payment_gateway_configs WHERE provider='midtrans'`).
		Scan(&env, &enabled, &clientKey, &serverLast4, &sigLast4)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"provider": "midtrans", "environment": env, "enabled": enabled,
		"clientKey":       clientKey,
		"serverKeyMasked": maskLast4(serverLast4), "signatureSecretMasked": maskLast4(sigLast4),
		"configured": enabled && serverLast4 != "",
		"webhookUrl": "/v1/webhooks/payments/midtrans",
	})
}

func maskLast4(last4 string) string {
	if last4 == "" {
		return ""
	}
	return "••••" + last4
}

func (s *Server) adminPutPaymentConfig(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Environment     string `json:"environment"`
		Enabled         bool   `json:"enabled"`
		ClientKey       string `json:"clientKey"`
		ServerKey       string `json:"serverKey"`
		SignatureSecret string `json:"signatureSecret"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.Environment != "sandbox" && req.Environment != "production" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "environment must be sandbox or production", nil)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `UPDATE payment_gateway_configs SET environment=$1,enabled=$2,
		client_key=$3,updated_by=$4,updated_at=now() WHERE provider='midtrans'`,
		req.Environment, req.Enabled, strings.TrimSpace(req.ClientKey), claims(r).Subject); err != nil {
		s.fail(w, r, err)
		return
	}
	// Secret write-only: kosong = tidak diubah, tidak pernah dibaca balik.
	for _, sec := range []struct{ col, last4col, val string }{
		{"server_key_ciphertext", "server_key_last4", strings.TrimSpace(req.ServerKey)},
		{"signature_secret_ciphertext", "signature_secret_last4", strings.TrimSpace(req.SignatureSecret)},
	} {
		if sec.val == "" {
			continue
		}
		if len(sec.val) < 8 {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Gateway secret is too short", nil)
			return
		}
		ct, err := s.cfg.EncryptSecret(sec.val)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if _, err := tx.Exec(ctx, `UPDATE payment_gateway_configs SET `+sec.col+`=$1,`+sec.last4col+`=$2 WHERE provider='midtrans'`,
			ct, sec.val[len(sec.val)-4:]); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if err := audit(ctx, tx, claims(r).Subject, "payment_gateway.update", "midtrans",
		map[string]any{"environment": req.Environment, "enabled": req.Enabled,
			"serverKeyRotated": req.ServerKey != "", "signatureSecretRotated": req.SignatureSecret != ""}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	s.adminPaymentConfig(w, r)
}

func (s *Server) adminListPayments(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	rows, err := s.pool.Query(r.Context(), `SELECT o.id,o.user_id,u.email,o.plan_slug,o.provider_order_id,
		o.amount_minor,o.status,o.payment_type,o.paid_at,o.created_at
		FROM payment_orders o JOIN users u ON u.id=o.user_id
		WHERE ($1='' OR o.status=$1) ORDER BY o.created_at DESC LIMIT 100`, status)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id, userID, email, plan, providerOrderID, st, paymentType string
		var amount int64
		var paidAt *time.Time
		var createdAt time.Time
		if err := rows.Scan(&id, &userID, &email, &plan, &providerOrderID, &amount, &st, &paymentType, &paidAt, &createdAt); err != nil {
			s.fail(w, r, err)
			return
		}
		item := paymentOrderJSON(id, plan, st, amount, "", paymentType, paidAt, &createdAt)
		item["userId"], item["email"], item["providerOrderId"] = userID, email, providerOrderID
		items = append(items, item)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) adminRefundPayment(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Reason string `json:"reason"`
	}
	if r.ContentLength > 0 && !decode(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Reason) == "" {
		req.Reason = "Refund by admin"
	}
	ctx := r.Context()
	cfg, err := s.loadPaymentConfig(ctx, s.pool)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !cfg.configured() {
		writeErr(w, r, http.StatusServiceUnavailable, "PAYMENT_NOT_CONFIGURED",
			"Payment gateway is not configured yet", nil)
		return
	}
	var providerOrderID, status string
	var amount int64
	err = s.pool.QueryRow(ctx, `SELECT provider_order_id,status,amount_minor FROM payment_orders WHERE id=$1`,
		r.PathValue("id")).Scan(&providerOrderID, &status, &amount)
	if err != nil {
		if isNoRows(err) {
			s.fail(w, r, errNotFound)
			return
		}
		s.fail(w, r, err)
		return
	}
	if status != "paid" {
		writeErr(w, r, http.StatusConflict, "CONFLICT", "Only a paid order can be refunded", nil)
		return
	}
	if err := s.paymentAdapter().Refund(ctx, cfg, providerOrderID, amount, req.Reason); err != nil {
		s.log.Error("midtrans refund gagal", "err", err, "order", providerOrderID)
		writeErr(w, r, http.StatusBadGateway, "PAYMENT_GATEWAY_ERROR",
			"Payment gateway could not process the refund", nil)
		return
	}
	// Status final datang lewat webhook refund; jangan klaim selesai
	// sebelum gateway mengonfirmasi.
	writeJSON(w, http.StatusAccepted, map[string]any{"ok": true, "status": "refund_requested"})
}
