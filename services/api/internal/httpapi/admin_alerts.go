package httpapi

import (
	"context"
	"fmt"
	"sort"
	"time"
)

// Alert minimal tanpa layanan luar (SECURITY_GATE item 21,
// docs/bmad/78): sinyal dihitung server-side dari tabel nyata saat
// admin membuka overview. Ini alert pasif — terlihat saat dashboard
// dibuka, bukan paging; kanal keluar (email/Telegram) menunggu
// pilihan Juragan. Setiap alert membawa count + jendela supaya
// admin bisa menilai, bukan sekadar lampu merah.

type adminAlert struct {
	Code       string `json:"code"`
	Severity   string `json:"severity"` // critical | warning
	Message    string `json:"message"`
	Count      int64  `json:"count"`
	Window     string `json:"window"`
	TargetPage string `json:"targetPage"` // providers|payments|audit|overview
}

func (s *Server) computeAlerts(ctx context.Context, now time.Time) ([]adminAlert, error) {
	alerts := []adminAlert{}
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	dayAgo := now.Add(-24 * time.Hour)
	hourAgo := now.Add(-time.Hour)

	// 1) Budget provider hari ini: >=80% warning, >=100% critical.
	//    Lonjakan biaya: hari ini >2x rata-rata 7 hari sebelumnya
	//    dan >=50% budget (hindari noise angka kecil).
	rows, err := s.pool.Query(ctx, `
		SELECT pc.capability, pc.provider_key, pc.daily_budget_micro_usd,
		       COALESCE(sp.spent_micro_usd,0),
		       COALESCE((SELECT AVG(spent_micro_usd) FROM provider_daily_spend p
		                 WHERE p.capability=pc.capability
		                   AND p.provider_key=pc.provider_key
		                   AND p.spend_date BETWEEN $1::date-7 AND $1::date-1),0)
		FROM provider_configs pc
		LEFT JOIN provider_daily_spend sp
		  ON sp.capability=pc.capability AND sp.provider_key=pc.provider_key
		 AND sp.spend_date=$1
		WHERE pc.daily_budget_micro_usd > 0`, today)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var capability, key string
		var budget, spent int64
		var avgPrev float64
		if err := rows.Scan(&capability, &key, &budget, &spent, &avgPrev); err != nil {
			rows.Close()
			return nil, err
		}
		pct := float64(spent) * 100 / float64(budget)
		switch {
		case pct >= 100:
			alerts = append(alerts, adminAlert{
				Code: "provider_budget_exhausted", Severity: "critical",
				Message: fmt.Sprintf("Budget harian %s (%s) habis: %.0f%% terpakai", key, capability, pct),
				Count:   spent, Window: "hari ini", TargetPage: "providers"})
		case pct >= 80:
			alerts = append(alerts, adminAlert{
				Code: "provider_budget_warning", Severity: "warning",
				Message: fmt.Sprintf("Budget harian %s (%s) %.0f%% terpakai", key, capability, pct),
				Count:   spent, Window: "hari ini", TargetPage: "providers"})
		}
		if avgPrev > 0 && float64(spent) > 2*avgPrev && pct >= 50 {
			alerts = append(alerts, adminAlert{
				Code: "provider_cost_spike", Severity: "warning",
				Message: fmt.Sprintf("Biaya %s (%s) hari ini >2x rata-rata 7 hari sebelumnya", key, capability),
				Count:   spent, Window: "hari ini vs 7 hari", TargetPage: "providers"})
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 2) Sinyal pembayaran & keamanan dari tabel yang ada.
	var unknownWebhook, pendingStale, refundStuck, invalidSig int64
	var amountMismatch, tokenReuse, mfaFailed int64
	err = s.pool.QueryRow(ctx, `
		SELECT
		  (SELECT COUNT(*) FROM payment_webhook_events e
		     LEFT JOIN payment_orders o ON o.provider_order_id=e.provider_order_id
		     WHERE o.id IS NULL AND e.created_at>=$1),
		  (SELECT COUNT(*) FROM payment_orders
		     WHERE status='pending' AND expires_at IS NOT NULL AND expires_at<$2),
		  (SELECT COUNT(*) FROM payment_orders
		     WHERE status='refund_requested' AND refund_requested_at<$2-interval '3 days'),
		  (SELECT COUNT(*) FROM audit_log
		     WHERE action='payment.webhook_invalid_signature' AND created_at>=$1),
		  (SELECT COUNT(*) FROM audit_log
		     WHERE action='payment.webhook_amount_mismatch' AND created_at>=$1),
		  (SELECT COUNT(*) FROM audit_log
		     WHERE action='auth.token_reuse_detected' AND created_at>=$1),
		  (SELECT COUNT(*) FROM audit_log
		     WHERE action='admin_mfa.verify_failed' AND created_at>=$3)`,
		dayAgo, now, hourAgo).Scan(
		&unknownWebhook, &pendingStale, &refundStuck, &invalidSig, &amountMismatch, &tokenReuse, &mfaFailed)
	if err != nil {
		return nil, err
	}
	if unknownWebhook >= 1 {
		sev := "warning"
		if unknownWebhook >= 3 {
			sev = "critical"
		}
		alerts = append(alerts, adminAlert{
			Code: "payment_webhook_unknown_order", Severity: sev,
			Message: fmt.Sprintf("%d webhook pembayaran untuk order tak dikenal", unknownWebhook),
			Count:   unknownWebhook, Window: "24 jam", TargetPage: "payments"})
	}
	if pendingStale >= 1 {
		sev := "warning"
		if pendingStale >= 5 {
			sev = "critical"
		}
		alerts = append(alerts, adminAlert{
			Code: "payment_pending_stale", Severity: sev,
			Message: fmt.Sprintf("%d order pending melewati kedaluwarsa (webhook mungkin tidak sampai)", pendingStale),
			Count:   pendingStale, Window: "saat ini", TargetPage: "payments"})
	}
	if refundStuck >= 1 {
		alerts = append(alerts, adminAlert{
			Code: "payment_refund_stuck", Severity: "warning",
			Message: fmt.Sprintf("%d refund menggantung >3 hari tanpa konfirmasi webhook", refundStuck),
			Count:   refundStuck, Window: ">3 hari", TargetPage: "payments"})
	}
	if invalidSig >= 3 {
		sev := "warning"
		if invalidSig >= 10 {
			sev = "critical"
		}
		alerts = append(alerts, adminAlert{
			Code: "payment_webhook_invalid_signature", Severity: sev,
			Message: fmt.Sprintf("%d webhook pembayaran gagal verifikasi signature", invalidSig),
			Count:   invalidSig, Window: "24 jam", TargetPage: "audit"})
	}
	if amountMismatch >= 1 {
		sev := "warning"
		if amountMismatch >= 3 {
			sev = "critical"
		}
		alerts = append(alerts, adminAlert{
			Code: "payment_webhook_amount_mismatch", Severity: sev,
			Message: fmt.Sprintf("%d webhook pembayaran sah tapi nominalnya tidak cocok dengan order (tidak diaktifkan, perlu dicek)", amountMismatch),
			Count:   amountMismatch, Window: "24 jam", TargetPage: "payments"})
	}
	if tokenReuse >= 1 {
		alerts = append(alerts, adminAlert{
			Code: "auth_token_reuse", Severity: "critical",
			Message: fmt.Sprintf("%d deteksi reuse refresh token (kemungkinan token dicuri)", tokenReuse),
			Count:   tokenReuse, Window: "24 jam", TargetPage: "audit"})
	}
	if mfaFailed >= 5 {
		alerts = append(alerts, adminAlert{
			Code: "admin_mfa_verify_failed", Severity: "warning",
			Message: fmt.Sprintf("%d kegagalan verifikasi MFA admin", mfaFailed),
			Count:   mfaFailed, Window: "1 jam", TargetPage: "audit"})
	}

	// 3) Kegagalan AI teks/speech (1 jam) & sesi voice (24 jam).
	var aiFailed, aiTotal, voiceFailed, voiceStarted int64
	err = s.pool.QueryRow(ctx, `
		SELECT
		  (SELECT COUNT(*) FROM ai_usage_events
		     WHERE status='failed' AND created_at>=$1),
		  (SELECT COUNT(*) FROM ai_usage_events
		     WHERE status IN ('failed','completed') AND created_at>=$1),
		  (SELECT COUNT(*) FROM voice_sessions
		     WHERE status='failed' AND created_at>=$2),
		  (SELECT COUNT(*) FROM voice_sessions
		     WHERE started_at IS NOT NULL AND created_at>=$2)`,
		hourAgo, dayAgo).Scan(&aiFailed, &aiTotal, &voiceFailed, &voiceStarted)
	if err != nil {
		return nil, err
	}
	if aiFailed >= 5 && aiTotal > 0 && float64(aiFailed)/float64(aiTotal) > 0.2 {
		sev := "warning"
		if float64(aiFailed)/float64(aiTotal) > 0.5 {
			sev = "critical"
		}
		alerts = append(alerts, adminAlert{
			Code: "ai_requests_failing", Severity: sev,
			Message: fmt.Sprintf("%d dari %d request AI teks/speech gagal", aiFailed, aiTotal),
			Count:   aiFailed, Window: "1 jam", TargetPage: "providers"})
	}
	if voiceFailed >= 5 && voiceStarted > 0 && float64(voiceFailed)/float64(voiceStarted) > 0.2 {
		alerts = append(alerts, adminAlert{
			Code: "voice_sessions_failing", Severity: "warning",
			Message: fmt.Sprintf("%d sesi voice gagal dari %d yang mulai", voiceFailed, voiceStarted),
			Count:   voiceFailed, Window: "24 jam", TargetPage: "providers"})
	}

	// Critical dulu, lalu warning; urutan stabil per code.
	sort.SliceStable(alerts, func(i, j int) bool {
		if alerts[i].Severity != alerts[j].Severity {
			return alerts[i].Severity == "critical"
		}
		return alerts[i].Code < alerts[j].Code
	})
	return alerts, nil
}
