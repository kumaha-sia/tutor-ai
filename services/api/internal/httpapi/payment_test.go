package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Fake Midtrans setia protokol: Snap create (Basic Auth server key),
// refund Core API. Webhook ditandatangani helper yang sama dengan
// rumus resmi SHA512(order+status+gross+signatureSecret).
func fakeMidtrans(t *testing.T) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("POST /snap/v1/transactions", func(w http.ResponseWriter, r *http.Request) {
		user, pass, ok := r.BasicAuth()
		if !ok || user != "SB-Mid-server-test" || pass != "" {
			w.WriteHeader(401)
			return
		}
		var body struct {
			TransactionDetails struct {
				OrderID     string `json:"order_id"`
				GrossAmount int64  `json:"gross_amount"`
			} `json:"transaction_details"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body.TransactionDetails.GrossAmount != 49000 && body.TransactionDetails.GrossAmount != 399000 {
			w.WriteHeader(400)
			return
		}
		w.WriteHeader(201)
		fmt.Fprintf(w, `{"token":"snap-token-1","redirect_url":"https://app.sandbox.midtrans.com/snap/v2/vtweb/snap-token-1"}`)
	})
	mux.HandleFunc("POST /v2/{order}/refund", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"status_code":"200","status_message":"Refund approved"}`)
	})
	ts := httptest.NewServer(mux)
	t.Cleanup(ts.Close)
	return ts
}

func webhookBody(orderID, status, statusCode, gross, secret string) map[string]any {
	return map[string]any{
		"order_id": orderID, "status_code": statusCode, "gross_amount": gross,
		"transaction_status": status, "fraud_status": "accept",
		"payment_type": "qris", "transaction_id": "txn-1", "currency": "IDR",
		"signature_key": midtransSignature(orderID, statusCode, gross, secret),
	}
}

func TestPaymentGatewayFlow(t *testing.T) {
	s, ts := reset(t)
	fake := fakeMidtrans(t)
	s.cfg.MidtransBaseURL = fake.URL
	defer func() { s.cfg.MidtransBaseURL = "" }()
	admin := makeAdmin(t, ts)
	access, _, _ := register(t, ts, "bayar@lerivo.test")

	// Belum konfigurasi: 503 jujur.
	code, _, raw := do(t, ts, "POST", "/v1/me/subscription/checkout", access,
		map[string]any{"planId": "premium"}, nil)
	if code != 503 {
		t.Fatalf("checkout belum konfigurasi = %d %s, want 503", code, raw)
	}
	// Admin konfigurasi sandbox + secret terenkripsi write-only.
	code, body, raw := do(t, ts, "PUT", "/v1/admin/payment-gateway", admin, map[string]any{
		"environment": "sandbox", "enabled": true, "clientKey": "SB-Mid-client-test",
		"serverKey": "SB-Mid-server-test", "signatureSecret": "sig-secret-test-123",
	}, nil)
	if code != 200 || body["configured"] != true || strings.Contains(raw, "SB-Mid-server-test") {
		t.Fatalf("put config = %d %s", code, raw)
	}
	// Checkout Rp49.000.
	code, body, raw = do(t, ts, "POST", "/v1/me/subscription/checkout", access,
		map[string]any{"planId": "premium"}, nil)
	if code != 201 || body["amountMinor"].(float64) != 49000 || body["checkoutUrl"] == "" {
		t.Fatalf("checkout = %d %s", code, raw)
	}
	orderID, providerOrderID := body["orderId"].(string), body["providerOrderId"].(string)

	// Signature salah ditolak, tidak mengaktifkan.
	bad := webhookBody(providerOrderID, "settlement", "200", "49000.00", "secret-salah")
	code, _, _ = do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "", bad, nil)
	if code != 403 {
		t.Fatalf("webhook signature salah = %d, want 403", code)
	}
	// Pending tidak mengaktifkan.
	code, _, raw = do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "",
		webhookBody(providerOrderID, "pending", "201", "49000.00", "sig-secret-test-123"), nil)
	if code != 200 {
		t.Fatalf("webhook pending = %d %s", code, raw)
	}
	_, sub, _ := do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if sub["status"] != "trial" || sub["source"] != "trial" {
		t.Fatalf("pending mengaktifkan berbayar: status=%v source=%v", sub["status"], sub["source"])
	}
	// Settlement mengaktifkan tepat sekali; replay duplikat aman.
	settle := webhookBody(providerOrderID, "settlement", "200", "49000.00", "sig-secret-test-123")
	for i := 0; i < 2; i++ {
		code, _, raw = do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "", settle, nil)
		if code != 200 {
			t.Fatalf("webhook settlement #%d = %d %s", i, code, raw)
		}
	}
	_, sub, raw = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if sub["planId"] != "premium" || sub["status"] != "active" {
		t.Fatalf("settlement tidak mengaktifkan: %s", raw)
	}
	_, order, _ := do(t, ts, "GET", "/v1/me/subscription/orders/"+orderID, access, nil, nil)
	if order["status"] != "paid" {
		t.Fatalf("order status = %v, want paid", order["status"])
	}
	// Admin melihat transaksi.
	code, list, raw := do(t, ts, "GET", "/v1/admin/payments", admin, nil, nil)
	if code != 200 || len(list["items"].([]any)) != 1 {
		t.Fatalf("admin payments = %d %s", code, raw)
	}
	// Refund admin -> 202, webhook refund mencabut akses.
	code, _, raw = do(t, ts, "POST", "/v1/admin/payments/"+orderID+"/refund", admin,
		map[string]any{"reason": "tes"}, nil)
	if code != 202 {
		t.Fatalf("refund = %d %s, want 202", code, raw)
	}
	refund := webhookBody(providerOrderID, "refund", "200", "49000.00", "sig-secret-test-123")
	refund["refund_amount"] = "49000.00"
	code, _, raw = do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "", refund, nil)
	if code != 200 {
		t.Fatalf("webhook refund = %d %s", code, raw)
	}
	_, sub, _ = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if sub["status"] != "trial" || sub["source"] != "trial" {
		t.Fatalf("refund tidak mencabut berbayar/memulihkan trial: status=%v source=%v", sub["status"], sub["source"])
	}
	// Order expire jujur.
	code, body, _ = do(t, ts, "POST", "/v1/me/subscription/checkout", access,
		map[string]any{"planId": "premium-annual"}, nil)
	if code != 201 || body["amountMinor"].(float64) != 399000 {
		t.Fatalf("checkout tahunan = %d %v", code, body)
	}
	code, _, _ = do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "",
		webhookBody(body["providerOrderId"].(string), "expire", "407", "399000.00", "sig-secret-test-123"), nil)
	if code != 200 {
		t.Fatalf("webhook expire = %d", code)
	}
	_, order, _ = do(t, ts, "GET", "/v1/me/subscription/orders/"+body["orderId"].(string), access, nil, nil)
	if order["status"] != "expired" {
		t.Fatalf("order expire status = %v", order["status"])
	}
}
