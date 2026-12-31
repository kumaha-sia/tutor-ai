package httpapi

// Regression tests perbaikan audit agency_agents (docs/bmad/83):
// refund_key deterministik persisten per pengajuan (retry sesudah
// gateway gagal/timeout tidak jadi refund kedua), dedupe webhook
// kanonis (replay urutan field beda tidak mengakumulasi refund
// parsial dobel), amount-mismatch tercatat + alert (bukan rollback
// tanpa jejak), dan konkurensi webhook settlement/refund paralel
// tepat satu aktivasi/akumulasi.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// postRawWebhook mengirim body JSON mentah apa adanya (urutan field
// dikendalikan test) dan aman dipanggil dari goroutine paralel.
func postRawWebhook(ts *httptest.Server, raw string) (int, map[string]any, error) {
	resp, err := http.Post(ts.URL+"/v1/webhooks/payments/midtrans",
		"application/json", bytes.NewReader([]byte(raw)))
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return resp.StatusCode, nil, err
	}
	out := map[string]any{}
	_ = json.Unmarshal(body, &out)
	return resp.StatusCode, out, nil
}

// parallelWebhook menembak body yang sama n kali bersamaan dan
// mengembalikan semua respons; tepat satu boleh bukan duplicate.
func parallelWebhook(t *testing.T, ts *httptest.Server, raw string, n int) []map[string]any {
	t.Helper()
	start := make(chan struct{})
	results := make(chan map[string]any, n)
	errs := make(chan error, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			code, body, err := postRawWebhook(ts, raw)
			if err != nil {
				errs <- err
				return
			}
			if code != 200 {
				errs <- fmt.Errorf("webhook paralel = %d %v", code, body)
				return
			}
			results <- body
		}()
	}
	close(start)
	wg.Wait()
	close(results)
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
	out := []map[string]any{}
	for body := range results {
		out = append(out, body)
	}
	if len(out) != n {
		t.Fatalf("respons webhook paralel = %d, mau %d", len(out), n)
	}
	return out
}

func countDuplicates(bodies []map[string]any) int {
	dup := 0
	for _, b := range bodies {
		if b["duplicate"] == true {
			dup++
		}
	}
	return dup
}

func dbCount(t *testing.T, query string, args ...any) int {
	t.Helper()
	var n int
	if err := testPool.QueryRow(context.Background(), query, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestPaymentWebhookConcurrencySettlementRefund(t *testing.T) {
	s, ts := reset(t)
	fake := &fakeGateway{}
	setupGateway(t, s, ts, fake.server(t).URL)
	access, _, userID := register(t, ts, "conc@lerivo.test")
	code, body, raw := checkout(t, ts, access, "premium", "")
	if code != 201 {
		t.Fatalf("checkout = %d %s", code, raw)
	}
	orderID, provider := body["orderId"].(string), body["providerOrderId"].(string)

	// 8 settlement identik paralel: tepat satu memproses, sisanya
	// duplicate; tepat satu audit payment.paid, satu event, satu
	// entitlement, kuota tidak digandakan.
	settle := fmt.Sprintf(`{"order_id":%q,"status_code":"200","gross_amount":"49000.00",`+
		`"transaction_status":"settlement","fraud_status":"accept","payment_type":"qris",`+
		`"transaction_id":"txn-conc-settle","signature_key":%q}`,
		provider, midtransSignature(provider, "200", "49000.00", paySigSecret))
	bodies := parallelWebhook(t, ts, settle, 8)
	if dup := countDuplicates(bodies); dup != 7 {
		t.Fatalf("settlement paralel: duplicate=%d, mau 7 dari 8", dup)
	}
	if n := dbCount(t, `SELECT COUNT(*) FROM audit_log
		WHERE action='payment.paid' AND target=$1`, orderID); n != 1 {
		t.Fatalf("audit payment.paid = %d, mau tepat 1", n)
	}
	if n := dbCount(t, `SELECT COUNT(*) FROM payment_webhook_events
		WHERE provider_order_id=$1 AND transaction_status='settlement'`, provider); n != 1 {
		t.Fatalf("event settlement = %d, mau tepat 1", n)
	}
	if n := dbCount(t, `SELECT COUNT(*) FROM entitlements WHERE user_id=$1`, userID); n != 1 {
		t.Fatalf("entitlement user = %d, mau tepat 1", n)
	}
	sub := subscription(t, ts, access)
	if sub["planId"] != "premium" || availableSeconds(sub) != 18000 {
		t.Fatalf("sesudah settlement paralel: plan=%v avail=%v", sub["planId"], availableSeconds(sub))
	}

	// 8 partial_refund identik paralel: akumulasi tepat sekali.
	partial := fmt.Sprintf(`{"order_id":%q,"status_code":"200","gross_amount":"49000.00",`+
		`"transaction_status":"partial_refund","fraud_status":"accept","payment_type":"qris",`+
		`"transaction_id":"txn-conc-pr","refund_amount":"10000.00","signature_key":%q}`,
		provider, midtransSignature(provider, "200", "49000.00", paySigSecret))
	bodies = parallelWebhook(t, ts, partial, 8)
	if dup := countDuplicates(bodies); dup != 7 {
		t.Fatalf("partial_refund paralel: duplicate=%d, mau 7 dari 8", dup)
	}
	var refunded int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT refund_amount_minor FROM payment_orders WHERE id=$1`, orderID).Scan(&refunded); err != nil {
		t.Fatal(err)
	}
	if refunded != 10000 {
		t.Fatalf("akumulasi refund parsial paralel = %d, mau tepat 10000", refunded)
	}
	if n := dbCount(t, `SELECT COUNT(*) FROM audit_log
		WHERE action='payment.refund' AND target=$1`, orderID); n != 1 {
		t.Fatalf("audit payment.refund = %d, mau tepat 1", n)
	}

	// Replay kanonis: urutan field terbalik, whitespace, format
	// nominal "49000"/"10000" (signature sah untuk gross itu), dan
	// field ekstra — tetap notifikasi yang sama, tidak terakumulasi.
	replay := fmt.Sprintf(`{ "signature_key" : %q, "refund_amount" : "10000", `+
		`"transaction_id" : "txn-conc-pr", "currency" : "IDR", "payment_type" : "qris", `+
		`"fraud_status" : "accept", "transaction_status" : "partial_refund", `+
		`"gross_amount" : "49000", "status_code" : "200", "order_id" : %q }`,
		midtransSignature(provider, "200", "49000", paySigSecret), provider)
	code, resp, err := postRawWebhook(ts, replay)
	if err != nil || code != 200 || resp["duplicate"] != true {
		t.Fatalf("replay urutan field beda = %d %v err=%v, mau 200 duplicate", code, resp, err)
	}
	if err := testPool.QueryRow(context.Background(),
		`SELECT refund_amount_minor FROM payment_orders WHERE id=$1`, orderID).Scan(&refunded); err != nil {
		t.Fatal(err)
	}
	if refunded != 10000 {
		t.Fatalf("replay kanonis mengakumulasi dobel: refunded=%d, mau 10000", refunded)
	}

	// Capture challenge -> accept bukan duplikat (fraud_status beda):
	// aktivasi tidak boleh hilang karena dedupe.
	access2, _, _ := register(t, ts, "capture@lerivo.test")
	code, body, raw = checkout(t, ts, access2, "premium", "")
	if code != 201 {
		t.Fatalf("checkout capture = %d %s", code, raw)
	}
	provider2 := body["providerOrderId"].(string)
	webhook(t, ts, provider2, "capture", "200", "49000.00",
		map[string]any{"fraud_status": "challenge", "transaction_id": "txn-capture"})
	if sub := subscription(t, ts, access2); sub["source"] != "trial" {
		t.Fatalf("capture challenge mengaktifkan berbayar: source=%v", sub["source"])
	}
	webhook(t, ts, provider2, "capture", "200", "49000.00",
		map[string]any{"fraud_status": "accept", "transaction_id": "txn-capture"})
	if sub := subscription(t, ts, access2); sub["planId"] != "premium" || sub["source"] != "midtrans" {
		t.Fatalf("capture accept sesudah challenge tidak mengaktifkan: plan=%v source=%v",
			sub["planId"], sub["source"])
	}
}

func TestPaymentRefundRetrySameKey(t *testing.T) {
	s, ts := reset(t)
	fake := &fakeGateway{}
	admin := setupGateway(t, s, ts, fake.server(t).URL)
	access, _, _ := register(t, ts, "retry@lerivo.test")
	orderID, provider := buyAndSettle(t, ts, access, "premium")

	// Gateway gagal (jalur error yang sama dengan timeout): state
	// kembali paid, refund_key persisten tersimpan.
	fake.set(false, false, true)
	code, _, raw := do(t, ts, "POST", "/v1/admin/payments/"+orderID+"/refund", admin,
		map[string]any{"reason": "timeout simulasi"}, nil)
	if code != 502 {
		t.Fatalf("refund gateway gagal = %d %s, mau 502", code, raw)
	}
	keys := fake.keys()
	if len(keys) != 1 || keys[0] == "" {
		t.Fatalf("refund_key panggilan pertama = %v", keys)
	}
	var storedKey, status string
	var storedAmount int64
	if err := testPool.QueryRow(context.Background(),
		`SELECT refund_key,refund_key_amount_minor,status FROM payment_orders WHERE id=$1`,
		orderID).Scan(&storedKey, &storedAmount, &status); err != nil {
		t.Fatal(err)
	}
	if status != "paid" || storedKey != keys[0] || storedAmount != 49000 {
		t.Fatalf("sesudah gagal: status=%s key=%q amount=%d, mau paid/%q/49000",
			status, storedKey, storedAmount, keys[0])
	}
	wantKey := fmt.Sprintf("refund-%s-0-49000", provider)
	if keys[0] != wantKey {
		t.Fatalf("refund_key = %q, mau deterministik %q", keys[0], wantKey)
	}

	// Retry admin: key yang sama persis ke gateway, bukan refund kedua.
	fake.set(false, false, false)
	code, _, raw = do(t, ts, "POST", "/v1/admin/payments/"+orderID+"/refund", admin,
		map[string]any{"reason": "coba lagi"}, nil)
	if code != 202 {
		t.Fatalf("retry refund = %d %s, mau 202", code, raw)
	}
	keys = fake.keys()
	if len(keys) != 2 || keys[1] != keys[0] {
		t.Fatalf("retry memakai refund_key berbeda: %v", keys)
	}

	// Webhook refund mengonsumsi key; order refunded.
	webhook(t, ts, provider, "refund", "200", "49000.00",
		map[string]any{"refund_amount": "49000.00", "transaction_id": "txn-retry-refund"})
	if err := testPool.QueryRow(context.Background(),
		`SELECT refund_key,status FROM payment_orders WHERE id=$1`,
		orderID).Scan(&storedKey, &status); err != nil {
		t.Fatal(err)
	}
	if status != "refunded" || storedKey != "" {
		t.Fatalf("sesudah webhook refund: status=%s key=%q, mau refunded/kosong", status, storedKey)
	}

	// Pengajuan berbeda (sisa sesudah refund parsial terkonfirmasi)
	// mendapat key berbeda yang mencerminkan refundedSoFar baru,
	// dan retry-nya tetap key yang sama.
	access2, _, _ := register(t, ts, "retry2@lerivo.test")
	order2, provider2 := buyAndSettle(t, ts, access2, "premium")
	webhook(t, ts, provider2, "partial_refund", "200", "49000.00",
		map[string]any{"refund_amount": "10000.00", "transaction_id": "txn-retry2-pr"})
	fake.set(false, false, true)
	code, _, raw = do(t, ts, "POST", "/v1/admin/payments/"+order2+"/refund", admin,
		map[string]any{"reason": "sisa"}, nil)
	if code != 502 {
		t.Fatalf("refund sisa gateway gagal = %d %s, mau 502", code, raw)
	}
	fake.set(false, false, false)
	code, _, raw = do(t, ts, "POST", "/v1/admin/payments/"+order2+"/refund", admin,
		map[string]any{"reason": "sisa lagi"}, nil)
	if code != 202 {
		t.Fatalf("retry refund sisa = %d %s, mau 202", code, raw)
	}
	keys = fake.keys()
	wantKey2 := fmt.Sprintf("refund-%s-10000-39000", provider2)
	if len(keys) != 4 || keys[2] != wantKey2 || keys[3] != wantKey2 {
		t.Fatalf("refund_key pengajuan sisa = %v, mau dua kali %q", keys, wantKey2)
	}
	if !strings.HasPrefix(keys[2], "refund-") || keys[2] == keys[0] {
		t.Fatalf("key pengajuan berbeda harus berbeda: %v", keys)
	}
}

func TestPaymentWebhookAmountMismatchRecorded(t *testing.T) {
	s, ts := reset(t)
	fake := &fakeGateway{}
	admin := setupGateway(t, s, ts, fake.server(t).URL)
	access, _, _ := register(t, ts, "mismatch@lerivo.test")
	code, body, raw := checkout(t, ts, access, "premium", "")
	if code != 201 {
		t.Fatalf("checkout = %d %s", code, raw)
	}
	orderID, provider := body["orderId"].(string), body["providerOrderId"].(string)

	// Signature sah, nominal beda: 400, TAPI event + audit tercatat
	// (tidak rollback), order tetap pending, tidak ada aktivasi.
	bad := webhookBody(provider, "settlement", "200", "48000.00", paySigSecret)
	bad["transaction_id"] = "txn-mismatch"
	code, _, raw = do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "", bad, nil)
	if code != 400 {
		t.Fatalf("amount mismatch = %d %s, mau 400", code, raw)
	}
	if n := dbCount(t, `SELECT COUNT(*) FROM payment_webhook_events
		WHERE provider_order_id=$1`, provider); n != 1 {
		t.Fatalf("event mismatch tercatat = %d, mau 1 (bukan rollback)", n)
	}
	if n := dbCount(t, `SELECT COUNT(*) FROM audit_log
		WHERE action='payment.webhook_amount_mismatch' AND target=$1`, orderID); n != 1 {
		t.Fatalf("audit amount_mismatch = %d, mau 1", n)
	}
	_, order, _ := do(t, ts, "GET", "/v1/me/subscription/orders/"+orderID, access, nil, nil)
	if order["status"] != "pending" {
		t.Fatalf("order sesudah mismatch = %v, mau pending", order["status"])
	}
	if sub := subscription(t, ts, access); sub["source"] != "trial" {
		t.Fatalf("mismatch mengaktifkan berbayar: source=%v", sub["source"])
	}

	// Alert admin overview memuat sinyalnya.
	_, overview, raw := do(t, ts, "GET", "/v1/admin/overview", admin, nil, nil)
	found := false
	for _, a := range overview["alerts"].([]any) {
		if a.(map[string]any)["code"] == "payment_webhook_amount_mismatch" {
			found = true
		}
	}
	if !found {
		t.Fatalf("alert amount_mismatch tidak ada di overview: %s", raw)
	}

	// Replay mismatch yang sama: duplicate, audit tidak berlipat.
	code, resp, raw := do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "", bad, nil)
	if code != 200 || resp["duplicate"] != true {
		t.Fatalf("replay mismatch = %d %s, mau 200 duplicate", code, raw)
	}
	if n := dbCount(t, `SELECT COUNT(*) FROM audit_log
		WHERE action='payment.webhook_amount_mismatch' AND target=$1`, orderID); n != 1 {
		t.Fatalf("audit amount_mismatch sesudah replay = %d, mau tetap 1", n)
	}

	// Settlement nominal benar sesudahnya tetap mengaktifkan.
	webhook(t, ts, provider, "settlement", "200", "49000.00",
		map[string]any{"transaction_id": "txn-mismatch-fixed"})
	if sub := subscription(t, ts, access); sub["planId"] != "premium" || sub["source"] != "midtrans" {
		t.Fatalf("settlement benar sesudah mismatch tidak mengaktifkan: plan=%v source=%v",
			sub["planId"], sub["source"])
	}
}
