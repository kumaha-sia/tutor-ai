package httpapi

// Regression tests perbaikan audit payment/admin (T1/T2/S1–S6):
// refund perpanjangan hanya mengurangi periode order itu, kuota
// voice bulan berjalan tidak digandakan renewal, idempotency
// checkout retry, settlement setelah expire, refund parsial
// akumulasi tanpa regresi, refund admin teraudit anti-dobel,
// list admin pagination/search/filter, overview pendapatan nyata.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakeGateway struct {
	mu         sync.Mutex
	failSnap   bool
	evilURL    bool
	failRefund bool
	refundKeys []string
}

func (f *fakeGateway) server(t *testing.T) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("POST /snap/v1/transactions", func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		fail, evil := f.failSnap, f.evilURL
		f.mu.Unlock()
		if fail {
			w.WriteHeader(500)
			fmt.Fprint(w, `{"error":"gateway down"}`)
			return
		}
		url := "https://app.sandbox.midtrans.com/snap/v2/vtweb/tok"
		if evil {
			url = "https://evil.example.com/snap/tok"
		}
		w.WriteHeader(201)
		fmt.Fprintf(w, `{"token":"tok","redirect_url":%q}`, url)
	})
	mux.HandleFunc("POST /v2/{order}/refund", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			RefundKey string `json:"refund_key"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		f.mu.Lock()
		fail := f.failRefund
		f.refundKeys = append(f.refundKeys, body.RefundKey)
		f.mu.Unlock()
		if fail {
			w.WriteHeader(500)
			fmt.Fprint(w, `{"status_code":"500"}`)
			return
		}
		fmt.Fprint(w, `{"status_code":"200","status_message":"Refund approved"}`)
	})
	ts := httptest.NewServer(mux)
	t.Cleanup(ts.Close)
	return ts
}

func (f *fakeGateway) set(failSnap, evilURL, failRefund bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.failSnap, f.evilURL, f.failRefund = failSnap, evilURL, failRefund
}

func (f *fakeGateway) keys() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.refundKeys...)
}

const paySigSecret = "sig-secret-test-123"

func setupGateway(t *testing.T, s *Server, ts *httptest.Server, fakeURL string) string {
	t.Helper()
	s.cfg.MidtransBaseURL = fakeURL
	t.Cleanup(func() { s.cfg.MidtransBaseURL = "" })
	admin := makeAdmin(t, ts)
	code, _, raw := do(t, ts, "PUT", "/v1/admin/payment-gateway", admin, map[string]any{
		"environment": "sandbox", "enabled": true, "clientKey": "SB-Mid-client-test",
		"serverKey": "SB-Mid-server-test", "signatureSecret": paySigSecret,
	}, nil)
	if code != 200 {
		t.Fatalf("put config = %d %s", code, raw)
	}
	return admin
}

func checkout(t *testing.T, ts *httptest.Server, access, plan, idem string) (int, map[string]any, string) {
	t.Helper()
	var headers map[string]string
	if idem != "" {
		headers = map[string]string{"Idempotency-Key": idem}
	}
	return do(t, ts, "POST", "/v1/me/subscription/checkout", access,
		map[string]any{"planId": plan}, headers)
}

func webhook(t *testing.T, ts *httptest.Server, providerOrderID, status, statusCode, gross string, extra map[string]any) int {
	t.Helper()
	body := webhookBody(providerOrderID, status, statusCode, gross, paySigSecret)
	for k, v := range extra {
		body[k] = v
	}
	code, _, raw := do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "", body, nil)
	if code != 200 {
		t.Fatalf("webhook %s %s = %d %s", status, providerOrderID, code, raw)
	}
	return code
}

func subscription(t *testing.T, ts *httptest.Server, access string) map[string]any {
	t.Helper()
	code, sub, raw := do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	if code != 200 {
		t.Fatalf("subscription = %d %s", code, raw)
	}
	return sub
}

func availableSeconds(sub map[string]any) float64 {
	return sub["quota"].(map[string]any)["availableSeconds"].(float64)
}

func periodEnd(t *testing.T, sub map[string]any) time.Time {
	t.Helper()
	raw, _ := sub["periodEnd"].(string)
	parsed, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		t.Fatalf("periodEnd %q: %v", raw, err)
	}
	return parsed
}

func buyAndSettle(t *testing.T, ts *httptest.Server, access, plan string) (orderID, providerOrderID string) {
	t.Helper()
	code, body, raw := checkout(t, ts, access, plan, "")
	if code != 201 {
		t.Fatalf("checkout %s = %d %s", plan, code, raw)
	}
	orderID, providerOrderID = body["orderId"].(string), body["providerOrderId"].(string)
	gross := "49000.00"
	if plan == "premium-annual" {
		gross = "399000.00"
	}
	webhook(t, ts, providerOrderID, "settlement", "200", gross, nil)
	return orderID, providerOrderID
}

func TestPaymentAuditRenewalRefundQuota(t *testing.T) {
	s, ts := reset(t)
	fake := &fakeGateway{}
	admin := setupGateway(t, s, ts, fake.server(t).URL)

	// T2+T1: beli, perpanjang plan sama, refund perpanjangan.
	access, _, renewUserID := register(t, ts, "renew@lerivo.test")
	_, provider1 := buyAndSettle(t, ts, access, "premium")
	sub := subscription(t, ts, access)
	if sub["planId"] != "premium" || availableSeconds(sub) != 18000 {
		t.Fatalf("setelah beli: plan=%v avail=%v", sub["planId"], availableSeconds(sub))
	}
	firstEnd := periodEnd(t, sub)

	_, provider2 := buyAndSettle(t, ts, access, "premium")
	sub = subscription(t, ts, access)
	if availableSeconds(sub) != 18000 {
		t.Fatalf("T2: kuota bulan berjalan digandakan renewal: avail=%v, mau 18000", availableSeconds(sub))
	}
	if !periodEnd(t, sub).After(firstEnd.AddDate(0, 0, 20)) {
		t.Fatalf("renewal tidak memperpanjang: %v -> %v", firstEnd, periodEnd(t, sub))
	}

	// Refund penuh order perpanjangan: periode pertama utuh.
	webhook(t, ts, provider2, "refund", "200", "49000.00",
		map[string]any{"refund_amount": "49000.00", "transaction_id": "txn-refund-2"})
	sub = subscription(t, ts, access)
	if sub["planId"] != "premium" {
		t.Fatalf("T1: refund perpanjangan mencabut periode pertama: %v", sub["planId"])
	}
	if diff := periodEnd(t, sub).Sub(firstEnd); diff > time.Minute || diff < -time.Minute {
		t.Fatalf("T1: periodEnd sesudah refund perpanjangan = %v, mau %v", periodEnd(t, sub), firstEnd)
	}
	// Refund order pertama: akses berbayar berakhir, trial yang
	// belum habis pulih (beli saat trial memperpanjang baris trial).
	webhook(t, ts, provider1, "refund", "200", "49000.00",
		map[string]any{"refund_amount": "49000.00", "transaction_id": "txn-refund-1"})
	if sub = subscription(t, ts, access); sub["planId"] != "premium" || sub["status"] != "trial" {
		t.Fatalf("refund order pertama tidak memulihkan trial: plan=%v status=%v", sub["planId"], sub["status"])
	}
	expireTrial(t, renewUserID)
	if sub = subscription(t, ts, access); sub["planId"] != "free" {
		t.Fatalf("sesudah trial pulih berakhir harus free-once: %v", sub["planId"])
	}

	// T1 grant manual: grant 10 hari, beli premium (perpanjangan),
	// refund -> grant manual utuh termasuk source-nya.
	access2, _, user2 := register(t, ts, "manual@lerivo.test")
	manualUntil := time.Now().UTC().AddDate(0, 0, 10).Truncate(time.Second)
	code, _, raw := do(t, ts, "POST", "/v1/admin/users/"+user2+"/grant-plan", admin,
		map[string]any{"planId": "premium", "until": manualUntil.Format(time.RFC3339),
			"reason": "kompensasi"}, nil)
	if code != 201 {
		t.Fatalf("grant manual = %d %s", code, raw)
	}
	sub = subscription(t, ts, access2)
	if availableSeconds(sub) != 18000 {
		t.Fatalf("grant manual avail=%v", availableSeconds(sub))
	}
	_, provider3 := buyAndSettle(t, ts, access2, "premium")
	sub = subscription(t, ts, access2)
	if availableSeconds(sub) != 18000 {
		t.Fatalf("T2 manual: kuota digandakan: %v", availableSeconds(sub))
	}
	if !periodEnd(t, sub).After(manualUntil.AddDate(0, 0, 20)) {
		t.Fatalf("pembelian tidak memperpanjang grant manual: %v", periodEnd(t, sub))
	}
	webhook(t, ts, provider3, "refund", "200", "49000.00",
		map[string]any{"refund_amount": "49000.00", "transaction_id": "txn-refund-3"})
	sub = subscription(t, ts, access2)
	if sub["planId"] != "premium" || sub["source"] != "manual_grant" {
		t.Fatalf("T1: grant manual ikut tercabut: plan=%v source=%v", sub["planId"], sub["source"])
	}
	if diff := periodEnd(t, sub).Sub(manualUntil); diff > time.Minute || diff < -time.Minute {
		t.Fatalf("T1: periodEnd grant manual = %v, mau %v", periodEnd(t, sub), manualUntil)
	}
}

func TestPaymentAuditCheckoutIdempotency(t *testing.T) {
	s, ts := reset(t)
	fake := &fakeGateway{}
	setupGateway(t, s, ts, fake.server(t).URL)
	access, _, _ := register(t, ts, "idem@lerivo.test")

	// S1: gateway gagal -> 502; retry key sama -> order yang sama 201.
	fake.set(true, false, false)
	code, _, raw := checkout(t, ts, access, "premium", "key-1")
	if code != 502 {
		t.Fatalf("checkout gateway gagal = %d %s, mau 502", code, raw)
	}
	fake.set(false, false, false)
	code, body, raw := checkout(t, ts, access, "premium", "key-1")
	if code != 201 || body["checkoutUrl"] == "" {
		t.Fatalf("S1: retry sesudah gateway gagal = %d %s, mau 201", code, raw)
	}
	orderID, providerOrderID := body["orderId"].(string), body["providerOrderId"].(string)
	var count int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM payment_orders WHERE idempotency_key='key-1'`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("S1: order untuk key-1 = %d err=%v, mau tepat 1", count, err)
	}
	// Replay plan sama -> order yang sama; plan berbeda -> 409.
	code, body, _ = checkout(t, ts, access, "premium", "key-1")
	if code != 200 || body["orderId"] != orderID || body["providerOrderId"] != providerOrderID {
		t.Fatalf("replay sama = %d %v", code, body)
	}
	code, _, raw = checkout(t, ts, access, "premium-annual", "key-1")
	if code != 409 {
		t.Fatalf("S1: replay plan berbeda = %d %s, mau 409", code, raw)
	}

	// Checkout URL host bukan Midtrans ditolak server; retry key sama
	// sesudah gateway benar berhasil.
	fake.set(false, true, false)
	code, _, raw = checkout(t, ts, access, "premium", "key-2")
	if code != 502 {
		t.Fatalf("checkout URL host asing = %d %s, mau 502", code, raw)
	}
	fake.set(false, false, false)
	code, body, raw = checkout(t, ts, access, "premium", "key-2")
	if code != 201 || !strings.Contains(body["checkoutUrl"].(string), "midtrans.com") {
		t.Fatalf("retry sesudah URL asing = %d %s", code, raw)
	}
}

func TestPaymentAuditWebhookStates(t *testing.T) {
	s, ts := reset(t)
	fake := &fakeGateway{}
	setupGateway(t, s, ts, fake.server(t).URL)

	// S2: settlement setelah expire tetap mengaktifkan (uang masuk).
	access, _, _ := register(t, ts, "late@lerivo.test")
	code, body, raw := checkout(t, ts, access, "premium", "")
	if code != 201 {
		t.Fatalf("checkout = %d %s", code, raw)
	}
	orderID, provider := body["orderId"].(string), body["providerOrderId"].(string)
	webhook(t, ts, provider, "expire", "407", "49000.00", nil)
	_, order, _ := do(t, ts, "GET", "/v1/me/subscription/orders/"+orderID, access, nil, nil)
	if order["status"] != "expired" {
		t.Fatalf("status sesudah expire = %v", order["status"])
	}
	webhook(t, ts, provider, "settlement", "200", "49000.00",
		map[string]any{"transaction_id": "txn-late"})
	if sub := subscription(t, ts, access); sub["planId"] != "premium" {
		t.Fatalf("S2: settlement setelah expire tidak mengaktifkan: %v", sub["planId"])
	}
	var detail []byte
	if err := testPool.QueryRow(context.Background(),
		`SELECT detail FROM audit_log WHERE action='payment.paid' AND target=$1`, orderID).
		Scan(&detail); err != nil {
		t.Fatal(err)
	}
	var auditDetail map[string]any
	_ = json.Unmarshal(detail, &auditDetail)
	if auditDetail["lateSettlement"] != true || auditDetail["previousStatus"] != "expired" {
		t.Fatalf("S2: audit lateSettlement tidak tercatat: %s", detail)
	}
	// Expire setelah paid tidak meregresi status.
	webhook(t, ts, provider, "expire", "407", "49000.00",
		map[string]any{"transaction_id": "txn-expire-late"})
	_, order, _ = do(t, ts, "GET", "/v1/me/subscription/orders/"+orderID, access, nil, nil)
	if order["status"] != "paid" {
		t.Fatalf("expire setelah paid meregresi: %v", order["status"])
	}

	// S3: partial_refund tanpa refund_amount tidak mencabut penuh;
	// akumulasi parsial; status tidak regresi.
	webhook(t, ts, provider, "partial_refund", "200", "49000.00",
		map[string]any{"transaction_id": "txn-pr-0"})
	_, order, _ = do(t, ts, "GET", "/v1/me/subscription/orders/"+orderID, access, nil, nil)
	if order["status"] != "partially_refunded" {
		t.Fatalf("S3: partial tanpa nominal status=%v", order["status"])
	}
	if sub := subscription(t, ts, access); sub["planId"] != "premium" {
		t.Fatalf("S3: partial tanpa nominal mencabut akses: %v", sub["planId"])
	}
	webhook(t, ts, provider, "partial_refund", "200", "49000.00",
		map[string]any{"refund_amount": "10000.00", "transaction_id": "txn-pr-1"})
	webhook(t, ts, provider, "partial_refund", "200", "49000.00",
		map[string]any{"refund_amount": "10000.00", "transaction_id": "txn-pr-2"})
	var refunded int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT refund_amount_minor FROM payment_orders WHERE id=$1`, orderID).Scan(&refunded); err != nil {
		t.Fatal(err)
	}
	if refunded != 20000 {
		t.Fatalf("S3: akumulasi refund parsial = %d, mau 20000", refunded)
	}
	if sub := subscription(t, ts, access); sub["planId"] != "premium" {
		t.Fatalf("S3: refund parsial 20000/49000 mencabut akses")
	}
	// Sisa 29000 -> penuh -> refunded + akses berakhir.
	webhook(t, ts, provider, "partial_refund", "200", "49000.00",
		map[string]any{"refund_amount": "29000.00", "transaction_id": "txn-pr-3"})
	_, order, _ = do(t, ts, "GET", "/v1/me/subscription/orders/"+orderID, access, nil, nil)
	if order["status"] != "refunded" {
		t.Fatalf("S3: akumulasi penuh status=%v", order["status"])
	}
	if sub := subscription(t, ts, access); sub["planId"] != "premium" || sub["status"] != "trial" {
		t.Fatalf("S3: refund penuh tidak memulihkan trial: plan=%v status=%v", sub["planId"], sub["status"])
	}
	// Partial sesudah refunded tidak regresi; settlement sesudah
	// refunded tidak menghidupkan lagi.
	webhook(t, ts, provider, "partial_refund", "200", "49000.00",
		map[string]any{"refund_amount": "1000.00", "transaction_id": "txn-pr-4"})
	webhook(t, ts, provider, "settlement", "200", "49000.00",
		map[string]any{"transaction_id": "txn-settle-again"})
	_, order, _ = do(t, ts, "GET", "/v1/me/subscription/orders/"+orderID, access, nil, nil)
	if order["status"] != "refunded" {
		t.Fatalf("status regresi dari refunded: %v", order["status"])
	}
	if sub := subscription(t, ts, access); sub["status"] != "trial" || sub["source"] != "trial" {
		t.Fatalf("settlement setelah refund menghidupkan akses berbayar: status=%v source=%v", sub["status"], sub["source"])
	}

	// Nominal eksak tanpa rounding: 48999.99 dan 49000.50 ditolak.
	access2, _, _ := register(t, ts, "exact@lerivo.test")
	code, body, _ = checkout(t, ts, access2, "premium", "")
	if code != 201 {
		t.Fatalf("checkout exact = %d", code)
	}
	provider2 := body["providerOrderId"].(string)
	for _, gross := range []string{"48999.99", "49000.50", "49001.00"} {
		bad := webhookBody(provider2, "settlement", "200", gross, paySigSecret)
		code, _, raw := do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "", bad, nil)
		if code != 400 {
			t.Fatalf("gross %s = %d %s, mau 400", gross, code, raw)
		}
	}
	if sub := subscription(t, ts, access2); sub["status"] != "trial" || sub["source"] != "trial" {
		t.Fatalf("nominal tidak eksak mengaktifkan berbayar: status=%v source=%v", sub["status"], sub["source"])
	}
}

func TestPaymentAuditAdminRefundListRevenue(t *testing.T) {
	s, ts := reset(t)
	fake := &fakeGateway{}
	admin := setupGateway(t, s, ts, fake.server(t).URL)

	access, _, _ := register(t, ts, "rev@lerivo.test")
	orderID, provider := buyAndSettle(t, ts, access, "premium")

	// S6 overview: pendapatan nyata dari payment_orders.
	_, overview, raw := do(t, ts, "GET", "/v1/admin/overview", admin, nil, nil)
	totals := overview["totals"].(map[string]any)
	if totals["revenueTodayMinor"].(float64) != 49000 ||
		totals["revenue7dMinor"].(float64) != 49000 ||
		totals["revenueTotalMinor"].(float64) != 49000 {
		t.Fatalf("S6: revenue overview salah: %s", raw)
	}
	daily := overview["daily"].([]any)
	if daily[len(daily)-1].(map[string]any)["revenueMinor"].(float64) != 49000 {
		t.Fatalf("S6: revenue harian hari ini salah: %v", daily[len(daily)-1])
	}

	// S4: refund admin teraudit + tidak dobel.
	code, body, raw := do(t, ts, "POST", "/v1/admin/payments/"+orderID+"/refund", admin,
		map[string]any{"reason": "permintaan pengguna"}, nil)
	if code != 202 || body["status"] != "refund_requested" {
		t.Fatalf("S4: refund admin = %d %s", code, raw)
	}
	code, _, raw = do(t, ts, "POST", "/v1/admin/payments/"+orderID+"/refund", admin,
		map[string]any{"reason": "klik dobel"}, nil)
	if code != 409 {
		t.Fatalf("S4: refund dobel = %d %s, mau 409", code, raw)
	}
	var auditCount int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM audit_log WHERE action='payment.refund_requested'
		 AND target=$1 AND actor_id IS NOT NULL`, orderID).Scan(&auditCount); err != nil || auditCount != 1 {
		t.Fatalf("S4: audit refund_requested = %d err=%v, mau 1", auditCount, err)
	}
	// Terlihat admin lewat filter status.
	code, list, raw := do(t, ts, "GET", "/v1/admin/payments?status=refund_requested", admin, nil, nil)
	if code != 200 || list["total"].(float64) != 1 {
		t.Fatalf("filter refund_requested = %d %s", code, raw)
	}
	webhook(t, ts, provider, "refund", "200", "49000.00",
		map[string]any{"refund_amount": "49000.00", "transaction_id": "txn-admin-refund"})
	_, overview, _ = do(t, ts, "GET", "/v1/admin/overview", admin, nil, nil)
	if overview["totals"].(map[string]any)["revenueTotalMinor"].(float64) != 0 {
		t.Fatalf("S6: revenue sesudah refund penuh harus net 0: %v", overview["totals"])
	}

	// S4 gateway gagal: state kembali paid + audit kegagalan, retry bisa.
	access2, _, _ := register(t, ts, "rev2@lerivo.test")
	order2, _ := buyAndSettle(t, ts, access2, "premium")
	fake.set(false, false, true)
	code, _, raw = do(t, ts, "POST", "/v1/admin/payments/"+order2+"/refund", admin,
		map[string]any{"reason": "tes gagal"}, nil)
	if code != 502 {
		t.Fatalf("refund gateway gagal = %d %s, mau 502", code, raw)
	}
	_, order, _ := do(t, ts, "GET", "/v1/me/subscription/orders/"+order2, access2, nil, nil)
	if order["status"] != "paid" {
		t.Fatalf("S4: state sesudah gateway gagal = %v, mau paid", order["status"])
	}
	fake.set(false, false, false)
	code, _, raw = do(t, ts, "POST", "/v1/admin/payments/"+order2+"/refund", admin,
		map[string]any{"reason": "coba lagi"}, nil)
	if code != 202 {
		t.Fatalf("S4: retry refund = %d %s, mau 202", code, raw)
	}

	// S6 list: pagination, search, filter invalid 422.
	for i := 0; i < 3; i++ {
		a, _, _ := register(t, ts, fmt.Sprintf("list%d@lerivo.test", i))
		if code, _, raw := checkout(t, ts, a, "premium", ""); code != 201 {
			t.Fatalf("checkout list %d = %d %s", i, code, raw)
		}
	}
	code, list, raw = do(t, ts, "GET", "/v1/admin/payments?limit=2&offset=0", admin, nil, nil)
	if code != 200 || list["total"].(float64) != 5 || len(list["items"].([]any)) != 2 {
		t.Fatalf("S6: pagination halaman 1 = %d %s", code, raw)
	}
	code, list, raw = do(t, ts, "GET", "/v1/admin/payments?limit=2&offset=4", admin, nil, nil)
	if code != 200 || len(list["items"].([]any)) != 1 {
		t.Fatalf("S6: pagination halaman akhir = %d %s", code, raw)
	}
	code, list, raw = do(t, ts, "GET", "/v1/admin/payments?q=rev2@lerivo.test", admin, nil, nil)
	if code != 200 || list["total"].(float64) != 1 {
		t.Fatalf("S6: search email = %d %s", code, raw)
	}
	code, list, raw = do(t, ts, "GET", "/v1/admin/payments?q="+provider, admin, nil, nil)
	if code != 200 || list["total"].(float64) != 1 {
		t.Fatalf("S6: search provider order = %d %s", code, raw)
	}
	for _, bad := range []string{
		"/v1/admin/payments?status=ngawur", "/v1/admin/payments?limit=0",
		"/v1/admin/payments?limit=101", "/v1/admin/payments?limit=abc",
		"/v1/admin/payments?offset=-1", "/v1/admin/payments?offset=abc",
	} {
		if code, _, raw := do(t, ts, "GET", bad, admin, nil, nil); code != 422 {
			t.Errorf("S6: GET %s = %d, mau 422: %s", bad, code, raw)
		}
	}

	// Copy plan A1–C1, bukan Starter A1.
	code, plans, raw := do(t, ts, "GET", "/v1/plans", "", nil, nil)
	if code != 200 || strings.Contains(raw, "Starter A1") || !strings.Contains(raw, "A1–C1") {
		t.Fatalf("copy plan A1-C1 salah: %d %s", code, raw)
	}
	_ = plans
}

func TestParseMinorExact(t *testing.T) {
	for input, want := range map[string]int64{
		"49000.00": 49000, "49000": 49000, "49000.0": 49000, "0.00": 0,
	} {
		if got, ok := parseMinorExact(input); !ok || got != want {
			t.Errorf("parseMinorExact(%q) = %d,%v mau %d,true", input, got, ok, want)
		}
	}
	for _, input := range []string{
		"48999.99", "49000.50", "49000.001", "-49000.00", "+49000",
		"49.000.00", "4.9e4", "", "abc", ".00", "49000.",
	} {
		if got, ok := parseMinorExact(input); ok {
			t.Errorf("parseMinorExact(%q) = %d,true mau ditolak", input, got)
		}
	}
}
