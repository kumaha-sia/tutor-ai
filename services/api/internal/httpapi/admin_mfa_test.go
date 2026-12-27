package httpapi

// MFA admin TOTP: enroll/confirm/verify/replay/recovery/disable/
// lockout, learner 403, secret tidak bocor, step-up per sesi.

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/store"
)

const adminPassword = "admin-password-1"

func loginAdmin(t *testing.T, ts *httptest.Server) (string, map[string]any) {
	t.Helper()
	code, body, raw := do(t, ts, "POST", "/v1/auth/login", "", map[string]any{
		"email": "admin@example.com", "password": adminPassword,
	}, nil)
	if code != 200 {
		t.Fatalf("admin login = %d %s", code, raw)
	}
	return body["accessToken"].(string), body
}

// enrollMFA menjalankan enroll+confirm penuh dan mengembalikan
// secret + recovery codes.
func enrollMFA(t *testing.T, s *Server, ts *httptest.Server, admin string) (string, []string) {
	t.Helper()
	code, body, raw := do(t, ts, "POST", "/v1/admin/mfa/enroll", admin,
		map[string]any{"password": adminPassword}, nil)
	if code != 200 || body["secret"] == "" || body["otpauthUri"] == "" {
		t.Fatalf("enroll = %d %s", code, raw)
	}
	secret := body["secret"].(string)
	if !strings.HasPrefix(body["otpauthUri"].(string), "otpauth://totp/") {
		t.Fatalf("otpauthUri salah: %v", body["otpauthUri"])
	}
	totp, err := platform.TOTPCode(secret, s.now())
	if err != nil {
		t.Fatal(err)
	}
	code, body, raw = do(t, ts, "POST", "/v1/admin/mfa/enroll/confirm", admin,
		map[string]any{"code": totp}, nil)
	if code != 200 || body["enabled"] != true {
		t.Fatalf("confirm = %d %s", code, raw)
	}
	rawCodes := body["recoveryCodes"].([]any)
	if len(rawCodes) != 10 {
		t.Fatalf("recovery codes = %d, mau 10", len(rawCodes))
	}
	codes := make([]string, len(rawCodes))
	for i, c := range rawCodes {
		codes[i] = c.(string)
	}
	return secret, codes
}

func TestAdminMFAEnrollVerifyReplayRecoveryDisable(t *testing.T) {
	s, ts := reset(t)
	admin := makeAdmin(t, ts)
	learner, _, _ := register(t, ts, "learner-mfa@lerivo.test")

	// Default off: status jujur, endpoint admin bebas step-up.
	code, body, raw := do(t, ts, "GET", "/v1/admin/mfa", admin, nil, nil)
	if code != 200 || body["enabled"] != false || body["mfaEnabled"] != false ||
		body["mfaRequired"] != false {
		t.Fatalf("status MFA awal = %d %s", code, raw)
	}
	// Learner 403 di semua endpoint MFA; tanpa auth 401.
	for _, tc := range []struct{ method, path string }{
		{"GET", "/v1/admin/mfa"},
		{"POST", "/v1/admin/mfa/enroll"},
		{"POST", "/v1/admin/mfa/enroll/confirm"},
		{"POST", "/v1/admin/mfa/verify"},
		{"POST", "/v1/admin/mfa/disable"},
		{"POST", "/v1/admin/mfa/recovery-codes"},
	} {
		if code, _, _ := do(t, ts, tc.method, tc.path, learner, map[string]any{}, nil); code != 403 {
			t.Errorf("learner %s %s = %d, mau 403", tc.method, tc.path, code)
		}
		if code, _, _ := do(t, ts, tc.method, tc.path, "", map[string]any{}, nil); code != 401 {
			t.Errorf("anon %s %s = %d, mau 401", tc.method, tc.path, code)
		}
	}
	// Enroll butuh password benar.
	code, _, _ = do(t, ts, "POST", "/v1/admin/mfa/enroll", admin,
		map[string]any{"password": "salah-password"}, nil)
	if code != 401 {
		t.Fatalf("enroll password salah = %d, mau 401", code)
	}
	// Sesi kedua admin (akan dicabut saat confirm).
	admin2, _ := loginAdmin(t, ts)

	secret, recovery := enrollMFA(t, s, ts, admin)

	// Secret tidak bocor: status, audit, DB plaintext.
	code, body, raw = do(t, ts, "GET", "/v1/admin/mfa", admin, nil, nil)
	if code != 200 || body["enabled"] != true || body["mfaSessionVerified"] != true ||
		body["recoveryCodesRemaining"].(float64) != 10 || strings.Contains(raw, secret) {
		t.Fatalf("status sesudah enroll = %d %s", code, raw)
	}
	for _, c := range recovery {
		if strings.Contains(raw, c) {
			t.Fatal("recovery code bocor di status")
		}
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM audit_log
		WHERE detail::text LIKE '%'||$1||'%'`, secret); n != 0 {
		t.Fatal("secret bocor ke audit log")
	}
	var storedCT []byte
	if err := testPool.QueryRow(context.Background(), `SELECT secret_ciphertext
		FROM admin_mfa`).Scan(&storedCT); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(storedCT), secret) {
		t.Fatal("secret tersimpan plaintext di DB")
	}
	// Enroll ulang saat aktif: 409.
	code, _, _ = do(t, ts, "POST", "/v1/admin/mfa/enroll", admin,
		map[string]any{"password": adminPassword}, nil)
	if code != 409 {
		t.Fatalf("enroll saat aktif = %d, mau 409", code)
	}
	// Sesi lain dicabut saat confirm.
	if code, _, _ := do(t, ts, "GET", "/v1/me", admin2, nil, nil); code != 401 {
		t.Fatalf("sesi lain sesudah confirm = %d, mau 401 dicabut", code)
	}
	// Sesi ini terverifikasi: endpoint admin jalan.
	if code, _, raw := do(t, ts, "GET", "/v1/admin/overview", admin, nil, nil); code != 200 {
		t.Fatalf("overview sesi terverifikasi = %d %s", code, raw)
	}

	// Login baru: sesi terbit tapi step-up dituntut.
	admin3, loginBody := loginAdmin(t, ts)
	if loginBody["mfaEnabled"] != true || loginBody["mfaRequired"] != true ||
		loginBody["mfaSessionVerified"] != false ||
		loginBody["user"].(map[string]any)["mfaRequired"] != true {
		t.Fatalf("field MFA login salah: %v", loginBody)
	}
	code, body, raw = do(t, ts, "GET", "/v1/admin/overview", admin3, nil, nil)
	if code != 403 || errCode(body) != "MFA_REQUIRED" {
		t.Fatalf("overview belum verifikasi = %d %s, mau 403 MFA_REQUIRED", code, raw)
	}
	// Pengecualian: status boleh dibaca.
	if code, _, _ := do(t, ts, "GET", "/v1/admin/mfa", admin3, nil, nil); code != 200 {
		t.Fatalf("status sebelum verifikasi = %d, mau 200", code)
	}
	// /me memuat field MFA sesi ini.
	_, me, _ := do(t, ts, "GET", "/v1/me", admin3, nil, nil)
	if me["mfaEnabled"] != true || me["mfaRequired"] != true || me["mfaSessionVerified"] != false {
		t.Fatalf("field MFA /me salah: %v", me)
	}
	// Kode salah ditolak; kode benar (periode berikut, anti-replay
	// counter confirm) memverifikasi sesi.
	code, _, _ = do(t, ts, "POST", "/v1/admin/mfa/verify", admin3,
		map[string]any{"code": "000000"}, nil)
	if code != 401 {
		t.Fatalf("verify kode salah = %d, mau 401", code)
	}
	nextCode, err := platform.TOTPCode(secret, s.now().Add(30*time.Second))
	if err != nil {
		t.Fatal(err)
	}
	code, body, raw = do(t, ts, "POST", "/v1/admin/mfa/verify", admin3,
		map[string]any{"code": nextCode}, nil)
	if code != 200 || body["mfaSessionVerified"] != true || body["method"] != "totp" {
		t.Fatalf("verify = %d %s", code, raw)
	}
	if code, _, _ := do(t, ts, "GET", "/v1/admin/overview", admin3, nil, nil); code != 200 {
		t.Fatalf("overview sesudah verify = %d, mau 200", code)
	}
	// Replay kode yang sama di sesi baru ditolak (counter sama).
	admin4, _ := loginAdmin(t, ts)
	code, _, raw = do(t, ts, "POST", "/v1/admin/mfa/verify", admin4,
		map[string]any{"code": nextCode}, nil)
	if code != 401 {
		t.Fatalf("replay TOTP = %d %s, mau 401", code, raw)
	}
	// Recovery code memverifikasi sekali saja.
	code, body, raw = do(t, ts, "POST", "/v1/admin/mfa/verify", admin4,
		map[string]any{"code": recovery[0]}, nil)
	if code != 200 || body["method"] != "recovery" {
		t.Fatalf("verify recovery = %d %s", code, raw)
	}
	admin5, _ := loginAdmin(t, ts)
	code, _, _ = do(t, ts, "POST", "/v1/admin/mfa/verify", admin5,
		map[string]any{"code": recovery[0]}, nil)
	if code != 401 {
		t.Fatalf("recovery code dipakai ulang = %d, mau 401", code)
	}

	// Regenerasi recovery codes: butuh password+kode, kode lama mati.
	s.now = func() time.Time { return time.Now().UTC().Add(60 * time.Second) }
	regenCode, err := platform.TOTPCode(secret, s.now())
	if err != nil {
		t.Fatal(err)
	}
	code, body, raw = do(t, ts, "POST", "/v1/admin/mfa/recovery-codes", admin,
		map[string]any{"password": adminPassword, "code": regenCode}, nil)
	if code != 200 || len(body["recoveryCodes"].([]any)) != 10 {
		t.Fatalf("regenerasi recovery = %d %s", code, raw)
	}
	newRecovery := body["recoveryCodes"].([]any)[0].(string)
	code, _, _ = do(t, ts, "POST", "/v1/admin/mfa/verify", admin5,
		map[string]any{"code": recovery[1]}, nil)
	if code != 401 {
		t.Fatalf("recovery lama sesudah regenerasi = %d, mau 401", code)
	}
	code, _, raw = do(t, ts, "POST", "/v1/admin/mfa/verify", admin5,
		map[string]any{"code": newRecovery}, nil)
	if code != 200 {
		t.Fatalf("recovery baru = %d %s, mau 200", code, raw)
	}

	// Disable: password+kode; sesudahnya login tanpa step-up dan
	// sesi lain dicabut.
	s.now = func() time.Time { return time.Now().UTC().Add(90 * time.Second) }
	disableCode, err := platform.TOTPCode(secret, s.now())
	if err != nil {
		t.Fatal(err)
	}
	code, _, _ = do(t, ts, "POST", "/v1/admin/mfa/disable", admin,
		map[string]any{"password": "salah-password", "code": disableCode}, nil)
	if code != 401 {
		t.Fatalf("disable password salah = %d, mau 401", code)
	}
	code, body, raw = do(t, ts, "POST", "/v1/admin/mfa/disable", admin,
		map[string]any{"password": adminPassword, "code": disableCode}, nil)
	if code != 200 || body["enabled"] != false {
		t.Fatalf("disable = %d %s", code, raw)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM admin_mfa`); n != 0 {
		t.Fatalf("admin_mfa sesudah disable = %d, mau 0", n)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM mfa_recovery_codes`); n != 0 {
		t.Fatalf("recovery codes sesudah disable = %d, mau 0", n)
	}
	if code, _, _ := do(t, ts, "GET", "/v1/me", admin3, nil, nil); code != 401 {
		t.Fatalf("sesi lain sesudah disable = %d, mau 401 dicabut", code)
	}
	admin6, loginBody := loginAdmin(t, ts)
	if loginBody["mfaEnabled"] != false || loginBody["mfaRequired"] != false {
		t.Fatalf("login sesudah disable: %v", loginBody)
	}
	if code, _, _ := do(t, ts, "GET", "/v1/admin/overview", admin6, nil, nil); code != 200 {
		t.Fatalf("overview sesudah disable = %d, mau 200", code)
	}
	// Audit semua aksi ada, tanpa secret/kode.
	for _, action := range []string{
		"admin_mfa.enroll_started", "admin_mfa.enabled", "admin_mfa.verified",
		"admin_mfa.verify_failed", "admin_mfa.recovery_codes_regenerated",
		"admin_mfa.disabled",
	} {
		if n := scalarInt(t, `SELECT COUNT(*) FROM audit_log WHERE action=$1`, action); n == 0 {
			t.Errorf("audit %s tidak ada", action)
		}
	}
}

func TestAdminMFALockoutAndReset(t *testing.T) {
	s, ts := reset(t)
	admin := makeAdmin(t, ts)
	secret, _ := enrollMFA(t, s, ts, admin)

	// 10 kode salah -> lockout 15 menit, kode benar pun ditolak.
	admin2, _ := loginAdmin(t, ts)
	for i := 1; i <= 10; i++ {
		code, body, raw := do(t, ts, "POST", "/v1/admin/mfa/verify", admin2,
			map[string]any{"code": "000000"}, nil)
		want := 401
		if i == 10 {
			want = 429
		}
		if code != want {
			t.Fatalf("gagal ke-%d = %d %s, mau %d", i, code, raw, want)
		}
		if i == 10 && errCode(body) != "MFA_LOCKED" {
			t.Fatalf("lockout code = %v, mau MFA_LOCKED", body)
		}
	}
	goodCode, err := platform.TOTPCode(secret, s.now().Add(30*time.Second))
	if err != nil {
		t.Fatal(err)
	}
	code, body, _ := do(t, ts, "POST", "/v1/admin/mfa/verify", admin2,
		map[string]any{"code": goodCode}, nil)
	if code != 429 || errCode(body) != "MFA_LOCKED" {
		t.Fatalf("verify saat lockout = %d %v, mau 429 MFA_LOCKED", code, body)
	}
	// Status melaporkan lockedUntil tanpa secret.
	_, status, raw := do(t, ts, "GET", "/v1/admin/mfa", admin2, nil, nil)
	if status["lockedUntil"] == nil || strings.Contains(raw, secret) {
		t.Fatalf("status lockout salah: %s", raw)
	}
	// Lockout lewat (DB): kode benar diterima lagi.
	if _, err := testPool.Exec(context.Background(), `UPDATE admin_mfa
		SET locked_until=now()-interval '1 minute'`); err != nil {
		t.Fatal(err)
	}
	code, _, raw = do(t, ts, "POST", "/v1/admin/mfa/verify", admin2,
		map[string]any{"code": goodCode}, nil)
	if code != 200 {
		t.Fatalf("verify sesudah lockout lewat = %d %s, mau 200", code, raw)
	}

	// adminctl reset-mfa (store.ResetAdminMFA): MFA hilang, semua
	// sesi dicabut, audit tercatat.
	found, err := store.ResetAdminMFA(context.Background(), testPool, "admin@example.com")
	if err != nil || !found {
		t.Fatalf("ResetAdminMFA = %v %v", found, err)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM admin_mfa`); n != 0 {
		t.Fatalf("admin_mfa sesudah reset = %d, mau 0", n)
	}
	if code, _, _ := do(t, ts, "GET", "/v1/me", admin2, nil, nil); code != 401 {
		t.Fatalf("sesi sesudah reset-mfa = %d, mau 401", code)
	}
	if n := scalarInt(t, `SELECT COUNT(*) FROM audit_log
		WHERE action='admin_mfa.reset'`); n != 1 {
		t.Fatalf("audit reset = %d, mau 1", n)
	}
	admin3, loginBody := loginAdmin(t, ts)
	if loginBody["mfaRequired"] != false {
		t.Fatalf("login sesudah reset: %v", loginBody)
	}
	if code, _, _ := do(t, ts, "GET", "/v1/admin/overview", admin3, nil, nil); code != 200 {
		t.Fatalf("overview sesudah reset = %d, mau 200", code)
	}
	// Reset akun tak dikenal: found=false, bukan error.
	found, err = store.ResetAdminMFA(context.Background(), testPool, "tidak-ada@example.com")
	if err != nil || found {
		t.Fatalf("ResetAdminMFA tak dikenal = %v %v, mau false nil", found, err)
	}
}

func TestAdminMFAPendingExpiry(t *testing.T) {
	s, ts := reset(t)
	admin := makeAdmin(t, ts)
	code, body, raw := do(t, ts, "POST", "/v1/admin/mfa/enroll", admin,
		map[string]any{"password": adminPassword}, nil)
	if code != 200 {
		t.Fatalf("enroll = %d %s", code, raw)
	}
	secret := body["secret"].(string)
	// Pending kedaluwarsa (10 menit): confirm ditolak 422.
	if _, err := testPool.Exec(context.Background(), `UPDATE admin_mfa
		SET pending_expires_at=now()-interval '1 minute'`); err != nil {
		t.Fatal(err)
	}
	totp, err := platform.TOTPCode(secret, s.now())
	if err != nil {
		t.Fatal(err)
	}
	code, _, raw = do(t, ts, "POST", "/v1/admin/mfa/enroll/confirm", admin,
		map[string]any{"code": totp}, nil)
	if code != 422 {
		t.Fatalf("confirm pending kedaluwarsa = %d %s, mau 422", code, raw)
	}
	// Verify saat MFA belum aktif: 422 jujur.
	code, _, _ = do(t, ts, "POST", "/v1/admin/mfa/verify", admin,
		map[string]any{"code": totp}, nil)
	if code != 422 {
		t.Fatalf("verify belum aktif = %d, mau 422", code)
	}
}
