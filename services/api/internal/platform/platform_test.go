package platform

import (
	"strings"
	"testing"
	"time"
)

func testCfg() *Config {
	c := &Config{AccessTTL: 15 * time.Minute, ArgonMemoryKiB: 8 * 1024,
		ArgonIterations: 1, ArgonParallel: 1, EncryptionKey: make([]byte, 32)}
	_, key, _ := genKey()
	c.JWTKey = key
	return c
}

func TestPasswordArgon2id(t *testing.T) {
	c := testCfg()
	h, err := c.HashPassword("kata-sandi-kuat-1")
	if err != nil || !strings.HasPrefix(h, "$argon2id$") {
		t.Fatalf("hash: %s %v", h, err)
	}
	if !VerifyPassword("kata-sandi-kuat-1", h) || VerifyPassword("salah", h) {
		t.Fatal("verify password salah")
	}
}

func TestAccessTokenExpiry(t *testing.T) {
	c := testCfg()
	now := time.Now()
	tok, _ := c.SignAccess("u1", "s1", "learner", now)
	cl, err := c.VerifyAccess(tok, now.Add(time.Minute))
	if err != nil || cl.Subject != "u1" {
		t.Fatalf("verify: %v %+v", err, cl)
	}
	if _, err := c.VerifyAccess(tok, now.Add(16*time.Minute)); err == nil {
		t.Fatal("token kedaluwarsa harus ditolak")
	}
	if _, err := c.VerifyAccess(tok+"x", now); err == nil {
		t.Fatal("token rusak harus ditolak")
	}
}

func TestEncryptSecretRoundtrip(t *testing.T) {
	c := testCfg()
	ct, err := c.EncryptSecret("sk-rahasia-1234")
	if err != nil || strings.Contains(string(ct), "sk-rahasia") {
		t.Fatalf("ciphertext bocor: %v", err)
	}
	pt, err := c.DecryptSecret(ct)
	if err != nil || pt != "sk-rahasia-1234" {
		t.Fatalf("roundtrip: %s %v", pt, err)
	}
	if MaskLast4("sk-rahasia-1234") != "••••1234" {
		t.Fatal("mask salah")
	}
}

// QA 23 regression: a dev config without ENCRYPTION_MASTER_KEY must be
// marked ephemeral so adminctl can refuse to issue auth codes whose
// hash the API process could never verify.
func TestEncryptionKeyEphemeralFlag(t *testing.T) {
	t.Setenv("APP_ENV", "dev")
	t.Setenv("DATABASE_URL", "postgres://x@localhost/db?sslmode=disable")
	t.Setenv("ENCRYPTION_MASTER_KEY", "")
	c, err := LoadConfig()
	if err != nil {
		t.Fatal(err)
	}
	if !c.EncryptionKeyEphemeral {
		t.Fatal("tanpa ENCRYPTION_MASTER_KEY harus ephemeral")
	}
	t.Setenv("ENCRYPTION_MASTER_KEY", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
	c, err = LoadConfig()
	if err != nil {
		t.Fatal(err)
	}
	if c.EncryptionKeyEphemeral {
		t.Fatal("dengan ENCRYPTION_MASTER_KEY tidak boleh ephemeral")
	}
}

func TestProductionConfigGuards(t *testing.T) {
	t.Setenv("APP_ENV", "production")
	t.Setenv("DATABASE_URL", "postgres://x@localhost/db?sslmode=disable")
	if _, err := LoadConfig(); err == nil {
		t.Fatal("production harus menolak DATABASE_URL dev")
	}
}

// Audit 47 H8: unknown APP_ENV and ARGON_FAST in production fail
// closed instead of silently running in dev mode.
func TestLoadConfigFailClosed(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://x@localhost/db")
	t.Setenv("APP_ENV", "prod")
	if _, err := LoadConfig(); err == nil {
		t.Fatal("APP_ENV=prod (typo) harus ditolak")
	}
	t.Setenv("APP_ENV", "production")
	t.Setenv("ARGON_FAST", "1")
	if _, err := LoadConfig(); err == nil {
		t.Fatal("ARGON_FAST di production harus ditolak")
	}
	t.Setenv("ARGON_FAST", "")
	t.Setenv("WEBHOOK_SECRET", "pendek")
	if _, err := LoadConfig(); err == nil {
		t.Fatal("WEBHOOK_SECRET pendek di production harus ditolak")
	}
}
