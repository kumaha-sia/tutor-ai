package platform

import (
	"strings"
	"testing"
	"time"
)

// RFC 6238 Appendix B test vectors (SHA1, secret ASCII
// "12345678901234567890" = base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ).
// The RFC lists 8-digit codes; ours are the low 6 digits.
func TestTOTPRFC6238Vectors(t *testing.T) {
	secret := "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
	vectors := []struct {
		unix int64
		want string // 6-digit tail of the RFC 8-digit value
	}{
		{59, "287082"},          // 94287082
		{1111111109, "081804"},  // 07081804
		{1111111111, "050471"},  // 14050471
		{1234567890, "005924"},  // 89005924
		{2000000000, "279037"},  // 69279037
		{20000000000, "353130"}, // 65353130
	}
	for _, v := range vectors {
		at := time.Unix(v.unix, 0).UTC()
		got, err := TOTPCode(secret, at)
		if err != nil {
			t.Fatalf("TOTPCode(%d): %v", v.unix, err)
		}
		if got != v.want {
			t.Errorf("TOTPCode(%d) = %s, mau %s", v.unix, got, v.want)
		}
		counter, ok := VerifyTOTP(secret, v.want, at)
		if !ok || counter != v.unix/30 {
			t.Errorf("VerifyTOTP(%d) = %d,%v mau %d,true", v.unix, counter, ok, v.unix/30)
		}
	}
}

func TestTOTPVerifyWindowAndRejects(t *testing.T) {
	secret, err := GenerateTOTPSecret()
	if err != nil {
		t.Fatal(err)
	}
	if len(secret) != 32 {
		t.Fatalf("secret base32 160-bit harus 32 char, dapat %d", len(secret))
	}
	at := time.Unix(1700000000, 0).UTC()
	code, err := TOTPCode(secret, at)
	if err != nil {
		t.Fatal(err)
	}
	// Jendela ±1 periode diterima (skew jam), counter-nya dilaporkan
	// supaya caller bisa menolak replay.
	if _, ok := VerifyTOTP(secret, code, at.Add(30*time.Second)); !ok {
		t.Error("kode periode sebelumnya harus diterima dalam jendela")
	}
	if _, ok := VerifyTOTP(secret, code, at.Add(-30*time.Second)); !ok {
		t.Error("kode periode berikutnya harus diterima dalam jendela")
	}
	if _, ok := VerifyTOTP(secret, code, at.Add(90*time.Second)); ok {
		t.Error("kode di luar jendela ±1 tidak boleh diterima")
	}
	for _, bad := range []string{"", "12345", "1234567", "abcdef", "12 456"} {
		if _, ok := VerifyTOTP(secret, bad, at); ok {
			t.Errorf("kode %q tidak boleh diterima", bad)
		}
	}
	// Secret dengan padding/spasi/lowercase tetap terbaca.
	if _, ok := VerifyTOTP(strings.ToLower(secret), code, at); !ok {
		t.Error("secret lowercase harus terbaca")
	}
	uri := TOTPAuthURI(secret, "admin@example.com", "LERIVO")
	if !strings.HasPrefix(uri, "otpauth://totp/LERIVO:admin@example.com?") ||
		!strings.Contains(uri, "secret="+secret) ||
		!strings.Contains(uri, "issuer=LERIVO") ||
		!strings.Contains(uri, "digits=6") ||
		!strings.Contains(uri, "period=30") {
		t.Errorf("otpauth URI salah: %s", uri)
	}
}
