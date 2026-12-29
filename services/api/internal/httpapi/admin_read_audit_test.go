package httpapi

// SECURITY_GATE item 4: akses baca admin (overview, daftar
// pengguna, analitik, pembayaran, support, audit-log) tercatat di
// audit_log dengan pagu anti-banjir koalesensi 60 detik per
// (admin, aksi). Test ini membuktikan tercatatnya, tidak
// tercatatnya penolakan/error, dan tidak membanjirnya — termasuk
// di bawah request konkuren dan sesudah jendela koalesensi lewat.

import (
	"context"
	"net/http"
	"sync"
	"testing"
	"time"
)

func TestAdminReadAuditRecordedAndCoalesced(t *testing.T) {
	s, ts := reset(t)
	admin := makeAdmin(t, ts)
	learner, _, _ := register(t, ts, "pembaca@example.com")

	var adminID string
	if err := testPool.QueryRow(context.Background(),
		`SELECT id FROM users WHERE email='admin@example.com'`).Scan(&adminID); err != nil {
		t.Fatal(err)
	}
	readRows := func(action string) int {
		return scalarInt(t, `SELECT COUNT(*) FROM audit_log
			WHERE actor_id=$1 AND action=$2`, adminID, action)
	}

	// Penolakan tidak tercatat: learner 403, parameter invalid 400.
	if code, _, raw := do(t, ts, "GET", "/v1/admin/overview", learner, nil, nil); code != 403 {
		t.Fatalf("learner overview = %d, mau 403: %s", code, raw)
	}
	if code, _, raw := do(t, ts, "GET", "/v1/admin/analytics?days=999", admin, nil, nil); code != 400 {
		t.Fatalf("analytics days=999 = %d, mau 400: %s", code, raw)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM audit_log WHERE action LIKE 'admin.read.%'`); n != 0 {
		t.Fatalf("baris admin.read sesudah penolakan = %d, mau 0", n)
	}

	// Keenam endpoint baca tercatat, masing-masing tepat satu baris
	// dengan aktor, target path, IP, dan user-agent.
	reads := []struct{ path, action string }{
		{"/v1/admin/overview", "admin.read.overview"},
		{"/v1/admin/users", "admin.read.users"},
		{"/v1/admin/analytics", "admin.read.analytics"},
		{"/v1/admin/payments", "admin.read.payments"},
		{"/v1/admin/support/messages", "admin.read.support_messages"},
		{"/v1/admin/audit-log", "admin.read.audit_log"},
	}
	for _, rd := range reads {
		if code, _, raw := do(t, ts, "GET", rd.path, admin, nil, nil); code != 200 {
			t.Fatalf("GET %s = %d, mau 200: %s", rd.path, code, raw)
		}
		if n := readRows(rd.action); n != 1 {
			t.Fatalf("audit %s = %d baris, mau 1", rd.action, n)
		}
	}
	var target, ip, ua, detailPath string
	if err := testPool.QueryRow(context.Background(),
		`SELECT target,ip_address,user_agent,detail->>'path' FROM audit_log
		 WHERE actor_id=$1 AND action='admin.read.users'`, adminID).
		Scan(&target, &ip, &ua, &detailPath); err != nil {
		t.Fatal(err)
	}
	if target != "/v1/admin/users" || detailPath != "/v1/admin/users" || ip == "" || ua == "" {
		t.Fatalf("baris audit users tidak lengkap: target=%q path=%q ip=%q ua=%q",
			target, detailPath, ip, ua)
	}

	// Anti-banjir: 30 baca overview lagi di dalam jendela yang sama
	// tidak menambah baris.
	for i := 0; i < 30; i++ {
		if code, _, raw := do(t, ts, "GET", "/v1/admin/overview", admin, nil, nil); code != 200 {
			t.Fatalf("overview ke-%d = %d: %s", i, code, raw)
		}
	}
	if n := readRows("admin.read.overview"); n != 1 {
		t.Fatalf("overview sesudah 31 baca = %d baris, mau 1 (koalesensi)", n)
	}

	// Sesudah jendela 60 detik lewat, akses tercatat lagi. Jam
	// server digeser, bukan tidur beneran.
	var offset time.Duration
	realNow := s.now
	s.now = func() time.Time { return realNow().Add(offset) }
	defer func() { s.now = realNow }()
	offset = adminReadCoalesceWindow + time.Second
	if code, _, raw := do(t, ts, "GET", "/v1/admin/overview", admin, nil, nil); code != 200 {
		t.Fatalf("overview sesudah jendela = %d: %s", code, raw)
	}
	if n := readRows("admin.read.overview"); n != 2 {
		t.Fatalf("overview sesudah jendela lewat = %d baris, mau 2", n)
	}

	// Konkuren sesudah jendela lewat lagi: 20 baca users bersamaan
	// menghasilkan tepat satu baris baru (advisory lock), bukan 20.
	offset += adminReadCoalesceWindow + time.Second
	const burst = 20
	codes := make(chan int, burst)
	var wg sync.WaitGroup
	for i := 0; i < burst; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			req, err := http.NewRequest("GET", ts.URL+"/v1/admin/users", nil)
			if err != nil {
				codes <- -1
				return
			}
			req.Header.Set("Authorization", "Bearer "+admin)
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				codes <- -1
				return
			}
			resp.Body.Close()
			codes <- resp.StatusCode
		}()
	}
	wg.Wait()
	close(codes)
	for code := range codes {
		if code != 200 {
			t.Fatalf("users konkuren = %d, mau 200", code)
		}
	}
	if n := readRows("admin.read.users"); n != 2 {
		t.Fatalf("users sesudah burst konkuren = %d baris, mau 2 (1 awal + 1 burst)", n)
	}
}
