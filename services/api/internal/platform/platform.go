// Package platform holds config, crypto and id helpers shared by all
// domains. It imports no domain package (docs/bmad/03-architecture.md §3).
package platform

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/argon2"
)

// Config is loaded from the environment. Production refuses dev values.
type Config struct {
	Env           string
	Addr          string
	DatabaseURL   string
	JWTKey        ed25519.PrivateKey
	EncryptionKey []byte // 32 bytes, AES-256-GCM master key
	// EncryptionKeyEphemeral is true when the master key was generated
	// per-process (dev without ENCRYPTION_MASTER_KEY). Anything hashed
	// or encrypted with it (auth codes, outbox payloads, provider keys)
	// is unreadable by any other process or after a restart, so
	// cross-process tools (adminctl issue-*-code) must refuse to run.
	EncryptionKeyEphemeral bool
	WebhookSecret          string
	AccessTTL              time.Duration
	RefreshTTL             time.Duration
	ArgonMemoryKiB         uint32
	ArgonIterations        uint32
	ArgonParallel          uint8
	// ReservationTTL is the heartbeat window for a voice reservation.
	ReservationTTL time.Duration
	// CORSAllowedOrigins is the exact-match browser origin allowlist
	// (CORS_ALLOWED_ORIGINS, comma-separated). Outside production,
	// localhost origins are also allowed so the Expo web build can
	// reach the API during development.
	CORSAllowedOrigins []string
	// GeminiAPIKey is a dev-only override (GEMINI_API_KEY): when set it
	// wins over the encrypted provider_configs key so a QA stack can run
	// without writing a key through the admin API. Ignored in production,
	// where the key must come from provider_configs (admin write-only).
	GeminiAPIKey string
	// GeminiLiveWSURL overrides the Gemini Live endpoint (dev/test only,
	// e.g. a fake provider server). Ignored in production so a stray env
	// var can never redirect the provider key.
	GeminiLiveWSURL string
	// GeminiTextBaseURL overrides the Gemini generateContent base URL
	// (dev/test only, e.g. a fake provider). Ignored in production.
	GeminiTextBaseURL string
	// Dev/test endpoint overrides for OpenAI/Azure/Cartesia adapters,
	// same rule as Gemini: ignored in production.
	OpenAIRealtimeWSURL string
	AzureSpeechBaseURL  string
	CartesiaBaseURL     string
	DeepgramAgentWSURL  string
	// MidtransBaseURL overrides Snap/Core base (dev/test fake only,
	// ignored in production so keys never go to a stray host).
	MidtransBaseURL string
	// ExpoPushBaseURL / FCMBaseURL override the push provider bases
	// (dev/test fake only, ignored in production so device tokens and
	// the FCM service-account credential never go to a stray host).
	ExpoPushBaseURL string
	FCMBaseURL      string
	// Email delivery (docs/bmad/20 ADR-2): EMAIL_DELIVERY=smtp plus a
	// complete SMTP_* set enables the stdlib SMTP sender. Anything
	// else means no delivery: outbox rows stay queued and the API
	// never claims an email was sent.
	EmailDelivery string
	SMTPHost      string
	SMTPPort      string
	SMTPUsername  string
	SMTPPassword  string
	SMTPFrom      string
	// VoiceMaxConcurrent caps simultaneous live voice sessions on this
	// instance (VOICE_MAX_CONCURRENT, default 20).
	VoiceMaxConcurrent int
	// TrustedProxies lists IPs/CIDRs (TRUSTED_PROXIES, comma-separated)
	// whose X-Forwarded-For / X-Forwarded-Proto headers may be believed
	// for client-IP rate limiting and stream URL scheme. Empty (the
	// default) trusts nobody: forwarding headers are ignored, so a
	// direct client cannot spoof its IP. Behind a platform proxy
	// (e.g. InstaBox) this must name that proxy, or every user shares
	// one rate-limit bucket.
	TrustedProxies []*net.IPNet
	// CurriculumDir is where authored level files live
	// (CURRICULUM_DIR, content/curriculum/<level>.json). Empty
	// means resolve relative to the working directory
	// (curriculum.ResolveDir); production deploys that ship the
	// content tree elsewhere set it explicitly.
	CurriculumDir string
}

// IsTrustedProxy reports whether ip is a configured trusted proxy.
func (c *Config) IsTrustedProxy(ip net.IP) bool {
	if ip == nil {
		return false
	}
	for _, n := range c.TrustedProxies {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func LoadConfig() (*Config, error) {
	c := &Config{
		Env:             envOr("APP_ENV", "dev"),
		Addr:            envOr("ADDR", ":8080"),
		DatabaseURL:     os.Getenv("DATABASE_URL"),
		WebhookSecret:   os.Getenv("WEBHOOK_SECRET"),
		CurriculumDir:   os.Getenv("CURRICULUM_DIR"),
		AccessTTL:       15 * time.Minute,
		RefreshTTL:      30 * 24 * time.Hour,
		ArgonMemoryKiB:  64 * 1024,
		ArgonIterations: 3,
		ArgonParallel:   2,
		ReservationTTL:  90 * time.Second,
	}
	if v := os.Getenv("RESERVATION_TTL_SECONDS"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 5 {
			return nil, fmt.Errorf("RESERVATION_TTL_SECONDS tidak valid")
		}
		c.ReservationTTL = time.Duration(n) * time.Second
	}
	// Fail-closed environment (audit 47 H8): an unrecognised APP_ENV
	// (typo like "prod") must refuse to start, never silently fall
	// back to dev behaviour (ephemeral keys, env provider overrides,
	// localhost CORS).
	c.Env = strings.ToLower(strings.TrimSpace(c.Env))
	switch c.Env {
	case "dev", "development", "test", "staging", "production":
	default:
		return nil, fmt.Errorf("APP_ENV %q tidak dikenal (harus dev|development|test|staging|production)", c.Env)
	}
	prod := c.Env == "production"
	if os.Getenv("ARGON_FAST") == "1" { // test only
		if prod {
			return nil, errors.New("ARGON_FAST ditolak di production (melemahkan hash password)")
		}
		c.ArgonMemoryKiB, c.ArgonIterations, c.ArgonParallel = 8*1024, 1, 1
	}
	if c.DatabaseURL == "" {
		return nil, errors.New("DATABASE_URL wajib diisi")
	}
	if prod && (strings.Contains(c.DatabaseURL, "dev-only") || strings.Contains(c.DatabaseURL, "sslmode=disable")) {
		return nil, errors.New("production menolak DATABASE_URL dev/placeholder")
	}
	if raw := os.Getenv("JWT_PRIVATE_KEY"); raw != "" {
		seed, err := base64.StdEncoding.DecodeString(raw)
		if err != nil || len(seed) != ed25519.SeedSize {
			return nil, errors.New("JWT_PRIVATE_KEY harus base64 seed Ed25519 32 byte")
		}
		c.JWTKey = ed25519.NewKeyFromSeed(seed)
	} else if prod {
		return nil, errors.New("production wajib JWT_PRIVATE_KEY")
	} else {
		_, key, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			return nil, err
		}
		c.JWTKey = key // ephemeral dev key: tokens die on restart
	}
	if raw := os.Getenv("ENCRYPTION_MASTER_KEY"); raw != "" {
		key, err := base64.StdEncoding.DecodeString(raw)
		if err != nil || len(key) != 32 {
			return nil, errors.New("ENCRYPTION_MASTER_KEY harus base64 32 byte")
		}
		c.EncryptionKey = key
	} else if prod {
		return nil, errors.New("production wajib ENCRYPTION_MASTER_KEY")
	} else {
		c.EncryptionKey = make([]byte, 32)
		if _, err := rand.Read(c.EncryptionKey); err != nil {
			return nil, err
		}
		c.EncryptionKeyEphemeral = true
	}
	if prod && (len(c.WebhookSecret) < 32 || c.WebhookSecret == "dev-only") {
		return nil, errors.New("production wajib WEBHOOK_SECRET non-dev minimal 32 karakter")
	}
	if c.WebhookSecret == "" {
		c.WebhookSecret = "dev-only-webhook-secret"
	}
	for _, origin := range strings.Split(os.Getenv("CORS_ALLOWED_ORIGINS"), ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			c.CORSAllowedOrigins = append(c.CORSAllowedOrigins, origin)
		}
	}
	c.VoiceMaxConcurrent = 20
	if v := os.Getenv("VOICE_MAX_CONCURRENT"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return nil, fmt.Errorf("VOICE_MAX_CONCURRENT tidak valid")
		}
		c.VoiceMaxConcurrent = n
	}
	if !prod {
		c.GeminiAPIKey = os.Getenv("GEMINI_API_KEY")
		c.GeminiLiveWSURL = os.Getenv("GEMINI_LIVE_WS_URL")
		c.GeminiTextBaseURL = os.Getenv("GEMINI_TEXT_BASE_URL")
		c.OpenAIRealtimeWSURL = os.Getenv("OPENAI_REALTIME_WS_URL")
		c.AzureSpeechBaseURL = os.Getenv("AZURE_SPEECH_BASE_URL")
		c.CartesiaBaseURL = os.Getenv("CARTESIA_BASE_URL")
		c.DeepgramAgentWSURL = os.Getenv("DEEPGRAM_AGENT_WS_URL")
		c.MidtransBaseURL = os.Getenv("MIDTRANS_BASE_URL")
		c.ExpoPushBaseURL = os.Getenv("EXPO_PUSH_BASE_URL")
		c.FCMBaseURL = os.Getenv("FCM_BASE_URL")
	}
	for _, entry := range strings.Split(os.Getenv("TRUSTED_PROXIES"), ",") {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		if !strings.Contains(entry, "/") {
			if ip := net.ParseIP(entry); ip != nil {
				bits := 128
				if ip.To4() != nil {
					bits = 32
				}
				entry = fmt.Sprintf("%s/%d", entry, bits)
			}
		}
		_, network, err := net.ParseCIDR(entry)
		if err != nil {
			return nil, fmt.Errorf("TRUSTED_PROXIES entry %q is not an IP or CIDR", entry)
		}
		c.TrustedProxies = append(c.TrustedProxies, network)
	}
	c.EmailDelivery = envOr("EMAIL_DELIVERY", "none")
	c.SMTPHost = os.Getenv("SMTP_HOST")
	c.SMTPPort = envOr("SMTP_PORT", "587")
	c.SMTPUsername = os.Getenv("SMTP_USERNAME")
	c.SMTPPassword = os.Getenv("SMTP_PASSWORD")
	c.SMTPFrom = os.Getenv("SMTP_FROM")
	if c.EmailDelivery == "smtp" {
		if port, err := strconv.Atoi(c.SMTPPort); err != nil || port < 1 || port > 65535 {
			return nil, fmt.Errorf("SMTP_PORT %q tidak valid", c.SMTPPort)
		}
		if c.SMTPFrom != "" && !strings.Contains(c.SMTPFrom, "@") {
			return nil, errors.New("SMTP_FROM harus alamat email")
		}
	}
	return c, nil
}

// --- IDs: UUIDv7 generated by the application ---

func NewUUID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	ms := uint64(time.Now().UnixMilli())
	b[0] = byte(ms >> 40)
	b[1] = byte(ms >> 32)
	b[2] = byte(ms >> 24)
	b[3] = byte(ms >> 16)
	b[4] = byte(ms >> 8)
	b[5] = byte(ms)
	b[6] = (b[6] & 0x0f) | 0x70
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func RandomToken(prefix string) string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return prefix + base64.RawURLEncoding.EncodeToString(b)
}

func HashToken(token string) []byte {
	h := sha256.Sum256([]byte(token))
	return h[:]
}

// --- Passwords: Argon2id, PHC-style encoded ---

func (c *Config) HashPassword(pw string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	h := argon2.IDKey([]byte(pw), salt, c.ArgonIterations, c.ArgonMemoryKiB, c.ArgonParallel, 32)
	return fmt.Sprintf("$argon2id$v=19$m=%d,t=%d,p=%d$%s$%s",
		c.ArgonMemoryKiB, c.ArgonIterations, c.ArgonParallel,
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(h)), nil
}

func VerifyPassword(pw, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false
	}
	var m, t uint32
	var p uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &m, &t, &p); err != nil {
		return false
	}
	salt, err1 := base64.RawStdEncoding.DecodeString(parts[4])
	want, err2 := base64.RawStdEncoding.DecodeString(parts[5])
	if err1 != nil || err2 != nil {
		return false
	}
	got := argon2.IDKey([]byte(pw), salt, t, m, p, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1
}

// --- Access token: JWT EdDSA (stdlib only), 15 minutes ---

type Claims struct {
	Subject   string `json:"sub"`
	SessionID string `json:"sid"`
	Role      string `json:"role"`
	IssuedAt  int64  `json:"iat"`
	ExpiresAt int64  `json:"exp"`
	ID        string `json:"jti"`
}

func b64(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func (c *Config) SignAccess(userID, sessionID, role string, now time.Time) (string, time.Time) {
	exp := now.Add(c.AccessTTL)
	header := b64([]byte(`{"alg":"EdDSA","typ":"JWT","kid":"v1"}`))
	payload, _ := json.Marshal(Claims{userID, sessionID, role, now.Unix(), exp.Unix(), NewUUID()})
	msg := header + "." + b64(payload)
	return msg + "." + b64(ed25519.Sign(c.JWTKey, []byte(msg))), exp
}

func (c *Config) VerifyAccess(token string, now time.Time) (*Claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("token malformed")
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return nil, err
	}
	pub := c.JWTKey.Public().(ed25519.PublicKey)
	if !ed25519.Verify(pub, []byte(parts[0]+"."+parts[1]), sig) {
		return nil, errors.New("signature invalid")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, err
	}
	var cl Claims
	if err := json.Unmarshal(raw, &cl); err != nil {
		return nil, err
	}
	if now.Unix() >= cl.ExpiresAt {
		return nil, errors.New("token expired")
	}
	return &cl, nil
}

// --- Provider API keys: AES-256-GCM envelope, write-only ---

func (c *Config) EncryptSecret(plain string) ([]byte, error) {
	block, err := aes.NewCipher(c.EncryptionKey)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, []byte(plain), nil), nil
}

func (c *Config) DecryptSecret(ct []byte) (string, error) {
	block, err := aes.NewCipher(c.EncryptionKey)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(ct) < gcm.NonceSize() {
		return "", errors.New("ciphertext too short")
	}
	pt, err := gcm.Open(nil, ct[:gcm.NonceSize()], ct[gcm.NonceSize():], nil)
	return string(pt), err
}

func MaskLast4(s string) string {
	if len(s) <= 4 {
		return "••••"
	}
	return "••••" + s[len(s)-4:]
}

// EmailConfigured reports whether real SMTP delivery is configured.
// Partial configuration counts as not configured (honest 503 upstream,
// never a pretend send).
func (c *Config) EmailConfigured() bool {
	return c.EmailDelivery == "smtp" && c.SMTPHost != "" && c.SMTPFrom != "" &&
		c.SMTPUsername != "" && c.SMTPPassword != ""
}

// HashAuthCode HMACs a one-time code with the master key, bound to
// user+kind so a code cannot be replayed across accounts/purposes.
func (c *Config) HashAuthCode(userID, kind, code string) []byte {
	mac := hmac.New(sha256.New, c.EncryptionKey)
	mac.Write([]byte(userID + ":" + kind + ":" + code))
	return mac.Sum(nil)
}

// VerifyWebhookHMAC checks hex HMAC-SHA256 of the raw body.
func VerifyWebhookHMAC(secret string, body []byte, sigHex string) bool {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	want := hex.EncodeToString(mac.Sum(nil))
	return subtle.ConstantTimeCompare([]byte(want), []byte(strings.ToLower(sigHex))) == 1
}

func genKey() (any, ed25519.PrivateKey, error) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	return pub, priv, err
}
