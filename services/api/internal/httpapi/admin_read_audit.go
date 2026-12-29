package httpapi

// Audit akses BACA admin (SECURITY_GATE item 4): mutasi admin sudah
// tercatat di audit_log, tetapi membaca data sensitif (overview,
// daftar pengguna, analitik, pembayaran, support, audit-log itu
// sendiri) sebelumnya tidak meninggalkan jejak. Gerbang admin
// (adminGate) mencatat setiap baca yang berhasil (2xx) ke enam
// endpoint di bawah; penolakan (403 learner, MFA_REQUIRED, rate
// limit) dan respons error tidak dicatat karena tidak ada data yang
// terbaca.
//
// Pagu anti-banjir: koalesensi 60 detik per (admin, aksi). Refresh
// atau polling dashboard tidak menulis baris baru selama jendela itu,
// jadi satu admin paling banyak menambah 6 baris/menit (satu per
// endpoint) betapapun seringnya ia membaca — jauh di bawah batas
// rate limit admin 120/menit. Akses pertama sesudah jendela lewat
// tercatat lagi, sehingga garis waktu akses tetap terlihat dengan
// granularitas semenit. Advisory lock per (admin, aksi) membuat
// koalesensi ini tahan request konkuren: dua baca bersamaan tidak
// bisa sama-sama lolos pemeriksaan "belum ada baris di jendela ini".
//
// Detail sengaja minimal (method + path): query string tidak
// disimpan karena bisa memuat kata pencarian berisi email/nama
// pengguna. IP dan user-agent ikut tercatat seperti baris audit
// lain.

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// adminReadActions memetakan path endpoint baca admin yang diaudit
// ke nama aksi audit_log-nya.
var adminReadActions = map[string]string{
	"/v1/admin/overview":          "admin.read.overview",
	"/v1/admin/users":             "admin.read.users",
	"/v1/admin/analytics":         "admin.read.analytics",
	"/v1/admin/payments":          "admin.read.payments",
	"/v1/admin/support/messages":  "admin.read.support_messages",
	"/v1/admin/audit-log":         "admin.read.audit_log",
	"/v1/admin/providers":         "admin.read.providers",
	"/v1/admin/curriculum/status": "admin.read.curriculum_status",
	"/v1/admin/payment-gateway":   "admin.read.payment_gateway",
	"/v1/admin/mfa":               "admin.read.mfa_status",
}

// adminReadCoalesceWindow adalah jendela pagu anti-banjir di atas.
const adminReadCoalesceWindow = time.Minute

// statusRecorder menangkap status respons handler supaya hanya baca
// yang berhasil (2xx) yang diaudit.
type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

// auditAdminRead menjalankan next, lalu mencatat akses baca admin
// bila responsnya 2xx. Dipanggil adminGate hanya untuk GET ke path
// di adminReadActions sesudah role + rate limit + MFA lolos.
func (s *Server) auditAdminRead(w http.ResponseWriter, r *http.Request, action string, next http.HandlerFunc) {
	rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
	next(rec, r)
	if rec.status < 200 || rec.status >= 300 {
		return
	}
	s.recordAdminRead(r, action)
}

// recordAdminRead menulis satu baris audit_log untuk akses baca,
// kecuali admin yang sama sudah tercatat membaca endpoint yang sama
// di dalam jendela koalesensi. Kegagalan tulis tidak menggagalkan
// respons (data sudah terkirim ke admin yang sah) tetapi dicatat di
// log server supaya tidak hilang diam-diam.
func (s *Server) recordAdminRead(r *http.Request, action string) {
	ctx := r.Context()
	actor := claims(r).Subject
	now := s.now().UTC()
	detail, _ := json.Marshal(map[string]any{
		"method":                 r.Method,
		"path":                   r.URL.Path,
		"coalescedWindowSeconds": int(adminReadCoalesceWindow / time.Second),
	})
	ip, _ := ctx.Value(ctxClientIP).(string)
	ua, _ := ctx.Value(ctxUserAgent).(string)

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.log.Error("admin_read_audit_failed", "action", action, "user_id", actor, "err", err.Error())
		return
	}
	defer tx.Rollback(ctx)
	// Kunci per (admin, aksi): request konkuren untuk pasangan yang
	// sama antre di sini, sehingga pemeriksaan jendela + insert di
	// bawah atomik terhadap sesamanya tanpa perlu index unik baru.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
		actor+":"+action); err != nil {
		s.log.Error("admin_read_audit_failed", "action", action, "user_id", actor, "err", err.Error())
		return
	}
	_, err = tx.Exec(ctx, `INSERT INTO audit_log(id,actor_id,action,target,detail,ip_address,user_agent,created_at)
		SELECT $1,$2,$3,$4,$5,$6,$7,$8
		WHERE NOT EXISTS (
			SELECT 1 FROM audit_log
			WHERE actor_id=$2 AND action=$3 AND created_at > $9)`,
		platform.NewUUID(), actor, action, r.URL.Path, detail, ip, ua,
		now, now.Add(-adminReadCoalesceWindow))
	if err != nil {
		s.log.Error("admin_read_audit_failed", "action", action, "user_id", actor, "err", err.Error())
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.log.Error("admin_read_audit_failed", "action", action, "user_id", actor, "err", err.Error())
	}
}
