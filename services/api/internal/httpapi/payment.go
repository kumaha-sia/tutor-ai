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
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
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
	// Refund menerima refundKey dari caller: key itu deterministik
	// dan persisten per pengajuan (lihat adminRefundPayment), bukan
	// dibuat acak di adapter, supaya retry sesudah timeout gateway
	// tidak menjadi refund kedua di sisi gateway.
	Refund(ctx context.Context, cfg *paymentGatewayConfig, orderID string, amount int64, reason, refundKey string) error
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
	// Halaman checkout menerima data pembayaran asli: hanya host
	// Midtrans (https) yang boleh diteruskan ke klien. Override
	// dev/test (fake lokal) hanya boleh menunjuk host override itu.
	if !a.s.validCheckoutURL(out.RedirectURL) {
		return nil, fmt.Errorf("midtrans snap redirect_url host tidak diizinkan")
	}
	return &checkoutResult{Token: out.Token, RedirectURL: out.RedirectURL}, nil
}

// validCheckoutURL is the server-side host allowlist for the hosted
// checkout page; the mobile client enforces the same list.
func (s *Server) validCheckoutURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return false
	}
	if u.Scheme == "https" &&
		(u.Host == "app.midtrans.com" || u.Host == "app.sandbox.midtrans.com") {
		return true
	}
	if s.cfg.MidtransBaseURL != "" { // dev/test fake saja
		base, err := url.Parse(s.cfg.MidtransBaseURL)
		return err == nil && u.Scheme == base.Scheme && u.Host == base.Host
	}
	return false
}

func (a *midtransAdapter) Refund(ctx context.Context, cfg *paymentGatewayConfig, orderID string, amount int64, reason, refundKey string) error {
	// refund_key deterministik persisten per pengajuan, dipilih dan
	// disimpan caller sebelum panggilan ini (adminRefundPayment):
	// retry pengajuan yang sama (mis. timeout padahal gateway sudah
	// memproses) memakai key yang sama sehingga gateway menolaknya
	// sebagai duplikat, bukan refund kedua. Refund sisa berikutnya
	// adalah pengajuan baru dengan key baru.
	body, _ := json.Marshal(map[string]any{"refund_key": refundKey, "amount": amount, "reason": reason})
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
//
// Idempotency-Key: replay plan yang sama mengembalikan order yang
// sama; replay dengan plan berbeda ditolak 409. Bila pembuatan
// checkout di gateway gagal (order 'failed' tanpa checkout_url),
// retry dengan key yang sama memakai ulang order/provider_order_id
// yang sama dan mencoba lagi ke gateway — bukan insert baru yang
// menabrak unique index (500).
func (s *Server) createCheckout(w http.ResponseWriter, r *http.Request) {
	// Burst fence per akun+IP (docs/bmad/78): checkout memanggil
	// gateway; 10/menit jauh di atas pemakaian sah (termasuk retry
	// idempoten), bot order-spam kena 429.
	if !s.rateLimitExpensive(w, r, "checkout", 10) {
		return
	}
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
	type existingOrder struct {
		id, providerOrderID, plan, status, checkoutURL string
		amount                                         int64
		expiresAt                                      *time.Time
	}
	loadExisting := func() (*existingOrder, error) {
		var ex existingOrder
		err := s.pool.QueryRow(ctx, `SELECT id,provider_order_id,plan_slug,status,amount_minor,checkout_url,expires_at
			FROM payment_orders WHERE user_id=$1 AND idempotency_key=$2`, userID, idem).
			Scan(&ex.id, &ex.providerOrderID, &ex.plan, &ex.status, &ex.amount, &ex.checkoutURL, &ex.expiresAt)
		if err != nil {
			return nil, err
		}
		return &ex, nil
	}
	var existing *existingOrder
	if idem != "" {
		ex, err := loadExisting()
		if err == nil {
			existing = ex
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	if existing != nil && existing.plan != req.PlanID {
		writeErr(w, r, http.StatusConflict, "CONFLICT",
			"Idempotency-Key was already used for a different plan", nil)
		return
	}
	if existing != nil && existing.checkoutURL != "" {
		out := map[string]any{"orderId": existing.id, "providerOrderId": existing.providerOrderID,
			"planId": existing.plan, "amountMinor": existing.amount, "currency": "IDR",
			"status": existing.status, "checkoutUrl": existing.checkoutURL,
			"idempotentReplay": true}
		if existing.expiresAt != nil {
			out["expiresAt"] = iso(*existing.expiresAt)
		}
		writeJSON(w, http.StatusOK, out)
		return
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
	if existing != nil {
		// Retry setelah gateway gagal: order yang sama, nominal yang
		// sama (harga saat order dibuat), provider_order_id yang sama.
		orderUUID, providerOrderID, amount = existing.id, existing.providerOrderID, existing.amount
	} else {
		var idemVal any
		if idem != "" {
			idemVal = idem
		}
		var insertedID string
		err := s.pool.QueryRow(ctx, `INSERT INTO payment_orders
			(id,user_id,plan_slug,provider_order_id,amount_minor,expires_at,idempotency_key)
			VALUES($1,$2,$3,$4,$5,$6,$7)
			ON CONFLICT (user_id,idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
			RETURNING id`, orderUUID, userID, req.PlanID, providerOrderID, amount, expires, idemVal).
			Scan(&insertedID)
		if isNoRows(err) {
			// Balapan dengan request berkey sama: yang menang sudah
			// membuat order; perlakukan seperti replay/retry di atas.
			ex, lerr := loadExisting()
			if lerr != nil {
				s.fail(w, r, lerr)
				return
			}
			if ex.plan != req.PlanID {
				writeErr(w, r, http.StatusConflict, "CONFLICT",
					"Idempotency-Key was already used for a different plan", nil)
				return
			}
			if ex.checkoutURL != "" {
				out := map[string]any{"orderId": ex.id, "providerOrderId": ex.providerOrderID,
					"planId": ex.plan, "amountMinor": ex.amount, "currency": "IDR",
					"status": ex.status, "checkoutUrl": ex.checkoutURL,
					"idempotentReplay": true}
				if ex.expiresAt != nil {
					out["expiresAt"] = iso(*ex.expiresAt)
				}
				writeJSON(w, http.StatusOK, out)
				return
			}
			orderUUID, providerOrderID, amount = ex.id, ex.providerOrderID, ex.amount
		} else if err != nil {
			s.fail(w, r, err)
			return
		}
	}
	res, err := s.paymentAdapter().CreateCheckout(ctx, cfg, providerOrderID, amount, planName, email, name)
	if err != nil {
		_, _ = s.pool.Exec(ctx, `UPDATE payment_orders SET status='failed',updated_at=now()
			WHERE id=$1 AND status IN ('pending','failed')`, orderUUID)
		s.log.Error("midtrans checkout gagal", "err", err, "order", providerOrderID)
		writeErr(w, r, http.StatusBadGateway, "PAYMENT_GATEWAY_ERROR",
			"Payment gateway could not create the checkout", nil)
		return
	}
	if _, err := s.pool.Exec(ctx, `UPDATE payment_orders SET status='pending',checkout_url=$2,
		snap_token=$3,expires_at=$4,updated_at=now() WHERE id=$1`,
		orderUUID, res.RedirectURL, res.Token, expires); err != nil {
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

// parseMinorExact parses a Midtrans amount ("49000.00") as integer
// rupiah with NO rounding: any non-zero fraction, sign, exponent or
// junk is rejected, so "48999.99" can never round up to a 49000 order.
func parseMinorExact(s string) (int64, bool) {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0, false
	}
	intPart, fracPart, hasFrac := strings.Cut(s, ".")
	if intPart == "" || len(intPart) > 15 {
		return 0, false
	}
	for _, c := range intPart {
		if c < '0' || c > '9' {
			return 0, false
		}
	}
	if hasFrac {
		if fracPart == "" || len(fracPart) > 2 {
			return 0, false
		}
		for _, c := range fracPart {
			if c != '0' {
				return 0, false
			}
		}
	}
	v, err := strconv.ParseInt(intPart, 10, 64)
	return v, err == nil
}

// canonicalAmount menormalisasi nominal gateway untuk dedupe:
// "49000.00", "49000.0" dan "49000" adalah nominal yang sama.
// Nominal tak sah dipertahankan apa adanya (trim) supaya tetap
// membedakan event; penolakan nominal terjadi di cek order.
func canonicalAmount(s string) string {
	if v, ok := parseMinorExact(s); ok {
		return strconv.FormatInt(v, 10)
	}
	return strings.TrimSpace(s)
}

// webhookDedupeKey adalah identitas kanonis satu notifikasi:
// provider+order+status+transaction_id+nominal (gross dan refund),
// ditambah status_code+fraud_status supaya capture challenge lalu
// capture accept — tuple selebihnya identik — tidak ikut ter-dedupe
// dan aktivasi tidak hilang. Berbeda dari hash raw bytes, replay
// JSON dengan urutan field/whitespace berbeda menghasilkan key yang
// sama, jadi refund parsial tidak terakumulasi dobel. Format tuple
// ini juga dipakai backfill migrasi 0033; ubah keduanya bersama.
func webhookDedupeKey(n midtransNotification) string {
	return strings.Join([]string{
		"midtrans", n.OrderID, n.TransactionStatus, n.StatusCode,
		n.FraudStatus, n.TransactionID,
		canonicalAmount(n.GrossAmount), canonicalAmount(n.RefundAmount),
	}, "\x1f")
}

// paymentWebhook: POST /v1/webhooks/payments/midtrans (publik,
// signature adalah autentikasinya). Idempoten: notifikasi kanonis
// sama tidak diproses dua kali, transisi paid hanya sekali.
//
// State machine (status tidak pernah regresi):
//   - settlement/capture sah dari pending -> paid + aktivasi.
//   - settlement/capture sah SETELAH expired/cancelled/failed tetap
//     mengaktifkan: uang sudah masuk (signature + nominal persis
//     terverifikasi), menolaknya berarti mengambil uang tanpa
//     memberi akses. Dicatat audit lateSettlement + status lama.
//   - settlement setelah paid/partially_refunded/refund_requested/
//     refunded: no-op (sudah aktif / sudah dikembalikan).
//   - refund/partial_refund/chargeback hanya dari paid-ish; status
//     refunded tidak pernah turun lagi ke partially_refunded.
//   - expire/cancel/deny/failure hanya dari pending.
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
	if subtle.ConstantTimeCompare([]byte(expected),
		[]byte(strings.ToLower(strings.TrimSpace(n.SignatureKey)))) != 1 {
		// Tercatat untuk alert admin (docs/bmad/78): sebelumnya
		// kegagalan signature tidak meninggalkan jejak di DB.
		// Pagu 200/jam supaya penyerang tidak membanjiri audit_log.
		ip, _ := ctx.Value(ctxClientIP).(string)
		ua, _ := ctx.Value(ctxUserAgent).(string)
		_, _ = s.pool.Exec(ctx, `INSERT INTO audit_log(id,actor_id,action,target,detail,ip_address,user_agent)
			SELECT $1,NULL,'payment.webhook_invalid_signature',$2,'{}'::jsonb,$3,$4
			WHERE (SELECT COUNT(*) FROM audit_log
			       WHERE action='payment.webhook_invalid_signature'
			         AND created_at > now() - interval '1 hour') < 200`,
			platform.NewUUID(), n.OrderID, ip, ua)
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
	// Dedupe kanonis, bukan raw bytes: insert ini juga pagar
	// konkurensi — webhook paralel yang sama menunggu transaksi
	// pertama commit lalu kena DO NOTHING, jadi tepat satu yang
	// memproses (aktivasi/akumulasi refund tepat sekali).
	tag, err := tx.Exec(ctx, `INSERT INTO payment_webhook_events
		(id,provider,provider_order_id,transaction_status,fraud_status,payload_hash,payload,dedupe_key)
		VALUES($1,'midtrans',$2,$3,$4,$5,$6,$7)
		ON CONFLICT DO NOTHING`,
		platform.NewUUID(), n.OrderID, n.TransactionStatus, n.FraudStatus,
		hex.EncodeToString(hashSum[:]), raw, webhookDedupeKey(n))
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
	var amount, refundedSoFar int64
	err = tx.QueryRow(ctx, `SELECT id,user_id,plan_slug,status,amount_minor,refund_amount_minor
		FROM payment_orders WHERE provider_order_id=$1 FOR UPDATE`, n.OrderID).
		Scan(&orderID, &userID, &planSlug, &status, &amount, &refundedSoFar)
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
	// gross_amount Midtrans berformat "49000.00"; harus persis order,
	// tanpa rounding.
	gross, ok := parseMinorExact(n.GrossAmount)
	if !ok || gross != amount {
		// Nominal tidak cocok TIDAK di-rollback tanpa jejak: event
		// webhook + audit dicommit supaya admin melihatnya (alert
		// payment_webhook_amount_mismatch di overview) — signature
		// sah tapi nominal beda berarti uang/gateway bermasalah.
		// State order tidak diubah dan tidak ada aktivasi. Replay
		// notifikasi yang sama kena dedupe kanonis, jadi audit
		// tidak berlipat.
		if err := audit(ctx, tx, "", "payment.webhook_amount_mismatch", orderID,
			map[string]any{"providerOrderId": n.OrderID,
				"transactionStatus": n.TransactionStatus,
				"transactionId":     n.TransactionID,
				"expectedMinor":     amount,
				"receivedGross":     n.GrossAmount}); err != nil {
			s.fail(w, r, err)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
		s.log.Error("webhook nominal tidak cocok", "order", n.OrderID,
			"expected", amount, "received", n.GrossAmount)
		writeErr(w, r, http.StatusBadRequest, "AMOUNT_MISMATCH", "Payment amount does not match the order", nil)
		return
	}
	now := s.now()
	paid := n.StatusCode == "200" && n.FraudStatus != "challenge" && n.FraudStatus != "deny" &&
		(n.TransactionStatus == "settlement" || n.TransactionStatus == "capture")
	isRefund := n.TransactionStatus == "refund" || n.TransactionStatus == "partial_refund" ||
		n.TransactionStatus == "chargeback" || n.TransactionStatus == "partial_chargeback"
	switch {
	case paid && (status == "pending" || status == "expired" ||
		status == "cancelled" || status == "failed"):
		if err := s.activatePaidOrder(ctx, tx, orderID, userID, planSlug, status, n, raw, now); err != nil {
			s.fail(w, r, err)
			return
		}
	case isRefund && (status == "paid" || status == "partially_refunded" ||
		status == "refund_requested" || status == "refunded"):
		if err := s.applyRefund(ctx, tx, orderID, userID, planSlug, status, amount, refundedSoFar, n, raw, now); err != nil {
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
	default:
		// Notifikasi yang tidak mengubah state (mis. expire setelah
		// paid, refund untuk order yang belum pernah paid, settlement
		// setelah refund): event sudah tercatat, status tidak regresi.
		if _, err := tx.Exec(ctx, `UPDATE payment_orders SET last_notification=$2,updated_at=now()
			WHERE id=$1`, orderID, raw); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// activatePaidOrder memberi periode plan order ini tepat sekali
// (caller memegang lock baris order; status lama pending/expired/
// cancelled/failed). Perpanjangan menambah periode SETELAH ends_at
// entitlement premium aktif dan mencatat segment-nya di order
// (periode order + keadaan sebelumnya) supaya refund penuh hanya
// mengurangi periode order itu — grant manual sebelumnya utuh.
// Kuota voice bulan berjalan tidak digandakan: perpanjangan tidak
// memberi grant baru untuk bulan ini (lihat marker di bawah);
// grant periode berikutnya datang dari refill bulanan
// ensureEntitlement saat bulan berganti.
func (s *Server) activatePaidOrder(ctx context.Context, tx pgx.Tx, orderID, userID, planSlug, prevStatus string, n midtransNotification, raw []byte, now time.Time) error {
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
	var entID, prevPlan, prevSource string
	var prevEnds, prevStarts time.Time
	var prevCancelled *time.Time
	err := tx.QueryRow(ctx, `SELECT id,plan_slug,source,starts_at,ends_at,cancelled_at FROM entitlements
		WHERE user_id=$1 AND plan_slug<>'free' AND revoked_at IS NULL
		  AND starts_at<=$2 AND ends_at>$2
		ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, userID, now).
		Scan(&entID, &prevPlan, &prevSource, &prevStarts, &prevEnds, &prevCancelled)
	var periodStart, periodEnd time.Time
	var segPrevEnds, segPrevCancelled *time.Time
	var segPrevPlan, segPrevSource any
	if err == nil {
		// Perpanjangan entitlement yang sedang aktif (bisa grant
		// manual): catat keadaan sebelumnya di order.
		periodStart, periodEnd = prevEnds, period(prevEnds)
		segPrevEnds, segPrevCancelled = &prevEnds, prevCancelled
		segPrevPlan, segPrevSource = prevPlan, prevSource
		if _, err := tx.Exec(ctx, `UPDATE entitlements SET plan_slug=$2,source='midtrans',
			ends_at=$3,cancelled_at=NULL WHERE id=$1`, entID, planSlug, periodEnd); err != nil {
			return err
		}
		// T2: jangan gandakan kuota bulan berjalan. Entitlement yang
		// sebelumnya BUKAN refill-bulanan (plan bulanan/grant pendek)
		// sudah memegang grant periode berjalan (grant:<ent>); setelah
		// diperpanjang durasinya >35 hari sehingga ensureEntitlement
		// akan mengira ini refill bulanan dan memberi grant:<ent>:<bulan>
		// kedua di bulan yang sama. Marker grant 0 detik dengan key
		// bulan ini menutupnya; bulan berikutnya refill normal.
		// Entitlement yang sudah refill-bulanan tidak perlu marker:
		// grant bulan ini (bila belum ada) memang hak bulan ini.
		var prevInterval string
		if err := tx.QueryRow(ctx, `SELECT billing_interval FROM plans WHERE slug=$1`, prevPlan).
			Scan(&prevInterval); err != nil {
			return err
		}
		refillBefore := prevInterval == "year" || prevEnds.Sub(prevStarts) > 35*24*time.Hour
		refillAfter := interval == "year" || periodEnd.Sub(prevStarts) > 35*24*time.Hour
		if !refillBefore && refillAfter {
			idem := "grant:" + entID + ":" + now.UTC().Format("2006-01")
			if err := ledgerInsert(ctx, tx, userID, entID, "", "grant", 0, idem,
				"perpanjangan: kuota bulan berjalan tidak digandakan"); err != nil {
				return err
			}
		}
	} else if isNoRows(err) {
		entID = platform.NewUUID()
		periodStart, periodEnd = now, period(now)
		if _, err := tx.Exec(ctx, `INSERT INTO entitlements(id,user_id,plan_slug,source,reason,starts_at,ends_at)
			VALUES($1,$2,$3,'midtrans',$4,$5,$6)`, entID, userID, planSlug,
			"order "+n.OrderID, periodStart, periodEnd); err != nil {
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
		provider_transaction_id=$3,entitlement_id=$4,paid_at=$5,last_notification=$6,
		entitlement_period_starts_at=$7,entitlement_period_ends_at=$8,
		entitlement_prev_ends_at=$9,entitlement_prev_plan_slug=$10,
		entitlement_prev_source=$11,entitlement_prev_cancelled_at=$12,updated_at=now()
		WHERE id=$1`, orderID, n.PaymentType, n.TransactionID, entID, now, raw,
		periodStart, periodEnd, segPrevEnds, segPrevPlan, segPrevSource, segPrevCancelled); err != nil {
		return err
	}
	if _, err := s.notifyDeduped(ctx, tx, userID, "payment", "payment:"+orderID,
		"Premium activated",
		"Your "+planName+" plan is active until "+periodEnd.UTC().Format("2006-01-02")+"."); err != nil {
		return err
	}
	return audit(ctx, tx, userID, "payment.paid", orderID,
		map[string]any{"planId": planSlug, "providerOrderId": n.OrderID,
			"periodStart":    periodStart.UTC().Format(time.RFC3339),
			"until":          periodEnd.UTC().Format(time.RFC3339),
			"previousStatus": prevStatus,
			"lateSettlement": prevStatus != "pending"})
}

// applyRefund menerapkan refund/chargeback gateway. Refund parsial
// diakumulasi dari refund_amount tiap notifikasi; partial_refund
// TANPA refund_amount yang sah tidak pernah mencabut penuh (status
// partially_refunded, akumulasi tidak berubah, akses utuh). Status
// refunded tidak regresi. Refund penuh hanya mengurangi periode
// segment order ini (T1).
func (s *Server) applyRefund(ctx context.Context, tx pgx.Tx, orderID, userID, planSlug, prevStatus string, amount, refundedSoFar int64, n midtransNotification, raw []byte, now time.Time) error {
	partial := n.TransactionStatus == "partial_refund" || n.TransactionStatus == "partial_chargeback"
	refundAmt, amtOK := parseMinorExact(n.RefundAmount)
	accumulated := refundedSoFar
	unknownAmount := false
	switch {
	case partial && amtOK && refundAmt > 0:
		accumulated = refundedSoFar + refundAmt
		if accumulated > amount {
			accumulated = amount
		}
	case partial:
		// Nominal parsial tidak diketahui: jangan tebak, jangan
		// cabut penuh.
		unknownAmount = true
	default: // refund/chargeback penuh menurut gateway
		accumulated = amount
	}
	full := accumulated >= amount
	newStatus := "partially_refunded"
	if full {
		newStatus = "refunded"
	}
	if prevStatus == "refunded" {
		newStatus = "refunded" // tidak regresi
	}
	var entID *string
	var segStart, segEnd, segPrevEnds, segPrevCancelled *time.Time
	var segPrevPlan, segPrevSource *string
	// Refund terkonfirmasi webhook mengonsumsi refund_key pengajuan
	// admin: refund sisa berikutnya pengajuan baru (key baru dari
	// refundedSoFar yang sudah berubah). Bila nominal parsial tidak
	// diketahui, rumus deterministik menghasilkan key yang sama lagi
	// untuk sisa yang sama, jadi tetap tidak dobel di gateway.
	if err := tx.QueryRow(ctx, `UPDATE payment_orders SET status=$2,refund_amount_minor=$3,
		refunded_at=$4,last_notification=$5,refund_key='',refund_key_amount_minor=0,
		updated_at=now() WHERE id=$1
		RETURNING entitlement_id,entitlement_period_starts_at,entitlement_period_ends_at,
		entitlement_prev_ends_at,entitlement_prev_plan_slug,entitlement_prev_source,
		entitlement_prev_cancelled_at`,
		orderID, newStatus, accumulated, now, raw).
		Scan(&entID, &segStart, &segEnd, &segPrevEnds, &segPrevPlan, &segPrevSource, &segPrevCancelled); err != nil {
		return err
	}
	// Cabut hanya saat transisi MENJADI refunded penuh; notifikasi
	// refund berikutnya untuk order yang sudah refunded tidak
	// mengurangi periode dua kali.
	if full && prevStatus != "refunded" && entID != nil {
		if err := s.revokeOrderPeriod(ctx, tx, orderID, planSlug, *entID,
			segStart, segEnd, segPrevEnds, segPrevCancelled, segPrevPlan, segPrevSource, now); err != nil {
			return err
		}
		if _, err := s.notifyDeduped(ctx, tx, userID, "payment", "payment-refund:"+orderID,
			"Premium refunded",
			"Your payment was refunded and Premium access from that order has ended."); err != nil {
			return err
		}
	}
	return audit(ctx, tx, userID, "payment.refund", orderID,
		map[string]any{"full": full, "partial": partial,
			"refundAmountMinor": accumulated, "unknownAmount": unknownAmount,
			"previousStatus": prevStatus, "providerOrderId": n.OrderID})
}

// revokeOrderPeriod mengurangi hanya periode yang ditambahkan order
// ini dari entitlement-nya. Segment tercatat: ends_at dikurangi
// durasi segment; bila kembali ke titik sebelum perpanjangan,
// plan/source/cancelled sebelumnya dipulihkan (grant manual utuh).
// Order lama tanpa segment: bila entitlement dipakai order paid lain
// atau bukan dibuat order ini, kurangi satu periode plan; selain itu
// entitlement memang milik order ini dan dicabut.
func (s *Server) revokeOrderPeriod(ctx context.Context, tx pgx.Tx, orderID, planSlug, entID string,
	segStart, segEnd, segPrevEnds, segPrevCancelled *time.Time,
	segPrevPlan, segPrevSource *string, now time.Time) error {
	var entEnds time.Time
	var entReason string
	var entRevoked *time.Time
	err := tx.QueryRow(ctx, `SELECT ends_at,reason,revoked_at FROM entitlements
		WHERE id=$1 FOR UPDATE`, entID).Scan(&entEnds, &entReason, &entRevoked)
	if isNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if entRevoked != nil {
		return nil // sudah dicabut admin; jangan utak-atik
	}
	if segStart != nil && segEnd != nil && segPrevEnds != nil {
		// Order perpanjangan: kurangi durasi segment-nya saja.
		newEnds := entEnds.Add(-segEnd.Sub(*segStart))
		if !newEnds.After(segPrevEnds.Add(time.Second)) && segPrevPlan != nil && segPrevSource != nil {
			// Kembali persis ke keadaan sebelum perpanjangan.
			_, err := tx.Exec(ctx, `UPDATE entitlements SET ends_at=$2,plan_slug=$3,
				source=$4,cancelled_at=$5 WHERE id=$1`,
				entID, *segPrevEnds, *segPrevPlan, *segPrevSource, segPrevCancelled)
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE entitlements SET ends_at=$2 WHERE id=$1`, entID, newEnds)
		return err
	}
	if segStart != nil && segEnd != nil {
		// Order pembuat entitlement ini (segment tanpa prev): cabut
		// hanya entitlement order ini.
		_, err := tx.Exec(ctx, `UPDATE entitlements SET revoked_at=$2 WHERE id=$1 AND revoked_at IS NULL`,
			entID, now)
		return err
	}
	// Order lama (sebelum segment dicatat).
	var otherPaid int
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM payment_orders
		WHERE entitlement_id=$1 AND id<>$2
		  AND status IN ('paid','partially_refunded','refund_requested')`,
		entID, orderID).Scan(&otherPaid); err != nil {
		return err
	}
	if otherPaid == 0 && strings.HasPrefix(entReason, "order ") {
		_, err := tx.Exec(ctx, `UPDATE entitlements SET revoked_at=$2 WHERE id=$1 AND revoked_at IS NULL`,
			entID, now)
		return err
	}
	// Entitlement bersama / grant manual yang diperpanjang order lama:
	// kurangi satu periode plan order ini, jangan cabut seluruhnya.
	var interval string
	if err := tx.QueryRow(ctx, `SELECT billing_interval FROM plans WHERE slug=$1`, planSlug).
		Scan(&interval); err != nil {
		return err
	}
	newEnds := entEnds.AddDate(0, -1, 0)
	if interval == "year" {
		newEnds = entEnds.AddDate(-1, 0, 0)
	}
	_, err = tx.Exec(ctx, `UPDATE entitlements SET ends_at=$2 WHERE id=$1`, entID, newEnds)
	return err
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

var paymentOrderStatuses = map[string]bool{
	"pending": true, "paid": true, "failed": true, "expired": true,
	"cancelled": true, "refund_requested": true, "refunded": true,
	"partially_refunded": true,
}

// adminListPayments: GET /v1/admin/payments?status=&q=&limit=&offset=
// Filter status tidak dikenal / limit / offset tidak valid -> 422,
// bukan diam-diam kosong. q mencari email, provider order id, order
// id, dan plan (substring, wildcard LIKE ter-escape).
func (s *Server) adminListPayments(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	status := strings.TrimSpace(query.Get("status"))
	if status != "" && !paymentOrderStatuses[status] {
		adminParamErr(w, r, "status filter is not a known payment status")
		return
	}
	limit := 50
	if v := query.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 100 {
			adminParamErr(w, r, "limit must be an integer between 1 and 100")
			return
		}
		limit = n
	}
	offset := 0
	if v := query.Get("offset"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 {
			adminParamErr(w, r, "offset must be an integer >= 0")
			return
		}
		offset = n
	}
	q := strings.TrimSpace(query.Get("q"))
	ctx := r.Context()
	where := `WHERE ($1='' OR o.status=$1)
		AND ($2='' OR u.email ILIKE $2 ESCAPE '\'
			OR o.provider_order_id ILIKE $2 ESCAPE '\'
			OR o.id::text ILIKE $2 ESCAPE '\'
			OR o.plan_slug ILIKE $2 ESCAPE '\')`
	pattern := adminSearchPattern(q)
	var total int64
	if err := s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM payment_orders o
		JOIN users u ON u.id=o.user_id `+where, status, pattern).Scan(&total); err != nil {
		s.fail(w, r, err)
		return
	}
	rows, err := s.pool.Query(ctx, `SELECT o.id,o.user_id,u.email,o.plan_slug,o.provider_order_id,
		o.amount_minor,o.refund_amount_minor,o.status,o.payment_type,o.paid_at,o.refunded_at,
		o.refund_requested_at,o.created_at
		FROM payment_orders o JOIN users u ON u.id=o.user_id
		`+where+` ORDER BY o.created_at DESC,o.id DESC LIMIT $3 OFFSET $4`,
		status, pattern, limit, offset)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id, userID, email, plan, providerOrderID, st, paymentType string
		var amount, refundAmount int64
		var paidAt, refundedAt, refundRequestedAt *time.Time
		var createdAt time.Time
		if err := rows.Scan(&id, &userID, &email, &plan, &providerOrderID, &amount,
			&refundAmount, &st, &paymentType, &paidAt, &refundedAt, &refundRequestedAt, &createdAt); err != nil {
			s.fail(w, r, err)
			return
		}
		item := paymentOrderJSON(id, plan, st, amount, "", paymentType, paidAt, &createdAt)
		item["userId"], item["email"], item["providerOrderId"] = userID, email, providerOrderID
		item["refundAmountMinor"] = refundAmount
		if refundedAt != nil {
			item["refundedAt"] = iso(*refundedAt)
		}
		if refundRequestedAt != nil {
			item["refundRequestedAt"] = iso(*refundRequestedAt)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items": items, "total": total, "limit": limit, "offset": offset,
	})
}

// adminRefundPayment mengajukan refund sisa nominal order ke gateway.
// State refund_requested + audit + refund_key persisten ditulis
// SEBELUM panggilan gateway: pengajuan kedua (klik dobel / admin
// lain) ditolak 409, dan bila gateway gagal/timeout state
// dikembalikan + audit kegagalan TETAPI refund_key dipertahankan —
// retry admin memakai key yang sama, jadi gateway yang ternyata
// sudah memproses refund pertama menolak retry sebagai duplikat,
// bukan refund kedua. Status final tetap dari webhook refund.
func (s *Server) adminRefundPayment(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Reason string `json:"reason"`
	}
	if r.ContentLength > 0 && !decode(w, r, &req) {
		return
	}
	req.Reason = strings.TrimSpace(req.Reason)
	if req.Reason == "" {
		req.Reason = "Refund by admin"
	}
	if len(req.Reason) > 500 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Refund reason is too long (max 500 characters)", nil)
		return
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
	orderID := r.PathValue("id")
	adminID := claims(r).Subject
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var providerOrderID, status, storedRefundKey string
	var amount, refundedSoFar, storedRefundKeyAmount int64
	err = tx.QueryRow(ctx, `SELECT provider_order_id,status,amount_minor,refund_amount_minor,
		refund_key,refund_key_amount_minor
		FROM payment_orders WHERE id=$1 FOR UPDATE`, orderID).
		Scan(&providerOrderID, &status, &amount, &refundedSoFar,
			&storedRefundKey, &storedRefundKeyAmount)
	if err != nil {
		if isNoRows(err) {
			s.fail(w, r, errNotFound)
			return
		}
		s.fail(w, r, err)
		return
	}
	if status != "paid" && status != "partially_refunded" {
		writeErr(w, r, http.StatusConflict, "CONFLICT",
			"Only a paid order can be refunded (current status: "+status+")", nil)
		return
	}
	remaining := amount - refundedSoFar
	if remaining <= 0 {
		writeErr(w, r, http.StatusConflict, "CONFLICT", "Order is already fully refunded", nil)
		return
	}
	// refund_key deterministik per pengajuan: order + yang sudah
	// ter-refund + sisa yang diajukan. Retry sesudah timeout (state
	// dikembalikan, refundedSoFar belum berubah) menghasilkan key
	// yang sama; refund sisa sesudah refund parsial terkonfirmasi
	// menghasilkan key berbeda karena refundedSoFar berubah. Key
	// tersimpan dipakai ulang bila nominalnya sama (mis. baris lama
	// dari pengajuan yang gagal).
	refundKey := storedRefundKey
	if refundKey == "" || storedRefundKeyAmount != remaining {
		refundKey = fmt.Sprintf("refund-%s-%d-%d", providerOrderID, refundedSoFar, remaining)
	}
	now := s.now()
	if _, err := tx.Exec(ctx, `UPDATE payment_orders SET status='refund_requested',
		refund_requested_at=$2,refund_reason=$3,refund_key=$4,
		refund_key_amount_minor=$5,updated_at=now() WHERE id=$1`,
		orderID, now, req.Reason, refundKey, remaining); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := audit(ctx, tx, adminID, "payment.refund_requested", orderID,
		map[string]any{"providerOrderId": providerOrderID, "amountMinor": remaining,
			"reason": req.Reason, "previousStatus": status,
			"refundKey": refundKey}); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.paymentAdapter().Refund(ctx, cfg, providerOrderID, remaining, req.Reason, refundKey); err != nil {
		s.log.Error("midtrans refund gagal", "err", err, "order", providerOrderID)
		// Gateway gagal/timeout: kembalikan state supaya admin bisa
		// mencoba lagi, catat kegagalannya di audit, dan PERTAHANKAN
		// refund_key — timeout bisa berarti gateway sudah memproses,
		// retry dengan key sama tidak menjadi refund kedua.
		if rtx, rerr := s.pool.Begin(ctx); rerr == nil {
			_, _ = rtx.Exec(ctx, `UPDATE payment_orders SET status=$2,updated_at=now()
				WHERE id=$1 AND status='refund_requested'`, orderID, status)
			_ = audit(ctx, rtx, adminID, "payment.refund_request_failed", orderID,
				map[string]any{"providerOrderId": providerOrderID, "amountMinor": remaining,
					"reason": req.Reason, "refundKey": refundKey})
			_ = rtx.Commit(ctx)
		}
		writeErr(w, r, http.StatusBadGateway, "PAYMENT_GATEWAY_ERROR",
			"Payment gateway could not process the refund", nil)
		return
	}
	// Status final datang lewat webhook refund; jangan klaim selesai
	// sebelum gateway mengonfirmasi.
	writeJSON(w, http.StatusAccepted, map[string]any{
		"ok": true, "status": "refund_requested", "amountMinor": remaining,
	})
}
