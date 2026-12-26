package httpapi

// Adapter provider push (docs/bmad/63-64): Expo Push untuk token
// ExponentPushToken[...], FCM HTTP v1 untuk token native. Keduanya
// di belakang interface pushSender di Server supaya tes bisa inject
// fake setia protokol; implementasi nyata di file ini membaca base
// URL dari config (override env hanya non-production, lihat
// platform.LoadConfig) dan kredensial dari provider_configs
// terenkripsi admin — tidak ada key/token di log atau error.

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

const (
	pushCapability    = "push_notifications"
	expoProviderKey   = "expo_push"
	fcmProviderKey    = "fcm"
	fcmModelSeed      = "firebase-project" // placeholder: belum konfigurasi
	expoPushBase      = "https://exp.host"
	fcmBase           = "https://fcm.googleapis.com"
	fcmDefaultToken   = "https://oauth2.googleapis.com/token"
	fcmMessagingScope = "https://www.googleapis.com/auth/firebase.messaging"
)

// pushProviderConfig adalah konfigurasi satu baris provider_configs
// capability push_notifications yang sudah didekripsi server-side.
// APIKey: Expo access token (opsional) atau FCM service-account JSON.
type pushProviderConfig struct {
	ProviderKey string
	Model       string // expo: label; fcm: Firebase project id
	APIKey      string
	Enabled     bool
	HasKey      bool
	CostMicro   int64
	BudgetMicro int64
}

// pushProviderReady adalah logika ready jujur untuk admin list dan
// worker: expo cukup enabled (key opsional); fcm wajib enabled +
// service-account key + model project id bukan placeholder seed.
func pushProviderReady(key string, enabled, hasKey bool, model string) bool {
	switch key {
	case expoProviderKey:
		return enabled
	case fcmProviderKey:
		return enabled && hasKey && model != "" && model != fcmModelSeed
	}
	return false
}

func (c pushProviderConfig) ready() bool {
	return pushProviderReady(c.ProviderKey, c.Enabled, c.HasKey, c.Model)
}

// deviceProviderKey memetakan provider perangkat ke provider_key config.
func deviceProviderKey(deviceProvider string) string {
	if deviceProvider == "fcm" {
		return fcmProviderKey
	}
	return expoProviderKey
}

type pushMessage struct {
	Token          string
	Title          string
	Body           string
	Kind           string
	NotificationID string
	// DeepLink wajib ada di data payload (H1): klien hanya menavigasi
	// tap notifikasi untuk deep link allowlist.
	DeepLink string
}

// pushData adalah data payload bersama Expo/FCM: kind +
// notificationId + deepLink (kontrak mobile pushCore.ts).
func pushData(msg pushMessage) map[string]string {
	deepLink := msg.DeepLink
	if deepLink == "" {
		deepLink = deepLinkForKind(msg.Kind)
	}
	return map[string]string{
		"kind": msg.Kind, "notificationId": msg.NotificationID,
		"deepLink": deepLink,
	}
}

func expoPushPayload(msg pushMessage) []map[string]any {
	return []map[string]any{{
		"to": msg.Token, "title": msg.Title, "body": msg.Body, "sound": "default",
		"data": pushData(msg),
	}}
}

func fcmPushPayload(msg pushMessage) map[string]any {
	return map[string]any{"message": map[string]any{
		"token":        msg.Token,
		"notification": map[string]string{"title": msg.Title, "body": msg.Body},
		"data":         pushData(msg),
		"android":      map[string]any{"priority": "high"},
		"apns": map[string]any{"payload": map[string]any{
			"aps": map[string]any{"sound": "default"}}},
	}}
}

// pushSendError mengklasifikasikan kegagalan kirim: invalid = token
// mati (perangkat dinonaktifkan), retryable = coba lagi dengan
// backoff, selain itu terminal failed. Pesan error tidak pernah
// memuat token/kredensial.
type pushSendError struct {
	invalid   bool
	retryable bool
	msg       string
}

func (e *pushSendError) Error() string { return e.msg }

type pushReceipt struct {
	Done    bool // receipt final sudah ada
	Invalid bool // token mati menurut receipt
	Detail  string
}

// pushSender adalah seam provider push. Send mengembalikan ticket id
// provider (Expo ticket / FCM message name). Receipt hanya bermakna
// untuk Expo; FCM tidak punya receipt API (Done selalu true).
type pushSender interface {
	Send(ctx context.Context, cfg pushProviderConfig, msg pushMessage) (string, error)
	Receipt(ctx context.Context, cfg pushProviderConfig, ticketID string) (pushReceipt, error)
}

// httpPushSender adalah implementasi nyata Expo + FCM HTTP v1.
type httpPushSender struct {
	cfg    *platform.Config
	client *http.Client
	now    func() time.Time

	mu        sync.Mutex
	fcmTokens map[string]fcmAccessToken
}

type fcmAccessToken struct {
	token   string
	expires time.Time
}

func newHTTPPushSender(cfg *platform.Config, now func() time.Time) *httpPushSender {
	return &httpPushSender{
		cfg: cfg, now: now,
		client:    &http.Client{Timeout: 15 * time.Second},
		fcmTokens: map[string]fcmAccessToken{},
	}
}

func (h *httpPushSender) Send(ctx context.Context, cfg pushProviderConfig, msg pushMessage) (string, error) {
	switch cfg.ProviderKey {
	case expoProviderKey:
		return h.sendExpo(ctx, cfg, msg)
	case fcmProviderKey:
		return h.sendFCM(ctx, cfg, msg)
	}
	return "", &pushSendError{msg: "unknown push provider " + cfg.ProviderKey}
}

func (h *httpPushSender) Receipt(ctx context.Context, cfg pushProviderConfig, ticketID string) (pushReceipt, error) {
	if cfg.ProviderKey != expoProviderKey {
		return pushReceipt{Done: true, Detail: "no receipt API"}, nil
	}
	return h.expoReceipt(ctx, cfg, ticketID)
}

func (h *httpPushSender) expoBase() string {
	if h.cfg.ExpoPushBaseURL != "" {
		return strings.TrimRight(h.cfg.ExpoPushBaseURL, "/")
	}
	return expoPushBase
}

func (h *httpPushSender) fcmBaseURL() string {
	if h.cfg.FCMBaseURL != "" {
		return strings.TrimRight(h.cfg.FCMBaseURL, "/")
	}
	return fcmBase
}

// --- Expo Push ---

type expoTicket struct {
	Status  string `json:"status"`
	ID      string `json:"id"`
	Message string `json:"message"`
	Details struct {
		Error string `json:"error"`
	} `json:"details"`
}

func (h *httpPushSender) expoRequest(ctx context.Context, cfg pushProviderConfig, path string, payload any) ([]byte, int, error) {
	raw, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, h.expoBase()+path, bytes.NewReader(raw))
	if err != nil {
		return nil, 0, &pushSendError{msg: "expo request build failed"}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	if cfg.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
	}
	resp, err := h.client.Do(req)
	if err != nil {
		return nil, 0, &pushSendError{retryable: true, msg: "expo unreachable"}
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return body, resp.StatusCode, nil
}

func (h *httpPushSender) sendExpo(ctx context.Context, cfg pushProviderConfig, msg pushMessage) (string, error) {
	payload := expoPushPayload(msg)
	body, status, err := h.expoRequest(ctx, cfg, "/--/api/v2/push/send", payload)
	if err != nil {
		return "", err
	}
	if status == http.StatusTooManyRequests || status >= 500 {
		return "", &pushSendError{retryable: true, msg: fmt.Sprintf("expo http %d", status)}
	}
	var out struct {
		Data   []expoTicket `json:"data"`
		Errors []struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(body, &out); err != nil || len(out.Data) == 0 {
		if len(out.Errors) > 0 {
			return "", &pushSendError{msg: "expo error " + out.Errors[0].Code}
		}
		return "", &pushSendError{retryable: status >= 400, msg: fmt.Sprintf("expo http %d unreadable response", status)}
	}
	ticket := out.Data[0]
	if ticket.Status == "ok" {
		return ticket.ID, nil
	}
	switch ticket.Details.Error {
	case "DeviceNotRegistered":
		return "", &pushSendError{invalid: true, msg: "expo DeviceNotRegistered"}
	case "MessageRateExceeded":
		return "", &pushSendError{retryable: true, msg: "expo MessageRateExceeded"}
	default:
		code := ticket.Details.Error
		if code == "" {
			code = "unknown"
		}
		return "", &pushSendError{msg: "expo ticket error " + code}
	}
}

func (h *httpPushSender) expoReceipt(ctx context.Context, cfg pushProviderConfig, ticketID string) (pushReceipt, error) {
	body, status, err := h.expoRequest(ctx, cfg, "/--/api/v2/push/getReceipts",
		map[string]any{"ids": []string{ticketID}})
	if err != nil {
		return pushReceipt{}, err
	}
	if status == http.StatusTooManyRequests || status >= 500 {
		return pushReceipt{}, &pushSendError{retryable: true, msg: fmt.Sprintf("expo receipts http %d", status)}
	}
	var out struct {
		Data map[string]expoTicket `json:"data"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return pushReceipt{}, &pushSendError{retryable: true, msg: "expo receipts unreadable response"}
	}
	receipt, ok := out.Data[ticketID]
	if !ok {
		return pushReceipt{Done: false, Detail: "receipt not available yet"}, nil
	}
	if receipt.Status == "ok" {
		return pushReceipt{Done: true, Detail: "ok"}, nil
	}
	if receipt.Details.Error == "DeviceNotRegistered" {
		return pushReceipt{Done: true, Invalid: true, Detail: "DeviceNotRegistered"}, nil
	}
	code := receipt.Details.Error
	if code == "" {
		code = "unknown"
	}
	return pushReceipt{Done: true, Detail: code}, nil
}

// --- FCM HTTP v1 ---

type fcmServiceAccount struct {
	ClientEmail string `json:"client_email"`
	PrivateKey  string `json:"private_key"`
	TokenURI    string `json:"token_uri"`
	ProjectID   string `json:"project_id"`
}

// parseFCMServiceAccount memvalidasi JSON service account yang
// dimasukkan admin sebagai api key provider fcm.
func parseFCMServiceAccount(raw string) (*fcmServiceAccount, error) {
	var sa fcmServiceAccount
	if err := json.Unmarshal([]byte(raw), &sa); err != nil {
		return nil, fmt.Errorf("service account JSON tidak valid")
	}
	if sa.ClientEmail == "" || sa.PrivateKey == "" {
		return nil, fmt.Errorf("service account JSON wajib client_email + private_key")
	}
	if _, err := parseRSAPrivateKey(sa.PrivateKey); err != nil {
		return nil, fmt.Errorf("private_key service account tidak valid")
	}
	if sa.TokenURI == "" {
		sa.TokenURI = fcmDefaultToken
	}
	return &sa, nil
}

func parseRSAPrivateKey(pemText string) (*rsa.PrivateKey, error) {
	block, _ := pem.Decode([]byte(pemText))
	if block == nil {
		return nil, fmt.Errorf("pem tidak valid")
	}
	if key, err := x509.ParsePKCS8PrivateKey(block.Bytes); err == nil {
		rsaKey, ok := key.(*rsa.PrivateKey)
		if !ok {
			return nil, fmt.Errorf("bukan kunci RSA")
		}
		return rsaKey, nil
	}
	return x509.ParsePKCS1PrivateKey(block.Bytes)
}

// fcmAccessToken menukar JWT RS256 service account ke OAuth access
// token (scope firebase.messaging), di-cache sampai dekat kedaluwarsa.
func (h *httpPushSender) fcmAccessToken(ctx context.Context, sa *fcmServiceAccount) (string, error) {
	// token_uri datang dari JSON yang dimasukkan admin; di production
	// wajib https supaya assertion tidak pergi ke host sembarangan.
	if h.cfg.Env == "production" && !strings.HasPrefix(sa.TokenURI, "https://") {
		return "", &pushSendError{msg: "fcm token_uri must be https in production"}
	}
	cacheKey := sa.ClientEmail + "|" + sa.TokenURI
	h.mu.Lock()
	if cached, ok := h.fcmTokens[cacheKey]; ok && h.now().Before(cached.expires.Add(-60*time.Second)) {
		h.mu.Unlock()
		return cached.token, nil
	}
	h.mu.Unlock()

	key, err := parseRSAPrivateKey(sa.PrivateKey)
	if err != nil {
		return "", &pushSendError{msg: "fcm service account key invalid"}
	}
	now := h.now()
	header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256","typ":"JWT"}`))
	claimsRaw, _ := json.Marshal(map[string]any{
		"iss": sa.ClientEmail, "scope": fcmMessagingScope, "aud": sa.TokenURI,
		"iat": now.Unix(), "exp": now.Add(time.Hour).Unix(),
	})
	signingInput := header + "." + base64.RawURLEncoding.EncodeToString(claimsRaw)
	digest := sha256.Sum256([]byte(signingInput))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
	if err != nil {
		return "", &pushSendError{msg: "fcm jwt signing failed"}
	}
	assertion := signingInput + "." + base64.RawURLEncoding.EncodeToString(sig)

	form := url.Values{
		"grant_type": {"urn:ietf:params:oauth:grant-type:jwt-bearer"},
		"assertion":  {assertion},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, sa.TokenURI,
		strings.NewReader(form.Encode()))
	if err != nil {
		return "", &pushSendError{msg: "fcm token request build failed"}
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := h.client.Do(req)
	if err != nil {
		return "", &pushSendError{retryable: true, msg: "fcm token endpoint unreachable"}
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
		return "", &pushSendError{retryable: true, msg: fmt.Sprintf("fcm token http %d", resp.StatusCode)}
	}
	var tok struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int    `json:"expires_in"`
	}
	if resp.StatusCode != http.StatusOK || json.Unmarshal(body, &tok) != nil || tok.AccessToken == "" {
		return "", &pushSendError{msg: fmt.Sprintf("fcm token http %d", resp.StatusCode)}
	}
	ttl := time.Duration(tok.ExpiresIn) * time.Second
	if ttl <= 0 {
		ttl = time.Hour
	}
	h.mu.Lock()
	h.fcmTokens[cacheKey] = fcmAccessToken{token: tok.AccessToken, expires: now.Add(ttl)}
	h.mu.Unlock()
	return tok.AccessToken, nil
}

func (h *httpPushSender) sendFCM(ctx context.Context, cfg pushProviderConfig, msg pushMessage) (string, error) {
	sa, err := parseFCMServiceAccount(cfg.APIKey)
	if err != nil {
		return "", &pushSendError{msg: "fcm service account not configured correctly"}
	}
	if sa.ProjectID != "" && cfg.Model != "" && sa.ProjectID != cfg.Model {
		return "", &pushSendError{msg: "fcm model (project id) does not match service account project_id"}
	}
	accessToken, err := h.fcmAccessToken(ctx, sa)
	if err != nil {
		return "", err
	}
	payload := fcmPushPayload(msg)
	raw, _ := json.Marshal(payload)
	endpoint := h.fcmBaseURL() + "/v1/projects/" + url.PathEscape(cfg.Model) + "/messages:send"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(raw))
	if err != nil {
		return "", &pushSendError{msg: "fcm request build failed"}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+accessToken)
	resp, err := h.client.Do(req)
	if err != nil {
		return "", &pushSendError{retryable: true, msg: "fcm unreachable"}
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode == http.StatusOK {
		var out struct {
			Name string `json:"name"`
		}
		_ = json.Unmarshal(body, &out)
		return out.Name, nil
	}
	var out struct {
		Error struct {
			Status  string `json:"status"`
			Message string `json:"message"`
			Details []struct {
				ErrorCode string `json:"errorCode"`
			} `json:"details"`
		} `json:"error"`
	}
	_ = json.Unmarshal(body, &out)
	code := out.Error.Status
	for _, d := range out.Error.Details {
		if d.ErrorCode != "" {
			code = d.ErrorCode
		}
	}
	switch {
	case code == "UNREGISTERED":
		return "", &pushSendError{invalid: true, msg: "fcm UNREGISTERED"}
	case code == "INVALID_ARGUMENT" && strings.Contains(strings.ToLower(out.Error.Message), "registration token"):
		return "", &pushSendError{invalid: true, msg: "fcm invalid registration token"}
	case resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 ||
		code == "QUOTA_EXCEEDED" || code == "UNAVAILABLE" || code == "INTERNAL":
		return "", &pushSendError{retryable: true, msg: fmt.Sprintf("fcm http %d %s", resp.StatusCode, code)}
	default:
		if code == "" {
			code = "unknown"
		}
		return "", &pushSendError{msg: fmt.Sprintf("fcm http %d %s", resp.StatusCode, code)}
	}
}
