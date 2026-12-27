package platform

// TOTP (RFC 6238) untuk MFA admin: HMAC-SHA1, periode 30 detik,
// 6 digit, secret base32 160-bit. Stdlib saja, seperti sisa
// platform. Verifikasi menerima jendela ±1 periode (clock skew)
// dan mengembalikan counter yang cocok supaya caller menegakkan
// anti-replay (counter harus > last_counter tersimpan).

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"net/url"
	"strings"
	"time"
)

const (
	totpPeriodSeconds = 30
	totpDigits        = 6
)

// GenerateTOTPSecret returns a fresh 160-bit secret, base32 without
// padding (the form authenticator apps accept).
func GenerateTOTPSecret() (string, error) {
	b := make([]byte, 20)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(b), nil
}

func decodeTOTPSecret(secret string) ([]byte, error) {
	s := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(secret), " ", ""))
	s = strings.TrimRight(s, "=")
	if pad := len(s) % 8; pad != 0 {
		s += strings.Repeat("=", 8-pad)
	}
	return base32.StdEncoding.DecodeString(s)
}

// hotp is RFC 4226 HOTP with dynamic truncation.
func hotp(key []byte, counter uint64, digits int) string {
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], counter)
	mac := hmac.New(sha1.New, key)
	mac.Write(msg[:])
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 0x0f
	value := (uint32(sum[offset])&0x7f)<<24 |
		uint32(sum[offset+1])<<16 |
		uint32(sum[offset+2])<<8 |
		uint32(sum[offset+3])
	mod := uint32(1)
	for i := 0; i < digits; i++ {
		mod *= 10
	}
	return fmt.Sprintf("%0*d", digits, value%mod)
}

// TOTPCode returns the 6-digit code for secret at time at.
func TOTPCode(secret string, at time.Time) (string, error) {
	key, err := decodeTOTPSecret(secret)
	if err != nil {
		return "", err
	}
	return hotp(key, uint64(at.Unix()/totpPeriodSeconds), totpDigits), nil
}

// VerifyTOTP checks code against the ±1 period window around at.
// On success it returns the matched counter; the caller must reject
// counters <= the last accepted one (replay of the same code inside
// its validity window).
func VerifyTOTP(secret, code string, at time.Time) (counter int64, ok bool) {
	code = strings.TrimSpace(code)
	if len(code) != totpDigits {
		return 0, false
	}
	for _, c := range code {
		if c < '0' || c > '9' {
			return 0, false
		}
	}
	key, err := decodeTOTPSecret(secret)
	if err != nil {
		return 0, false
	}
	current := at.Unix() / totpPeriodSeconds
	for _, delta := range []int64{0, -1, 1} {
		candidate := current + delta
		if candidate < 0 {
			continue
		}
		want := hotp(key, uint64(candidate), totpDigits)
		if hmac.Equal([]byte(want), []byte(code)) {
			return candidate, true
		}
	}
	return 0, false
}

// TOTPAuthURI builds the otpauth:// URI authenticator apps scan.
// The secret rides in the URI, so the URI is shown exactly once at
// enroll time and never logged or audited.
func TOTPAuthURI(secret, account, issuer string) string {
	q := url.Values{}
	q.Set("secret", secret)
	q.Set("issuer", issuer)
	q.Set("algorithm", "SHA1")
	q.Set("digits", fmt.Sprint(totpDigits))
	q.Set("period", fmt.Sprint(totpPeriodSeconds))
	label := url.PathEscape(issuer) + ":" + url.PathEscape(account)
	return "otpauth://totp/" + label + "?" + q.Encode()
}
