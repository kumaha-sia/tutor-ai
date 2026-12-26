package voiceprovider

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"time"
)

// Cartesia TTS (tts_material). Wire protocol (docs.cartesia.ai):
// POST https://api.cartesia.ai/tts/bytes with Authorization: Bearer
// key and Cartesia-Version header; JSON body {model_id, transcript,
// voice:{mode:"id", id:<voice id>}, language, output_format:
// {container:"raw", encoding:"pcm_s16le", sample_rate:24000}}.
// Response body is raw PCM s16le at the requested rate. cfg.Voice
// holds the Cartesia voice id chosen by admin (required).
const DefaultCartesiaBaseURL = "https://api.cartesia.ai"
const cartesiaVersion = "2026-03-01"

type CartesiaAdapter struct {
	BaseURL    string // override for fake provider (dev/test)
	HTTPClient *http.Client
}

func NewCartesia(baseURL string) *CartesiaAdapter {
	return &CartesiaAdapter{
		BaseURL: baseURL,
		HTTPClient: &http.Client{
			Timeout:   30 * time.Second,
			Transport: &http.Transport{Proxy: http.ProxyFromEnvironment},
		},
	}
}

func (a *CartesiaAdapter) ProviderKey() string { return "cartesia_tts" }

var cartesiaModelRe = regexp.MustCompile(`^sonic(-[A-Za-z0-9.\-]+)?$`)

// ValidModel accepts sonic family ids; the old seed placeholder
// "cartesia-sonic" is refused.
func (a *CartesiaAdapter) ValidModel(model string) bool {
	return cartesiaModelRe.MatchString(model)
}

func (a *CartesiaAdapter) Synthesize(ctx context.Context, cfg Config, text string) ([]byte, error) {
	if cfg.APIKey == "" {
		return nil, errors.New("cartesia: api key kosong")
	}
	if !a.ValidModel(cfg.Model) {
		return nil, errors.New("cartesia: model tidak valid")
	}
	if cfg.Voice == "" {
		return nil, errors.New("cartesia: voice id belum dikonfigurasi admin")
	}
	if text == "" {
		return nil, errors.New("cartesia: teks kosong")
	}
	base := a.BaseURL
	if base == "" {
		base = DefaultCartesiaBaseURL
	}
	payload, _ := json.Marshal(map[string]any{
		"model_id":   cfg.Model,
		"transcript": text,
		"voice":      map[string]any{"mode": "id", "id": cfg.Voice},
		"language":   "en",
		"output_format": map[string]any{
			"container": "raw", "encoding": "pcm_s16le", "sample_rate": 24000,
		},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		base+"/tts/bytes", bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
	req.Header.Set("Cartesia-Version", cartesiaVersion)
	req.Header.Set("Content-Type", "application/json")
	resp, err := a.HTTPClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("cartesia: request gagal: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("cartesia: ditolak status %d", resp.StatusCode)
	}
	if len(body) == 0 || len(body)%2 != 0 {
		return nil, errors.New("cartesia: audio kosong/tidak valid")
	}
	return body, nil
}
