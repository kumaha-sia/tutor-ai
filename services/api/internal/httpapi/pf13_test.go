package httpapi

// PF13 Subscription regression:
// S1 annual plan: resetDate was the entitlement end (a year away)
// while grants top up monthly, unused seconds accumulated past the
// advertised 300/month, and voiceMinutesUsed was cumulative against
// the monthly limit. Now unused expires at rollover, reset is the
// 1st of next month, used counts this month only.
// Plus: agreed prices, human grant notification, Pro gating.

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestPF13AnnualQuotaWindowAndPrices(t *testing.T) {
	_, ts := reset(t)
	access, _, userID := register(t, ts, "pf13@example.com")
	admin := makeAdmin(t, ts)

	// Agreed prices + no duplicated "Best value" tagline.
	_, plans, raw := do(t, ts, "GET", "/v1/plans", "", nil, nil)
	prices := map[string]float64{}
	for _, item := range plans["items"].([]any) {
		p := item.(map[string]any)
		prices[p["id"].(string)] = p["amountMinor"].(float64)
		if strings.Contains(p["tagline"].(string), "Best value") {
			t.Fatalf("tagline duplicates Best value badge: %s", raw)
		}
		for _, b := range p["benefits"].([]any) {
			if strings.Contains(b.(string), "Pro tutor modes") {
				t.Fatalf("benefit still says Pro, plan is Premium: %s", raw)
			}
		}
	}
	if prices["premium"] != 49000 || prices["premium-annual"] != 399000 || prices["free"] != 0 {
		t.Fatalf("prices drifted from agreed Rp49.000/Rp399.000: %v", prices)
	}

	expireTrial(t, userID) // free sesudah trial
	// Free user is gated out of Premium modes server-side.
	code, body, _ := do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"modeId": "interview", "scenarioId": "s-interview-1"}}, nil)
	if code != 403 || body["error"].(map[string]any)["code"] != "PRO_REQUIRED" {
		t.Fatalf("free pro-mode = %d %v, want 403 PRO_REQUIRED", code, body)
	}

	grantPlan(t, ts, admin, userID, "premium-annual")
	_, sub, _ := do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	usage := sub["usage"].(map[string]any)
	nextMonth := time.Date(time.Now().UTC().Year(), time.Now().UTC().Month(), 1, 0, 0, 0, 0, time.UTC).
		AddDate(0, 1, 0).Format("2006-01-02")
	if usage["resetDate"] != nextMonth {
		t.Fatalf("annual resetDate = %v, want %s (monthly refill)", usage["resetDate"], nextMonth)
	}

	// Grant notification names the plan, not the slug/RFC3339.
	_, notifs, _ := do(t, ts, "GET", "/v1/me/notifications", access, nil, nil)
	found := false
	for _, n := range notifs["items"].([]any) {
		m := n.(map[string]any)
		if m["title"] == "Premium aktif" {
			found = true
			if !strings.Contains(m["body"].(string), "Premium Annual") ||
				strings.Contains(m["body"].(string), "premium-annual") ||
				strings.Contains(m["body"].(string), "T00:00") {
				t.Fatalf("grant notification raw: %v", m["body"])
			}
		}
	}
	if !found {
		t.Fatalf("grant notification missing: %v", notifs)
	}

	// Simulate last month: backdate the grant, settle 60 minutes then.
	// Tanggal 15 dipakai supaya AddDate tidak menormalisasi akhir
	// bulan ke bulan yang sama (31 Des - 1 bulan = 1 Des di Go).
	ctx := context.Background()
	nowUTC := time.Now().UTC()
	lastMonth := time.Date(nowUTC.Year(), nowUTC.Month(), 15, 0, 0, 0, 0, time.UTC).
		AddDate(0, -1, 0)
	var entID string
	if err := testPool.QueryRow(ctx, `SELECT id FROM entitlements
		WHERE user_id=$1 AND plan_slug='premium-annual'`, userID).Scan(&entID); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `UPDATE quota_ledger
		SET created_at=$2, idempotency_key='grant:'||$1||':'||$3
		WHERE entitlement_id=$1 AND kind='grant'`,
		entID, lastMonth, lastMonth.Format("2006-01")); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, `INSERT INTO quota_ledger
		(id,user_id,entitlement_id,kind,seconds,reason,created_at)
		VALUES(gen_random_uuid(),$1,$2,'settle',3600,'pf13 last month',$3)`,
		userID, entID, lastMonth); err != nil {
		t.Fatal(err)
	}

	_, sub, _ = do(t, ts, "GET", "/v1/me/subscription", access, nil, nil)
	usage = sub["usage"].(map[string]any)
	quota := sub["quota"].(map[string]any)
	if usage["voiceMinutesUsed"].(float64) != 0 {
		t.Fatalf("annual used must be this month only, got %v", usage["voiceMinutesUsed"])
	}
	if quota["availableSeconds"].(float64) != 18000 {
		t.Fatalf("unused last-month seconds must expire, available=%v want 18000",
			quota["availableSeconds"])
	}
}
