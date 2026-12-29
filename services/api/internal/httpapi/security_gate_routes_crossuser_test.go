package httpapi

// SECURITY_GATE item 3 (deny-by-default semua endpoint) + item 24
// (matriks akses lintas pengguna), brief audit 29 Des 2026
// (~/workspace/proactivity/lerivo-security-gate-sisa-2026-12-29).
//
// Item 3: inventaris rute di-parse dari server.go. Setiap rute wajib
// bergerbang s.auth/s.admin/s.adminMFAExempt, kecuali allowlist
// publik/token eksplisit di bawah (dengan alasan per rute). Rute
// publik baru yang tidak masuk allowlist = test gagal, bukan lolos
// diam-diam. Sesudah klasifikasi statis, setiap rute non-publik
// di-probe nyata tanpa token dan dengan token sampah (harus 401),
// dan rute admin di-probe dengan token learner (harus 403).
//
// Item 24: satu matriks lintas pengguna — percakapan, order, ekspor,
// sesi voice (+reservasi+stream), assessment (attempt+result+review),
// dan draft writing milik A diakses/dimutasi B. Semua harus 404
// (stream/download token: 401), data A tidak berubah, dan A tetap
// bisa mengakses miliknya sesudah percobaan B.
//
// Pengecualian jujur draft writing: {id} draft adalah lesson slug,
// bukan id objek unik; draft ter-scope (user_id, lesson_slug) dan
// kontraknya "belum ada draft = 200 teks kosong" (TestQA29Writing
// DraftNonWritingLesson, mobile merender kosong). Jadi B membaca
// slug yang sama mendapat draft kosong MILIKNYA (200), bukan 404 —
// isolasi dibuktikan lewat isi: teks A tidak pernah terlihat B dan
// PUT B tidak menimpa baris A.

import (
	"context"
	"fmt"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/fakegemini"
)

type routeInfo struct {
	method, path, expr, kind string
}

var routeLineRe = regexp.MustCompile(`(?m)^\s*mux\.HandleFunc\("([A-Z]+) ([^"]+)",\s*(.+)\)\s*$`)
var routeParamRe = regexp.MustCompile(`\{[^}]+\}`)

// publicRouteAllowlist: satu-satunya rute tanpa gerbang auth/admin.
// kind/expr harus persis seperti tertulis; mengubah wrapper rute
// allowlist pun menggagalkan test sampai alasannya ditinjau ulang.
var publicRouteAllowlist = map[string]struct{ kind, expr, why string }{
	"GET /v1/health": {"public-rate-limited", "", "readiness, tanpa data pengguna"},
	"GET /healthz":   {"public-rate-limited", "", "liveness, tanpa data pengguna"},
	"GET /v1/plans":  {"public-rate-limited", "", "katalog harga publik"},
	"GET /v1/faqs":   {"public-rate-limited", "", "FAQ published publik"},
	"GET /v1/legal/{doc}": {"public-rate-limited", "",
		"terms/privacy publik, doc lain 404"},
	"POST /v1/webhooks/voice/{providerKey}": {"public-rate-limited", "",
		"autentikasi = HMAC X-Signature di handler"},
	"POST /v1/webhooks/payments/midtrans": {"public-rate-limited", "",
		"autentikasi = signature SHA512 di handler"},
	"POST /v1/auth/register":        {"bare", "s.register", "pendaftaran; rate-limit per IP+email di handler"},
	"POST /v1/auth/login":           {"bare", "s.login", "login; rate-limit per IP+email di handler"},
	"POST /v1/auth/refresh":         {"bare", "s.refresh", "refresh token adalah kredensialnya; rotasi+reuse-detection"},
	"POST /v1/auth/forgot-password": {"bare", "s.forgotPassword", "anti-enumerasi; rate-limit di handler"},
	"POST /v1/auth/reset-password":  {"bare", "s.resetPassword", "kode reset sekali pakai adalah kredensialnya"},
	"GET /v1/voice/sessions/{id}/stream": {"bare", "s.voiceStream",
		"stream token 60 detik single-use di Sec-WebSocket-Protocol"},
	"GET /v1/me/data-export/{id}/download": {"bare", "s.downloadDataExport",
		"download token sekali pakai adalah kredensialnya"},
}

func parseRoutes(t *testing.T) []routeInfo {
	t.Helper()
	src, err := os.ReadFile("server.go")
	if err != nil {
		t.Fatal(err)
	}
	matches := routeLineRe.FindAllStringSubmatch(string(src), -1)
	if got, want := len(matches), strings.Count(string(src), "mux.HandleFunc("); got != want {
		t.Fatalf("parse inventaris rute: %d ter-parse dari %d mux.HandleFunc — "+
			"format registrasi berubah, perbarui parser test ini (jangan longgarkan)", got, want)
	}
	routes := make([]routeInfo, 0, len(matches))
	seen := map[string]bool{}
	for _, m := range matches {
		method, path, expr := m[1], m[2], strings.TrimSpace(m[3])
		key := method + " " + path
		if seen[key] {
			t.Fatalf("rute terdaftar dua kali: %s", key)
		}
		seen[key] = true
		kind := "bare"
		switch {
		case strings.HasPrefix(expr, "s.auth("):
			kind = "auth"
		case strings.HasPrefix(expr, "s.admin("), strings.HasPrefix(expr, "s.adminMFAExempt("):
			kind = "admin"
		case strings.HasPrefix(expr, "s.rateLimitedIP("):
			kind = "public-rate-limited"
		}
		routes = append(routes, routeInfo{method, path, expr, kind})
	}
	return routes
}

func probePath(path string) string {
	return routeParamRe.ReplaceAllStringFunc(path, func(p string) string {
		switch p {
		case "{slug}":
			return "l-a1-greetings"
		case "{doc}":
			return "terms"
		case "{level}":
			return "A1"
		case "{capability}":
			return "text_generation"
		case "{providerKey}":
			return "gemini_live"
		case "{qid}":
			return "aq1"
		case "{skill}":
			return "grammar"
		default: // {id} dan param tak dikenal: UUID sintaktis valid
			return "00000000-0000-4000-8000-000000000001"
		}
	})
}

func TestSecurityGateRouteInventoryDenyByDefault(t *testing.T) {
	routes := parseRoutes(t)

	// Klasifikasi statis: deny-by-default.
	counts := map[string]int{}
	registered := map[string]bool{}
	for _, r := range routes {
		key := r.method + " " + r.path
		registered[key] = true
		counts[r.kind]++
		if allow, ok := publicRouteAllowlist[key]; ok {
			if r.kind != allow.kind || (allow.expr != "" && r.expr != allow.expr) {
				t.Errorf("rute allowlist %s berubah gerbang: kind=%s expr=%s, "+
					"allowlist mengharapkan kind=%s expr=%q (%s)",
					key, r.kind, r.expr, allow.kind, allow.expr, allow.why)
			}
			continue
		}
		if r.kind != "auth" && r.kind != "admin" {
			t.Errorf("rute TANPA gerbang auth/admin dan tidak di allowlist publik: "+
				"%s -> %s (kind=%s). Tambahkan s.auth/s.admin, atau masukkan ke "+
				"publicRouteAllowlist dengan alasan yang ditinjau.", key, r.expr, r.kind)
		}
	}
	for key := range publicRouteAllowlist {
		if !registered[key] {
			t.Errorf("allowlist publik basi: %s tidak lagi terdaftar di server.go", key)
		}
	}
	if counts["auth"]+counts["admin"] < 100 {
		t.Fatalf("inventaris mencurigakan kecil: %v dari %d rute", counts, len(routes))
	}
	t.Logf("inventaris rute: total=%d auth=%d admin=%d public-rate-limited=%d bare=%d allowlist=%d",
		len(routes), counts["auth"], counts["admin"],
		counts["public-rate-limited"], counts["bare"], len(publicRouteAllowlist))

	// Probe nyata terhadap PostgreSQL + handler asli.
	_, ts := reset(t)
	learner, _, _ := register(t, ts, "probe-deny@example.com")

	probed := 0
	for _, r := range routes {
		key := r.method + " " + r.path
		if _, ok := publicRouteAllowlist[key]; ok {
			continue
		}
		probed++
		path := probePath(r.path)
		var body any
		if r.method != "GET" && r.method != "DELETE" {
			body = map[string]any{}
		}
		if code, _, raw := do(t, ts, r.method, path, "", body, nil); code != 401 {
			t.Errorf("%s tanpa token = %d, want 401 (%s)", key, code, raw)
		}
		if code, _, raw := do(t, ts, r.method, path, "token-sampah-bukan-jwt", body, nil); code != 401 {
			t.Errorf("%s token sampah = %d, want 401 (%s)", key, code, raw)
		}
		if r.kind == "admin" {
			if code, _, raw := do(t, ts, r.method, path, learner, body, nil); code != 403 {
				t.Errorf("%s token learner = %d, want 403 admin-only (%s)", key, code, raw)
			}
		}
	}
	t.Logf("probe deny-by-default: %d rute non-publik x (tanpa token + token sampah), admin juga x token learner", probed)

	// Rute publik/token: yang memang publik menjawab 200 tanpa data
	// pengguna; yang berkredensial menolak tanpa kredensialnya.
	for _, path := range []string{"/v1/health", "/healthz", "/v1/plans", "/v1/faqs", "/v1/legal/terms"} {
		if code, _, raw := do(t, ts, "GET", path, "", nil, nil); code != 200 {
			t.Errorf("GET %s publik = %d, want 200 (%s)", path, code, raw)
		}
	}
	for _, path := range []string{"/v1/auth/register", "/v1/auth/login",
		"/v1/auth/refresh", "/v1/auth/reset-password"} {
		code, _, raw := do(t, ts, "POST", path, "", map[string]any{}, nil)
		if code >= 200 && code < 300 || strings.Contains(raw, "accessToken") {
			t.Errorf("POST %s body kosong = %d dan/atau menerbitkan token (%s)", path, code, raw)
		}
	}
	// forgot-password: 200 anti-enumerasi atau 503 email belum
	// dikonfigurasi — keduanya tanpa token apa pun.
	if code, _, raw := do(t, ts, "POST", "/v1/auth/forgot-password", "",
		map[string]any{"email": "probe-deny@example.com"}, nil); (code != 200 && code != 503) ||
		strings.Contains(raw, "accessToken") {
		t.Errorf("forgot-password tanpa kredensial = %d (%s)", code, raw)
	}
	if code, _, raw := do(t, ts, "POST", "/v1/webhooks/voice/gemini_live", "",
		map[string]any{}, nil); code != 401 {
		t.Errorf("webhook voice tanpa signature = %d, want 401 (%s)", code, raw)
	}
	// Gateway belum dikonfigurasi di DB segar: webhook pembayaran
	// menolak jujur, tidak pernah 200 tanpa signature sah.
	if code, _, raw := do(t, ts, "POST", "/v1/webhooks/payments/midtrans", "",
		map[string]any{"order_id": "probe-order"}, nil); code != 503 {
		t.Errorf("webhook midtrans tanpa signature/konfigurasi = %d, want 503 (%s)", code, raw)
	}
	if code, _, raw := do(t, ts, "GET",
		"/v1/voice/sessions/00000000-0000-4000-8000-000000000001/stream", "", nil, nil); code != 401 {
		t.Errorf("voice stream tanpa stream-token = %d, want 401 (%s)", code, raw)
	}
	if code, _, raw := do(t, ts, "GET",
		"/v1/me/data-export/00000000-0000-4000-8000-000000000001/download", "", nil, nil); code != 401 {
		t.Errorf("download ekspor tanpa token = %d, want 401 (%s)", code, raw)
	}
}

func TestSecurityGateCrossUserMatrix(t *testing.T) {
	s, ts, _ := setupVoice(t, fakegemini.ModeNormal)

	// Gateway pembayaran fake supaya order A nyata lewat API.
	fake := fakeMidtrans(t)
	s.cfg.MidtransBaseURL = fake.URL
	defer func() { s.cfg.MidtransBaseURL = "" }()
	admin := makeAdmin(t, ts)
	if code, _, raw := do(t, ts, "PUT", "/v1/admin/payment-gateway", admin, map[string]any{
		"environment": "sandbox", "enabled": true, "clientKey": "SB-Mid-client-test",
		"serverKey": "SB-Mid-server-test", "signatureSecret": "sig-secret-test-123",
	}, nil); code != 200 {
		t.Fatalf("konfigurasi gateway %d %s", code, raw)
	}

	accessA, _, _ := register(t, ts, "a-cross@example.com")
	accessB, _, _ := register(t, ts, "b-cross@example.com")

	// denied: B harus ditolak persis want; raw tidak boleh memuat
	// penanda data A. Errorf (bukan Fatalf) supaya satu jalan
	// melaporkan seluruh lubang matriks sekaligus.
	denied := func(label string, want int, code int, raw, marker string) {
		t.Helper()
		if code != want {
			t.Errorf("%s: B = %d, want %d (%s)", label, code, want, raw)
		}
		if marker != "" && strings.Contains(raw, marker) {
			t.Errorf("%s: respons B membocorkan penanda data A %q (%s)", label, marker, raw)
		}
	}
	ownerOK := func(label string, code int, raw string) {
		t.Helper()
		if code != 200 {
			t.Errorf("%s: A sesudah percobaan B = %d, want 200 (%s)", label, code, raw)
		}
	}

	// --- 1. Percakapan teks milik A ---
	code, conv, raw := do(t, ts, "POST", "/v1/conversations", accessA, map[string]any{
		"setup": map[string]any{"modeId": "roleplay", "scenarioId": "s-role-cafe"}},
		map[string]string{"Idempotency-Key": "cross-conv-1"})
	if code != 201 {
		t.Fatalf("A buat percakapan %d %s", code, raw)
	}
	convID := conv["id"].(string)
	code, _, raw = do(t, ts, "GET", "/v1/conversations/"+convID, accessB, nil, nil)
	denied("percakapan GET", 404, code, raw, convID)
	code, _, raw = do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", accessB,
		map[string]any{"text": "halo dari B menyusup"}, nil)
	denied("percakapan POST message", 404, code, raw, "")
	code, _, raw = do(t, ts, "POST", "/v1/conversations/"+convID+"/end", accessB,
		map[string]any{}, nil)
	denied("percakapan POST end", 404, code, raw, "")
	code, _, raw = do(t, ts, "GET", "/v1/conversations", accessB, nil, nil)
	if code != 200 || strings.Contains(raw, convID) {
		t.Errorf("daftar percakapan B memuat percakapan A: %d %s", code, raw)
	}
	// Replay Idempotency-Key A oleh B membuat percakapan B sendiri,
	// bukan mengembalikan percakapan A.
	code, convB, raw := do(t, ts, "POST", "/v1/conversations", accessB, map[string]any{
		"setup": map[string]any{"modeId": "roleplay", "scenarioId": "s-role-cafe"}},
		map[string]string{"Idempotency-Key": "cross-conv-1"})
	if code != 201 || convB["id"] == convID {
		t.Errorf("replay idempotency percakapan oleh B = %d id=%v, want 201 id baru (%s)",
			code, convB["id"], raw)
	}
	code, convA, raw := do(t, ts, "GET", "/v1/conversations/"+convID, accessA, nil, nil)
	ownerOK("percakapan GET", code, raw)
	if convA["status"] != "active" || strings.Contains(raw, "halo dari B") {
		t.Errorf("percakapan A berubah oleh B: status=%v raw=%s", convA["status"], raw)
	}

	// --- 2. Order pembayaran milik A ---
	code, order, raw := do(t, ts, "POST", "/v1/me/subscription/checkout", accessA,
		map[string]any{"planId": "premium"},
		map[string]string{"Idempotency-Key": "cross-order-1"})
	if code != 201 {
		t.Fatalf("A checkout %d %s", code, raw)
	}
	orderID := order["orderId"].(string)
	code, _, raw = do(t, ts, "GET", "/v1/me/subscription/orders/"+orderID, accessB, nil, nil)
	denied("order GET", 404, code, raw, orderID)
	code, orderB, raw := do(t, ts, "POST", "/v1/me/subscription/checkout", accessB,
		map[string]any{"planId": "premium"},
		map[string]string{"Idempotency-Key": "cross-order-1"})
	if code != 201 || orderB["orderId"] == orderID {
		t.Errorf("replay idempotency checkout oleh B = %d orderId=%v, want 201 order baru (%s)",
			code, orderB["orderId"], raw)
	}
	code, _, raw = do(t, ts, "GET", "/v1/me/subscription/orders/"+orderID, accessA, nil, nil)
	ownerOK("order GET", code, raw)

	// --- 3. Ekspor data milik A ---
	code, export, raw := do(t, ts, "POST", "/v1/me/data-export", accessA,
		map[string]any{"password": "kata-sandi-kuat-1"}, nil)
	if code != 202 {
		t.Fatalf("A ekspor %d %s", code, raw)
	}
	exportID, downloadToken := export["requestId"].(string), export["downloadToken"].(string)
	code, _, raw = do(t, ts, "GET", "/v1/me/data-export/"+exportID, accessB, nil, nil)
	denied("ekspor GET status", 404, code, raw, exportID)
	code, _, raw = do(t, ts, "GET", "/v1/me/data-export/"+exportID+"/download?token=token-salah",
		accessB, nil, nil)
	denied("ekspor download token salah (sebagai B)", 404, code, raw, "a-cross@example.com")
	code, _, raw = do(t, ts, "GET", "/v1/me/data-export/"+exportID+"/download", accessB, nil, nil)
	denied("ekspor download tanpa token (sebagai B)", 401, code, raw, "a-cross@example.com")
	code, _, raw = do(t, ts, "GET", "/v1/me/data-export/"+exportID, accessA, nil, nil)
	ownerOK("ekspor GET status", code, raw)
	// Token sah A tidak terkonsumsi percobaan B.
	code, _, raw = do(t, ts, "GET", "/v1/me/data-export/"+exportID+"/download?token="+downloadToken,
		"", nil, nil)
	if code != 200 || !strings.Contains(raw, "a-cross@example.com") ||
		strings.Contains(raw, "b-cross@example.com") {
		t.Errorf("download ekspor A sesudah percobaan B = %d, bundle salah (%s)", code, raw)
	}

	// --- 4. Sesi voice + reservasi + stream milik A ---
	grantConsent(t, ts, accessA)
	code, sess, raw := createSession(t, ts, accessA, "cross-voice-1", nil)
	if code != 201 {
		t.Fatalf("A buat sesi voice %d %s", code, raw)
	}
	sessionID := sess["sessionId"].(string)
	reservationID := sess["reservationId"].(string)
	code, _, raw = do(t, ts, "GET", "/v1/voice/sessions/"+sessionID, accessB, nil, nil)
	denied("sesi voice GET", 404, code, raw, sessionID)
	code, _, raw = do(t, ts, "GET", "/v1/conversations/"+sessionID, accessB, nil, nil)
	denied("sesi voice via GET percakapan", 404, code, raw, sessionID)
	code, _, raw = do(t, ts, "POST", "/v1/voice/reservations/"+reservationID+"/heartbeat",
		accessB, nil, nil)
	denied("reservasi voice heartbeat", 404, code, raw, "")
	code, _, raw = do(t, ts, "POST", "/v1/voice/reservations/"+reservationID+"/settle",
		accessB, map[string]any{"usedSeconds": 1}, nil)
	denied("reservasi voice settle", 404, code, raw, "")
	code, _, raw = do(t, ts, "GET", "/v1/voice/sessions/"+sessionID+"/stream", accessB, nil,
		map[string]string{"Sec-WebSocket-Protocol": "lerivo-stream, vst_token-salah"})
	denied("stream voice token salah", 401, code, raw, "")
	code, _, raw = do(t, ts, "GET", "/v1/voice/sessions/"+sessionID+"/stream", accessB, nil, nil)
	denied("stream voice tanpa token", 401, code, raw, "")
	grantConsent(t, ts, accessB)
	code, sessB, raw := createSession(t, ts, accessB, "cross-voice-1", nil)
	if code != 201 || sessB["sessionId"] == sessionID {
		t.Errorf("replay idempotency sesi voice oleh B = %d sessionId=%v, want 201 sesi baru (%s)",
			code, sessB["sessionId"], raw)
	}
	code, sessA, raw := do(t, ts, "GET", "/v1/voice/sessions/"+sessionID, accessA, nil, nil)
	ownerOK("sesi voice GET", code, raw)
	if sessA["status"] != "reserved" {
		t.Errorf("sesi voice A berubah oleh B: status=%v (%s)", sessA["status"], raw)
	}

	// --- 5. Draft writing milik A (isolasi isi, lihat header) ---
	completePathToWriting := func(access, who string) {
		t.Helper()
		keys := map[string][]int{
			"l-a1-greetings": {0, 1, 0, 0, 1}, "l-a1-introduce": {1, 0, 1, 0, 1},
			"l-a1-numbers": {1, 0, 1, 0, 0}, "l-a1-family": {0, 1, 1, 1, 0},
			"l-a1-routine": {0, 1, 0, 1, 0}, "l-a1-food": {0, 0, 1, 0, 0},
		}
		for _, id := range []string{"l-a1-greetings", "l-a1-introduce", "l-a1-numbers",
			"l-a1-family", "l-a1-routine", "l-a1-food"} {
			_, lesson, _ := do(t, ts, "GET", "/v1/lessons/"+id, access, nil, nil)
			answers := []map[string]any{}
			for i, ex := range lesson["exercises"].([]any) {
				answers = append(answers, map[string]any{
					"questionId": ex.(map[string]any)["id"],
					"value":      fmt.Sprint(keys[id][i]),
				})
			}
			if code, _, raw := do(t, ts, "POST", "/v1/me/lessons/"+id+"/complete", access,
				map[string]any{"answers": answers, "durationSeconds": 300}, nil); code != 200 {
				t.Fatalf("%s selesaikan %s = %d %s", who, id, code, raw)
			}
		}
	}
	completePathToWriting(accessA, "A")
	completePathToWriting(accessB, "B")
	const draftA = "Draft rahasia milik A tentang hari Senin."
	const draftB = "Draft milik B yang berbeda sama sekali."
	if code, _, raw := do(t, ts, "PUT", "/v1/me/writing-drafts/l-a1-write-day", accessA,
		map[string]any{"text": draftA}, nil); code != 200 {
		t.Fatalf("A simpan draft %d %s", code, raw)
	}
	code, draft, raw := do(t, ts, "GET", "/v1/me/writing-drafts/l-a1-write-day", accessB, nil, nil)
	if code != 200 || draft["text"] != "" || strings.Contains(raw, draftA) {
		t.Errorf("draft writing: B harus melihat draft kosong miliknya, dapat %d %s", code, raw)
	}
	if code, _, raw := do(t, ts, "PUT", "/v1/me/writing-drafts/l-a1-write-day", accessB,
		map[string]any{"text": draftB}, nil); code != 200 {
		t.Fatalf("B simpan draft sendiri %d %s", code, raw)
	}
	code, draft, raw = do(t, ts, "GET", "/v1/me/writing-drafts/l-a1-write-day", accessA, nil, nil)
	ownerOK("draft writing GET", code, raw)
	if draft["text"] != draftA {
		t.Errorf("draft A tertimpa PUT B: %q, want %q", draft["text"], draftA)
	}
	if _, draft, _ := do(t, ts, "GET", "/v1/me/writing-drafts/l-a1-write-day", accessB, nil, nil); draft["text"] != draftB {
		t.Errorf("draft B = %q, want draft B sendiri %q", draft["text"], draftB)
	}

	// --- 6. Assessment milik A: attempt aktif, lalu result+review ---
	code, start, raw := do(t, ts, "POST", "/v1/assessments/attempts", accessA,
		map[string]any{"typeId": "placement"},
		map[string]string{"Idempotency-Key": "cross-assess-1"})
	if code != 201 {
		t.Fatalf("A mulai assessment %d %s", code, raw)
	}
	attemptID := start["attemptId"].(string)
	if code, _, raw := do(t, ts, "PUT",
		"/v1/assessments/attempts/"+attemptID+"/answers/aq3", accessA,
		map[string]any{"value": "schedule"}, nil); code != 200 {
		t.Fatalf("A simpan jawaban %d %s", code, raw)
	}
	code, _, raw = do(t, ts, "PUT", "/v1/assessments/attempts/"+attemptID+"/answers/aq3",
		accessB, map[string]any{"value": "hacked"}, nil)
	denied("assessment PUT jawaban", 404, code, raw, "")
	code, _, raw = do(t, ts, "POST", "/v1/assessments/attempts/"+attemptID+"/submit",
		accessB, map[string]any{}, nil)
	denied("assessment POST submit", 404, code, raw, "")
	code, _, raw = do(t, ts, "POST", "/v1/assessments/attempts/"+attemptID+"/abandon",
		accessB, nil, nil)
	denied("assessment POST abandon", 404, code, raw, "")
	var saved string
	if err := testPool.QueryRow(context.Background(),
		`SELECT value FROM assessment_answers WHERE attempt_id=$1 AND question_slug='aq3'`,
		attemptID).Scan(&saved); err != nil || saved != "schedule" {
		t.Errorf("jawaban A berubah oleh B: %q err=%v, want schedule", saved, err)
	}
	code, _, raw = do(t, ts, "POST", "/v1/assessments/attempts/"+attemptID+"/submit",
		accessA, map[string]any{}, map[string]string{"Idempotency-Key": "cross-assess-submit"})
	if code != 200 {
		t.Fatalf("A submit assessment sesudah percobaan B = %d %s", code, raw)
	}
	code, _, raw = do(t, ts, "GET", "/v1/assessments/results/"+attemptID, accessB, nil, nil)
	denied("assessment GET result", 404, code, raw, attemptID)
	code, _, raw = do(t, ts, "GET", "/v1/assessments/results/"+attemptID+"/review", accessB, nil, nil)
	denied("assessment GET review", 404, code, raw, attemptID)
	code, _, raw = do(t, ts, "GET", "/v1/assessments/results", accessB, nil, nil)
	if code != 200 || strings.Contains(raw, attemptID) {
		t.Errorf("daftar result B memuat result A: %d %s", code, raw)
	}
	code, _, raw = do(t, ts, "GET", "/v1/assessments/results/"+attemptID, accessA, nil, nil)
	ownerOK("assessment GET result", code, raw)
	code, _, raw = do(t, ts, "GET", "/v1/assessments/results/"+attemptID+"/review", accessA, nil, nil)
	ownerOK("assessment GET review", code, raw)
	code, startB, raw := do(t, ts, "POST", "/v1/assessments/attempts", accessB,
		map[string]any{"typeId": "placement"},
		map[string]string{"Idempotency-Key": "cross-assess-1"})
	if code != 201 || startB["attemptId"] == attemptID {
		t.Errorf("replay idempotency assessment oleh B = %d attemptId=%v, want 201 attempt baru (%s)",
			code, startB["attemptId"], raw)
	}
}
