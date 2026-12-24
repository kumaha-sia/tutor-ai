package voiceprovider

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// Gemini Live (BidiGenerateContent) adapter. Wire facts proven by the
// spike (evidence: live session with model
// gemini-2.5-flash-native-audio-latest): auth via x-goog-api-key header
// on the WebSocket handshake, setup with responseModalities AUDIO + voice
// + input/output audio transcription, learner audio as realtimeInput PCM
// s16le 16 kHz, tutor audio PCM s16le 24 kHz in modelTurn inlineData,
// transcription chunks and interrupted/turnComplete in serverContent,
// usageMetadata at the top level (prompt cumulative, response per turn).
const DefaultGeminiLiveURL = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"

type GeminiAdapter struct {
	// Endpoint overrides DefaultGeminiLiveURL (fake provider in tests /
	// dev stack). Empty means the real Gemini endpoint.
	Endpoint string
	// HTTPClient carries the dial; the default transport honours
	// HTTPS_PROXY/HTTP_PROXY from the environment.
	HTTPClient *http.Client
	// SetupTimeout bounds waiting for setupComplete after dialing.
	SetupTimeout time.Duration
}

func NewGemini(endpoint string) *GeminiAdapter {
	return &GeminiAdapter{
		Endpoint: endpoint,
		HTTPClient: &http.Client{
			Transport: &http.Transport{Proxy: http.ProxyFromEnvironment},
		},
		SetupTimeout: 15 * time.Second,
	}
}

func (a *GeminiAdapter) ProviderKey() string { return "gemini_live" }

var geminiModelRe = regexp.MustCompile(`^gemini-[A-Za-z0-9][A-Za-z0-9.\-]*$`)

// ValidModel rejects the old placeholder seed ("gemini-live") and empty or
// malformed ids; routing must not open a session on an unproven model.
func (a *GeminiAdapter) ValidModel(model string) bool {
	return model != "gemini-live" && geminiModelRe.MatchString(model)
}

type geminiSession struct {
	conn   *websocket.Conn
	events chan Event
	done   chan struct{}
	once   sync.Once
	wmu    sync.Mutex
}

func (a *GeminiAdapter) Open(ctx context.Context, cfg Config, setup Setup) (Session, error) {
	if cfg.APIKey == "" {
		return nil, errors.New("gemini: api key kosong")
	}
	if !a.ValidModel(cfg.Model) {
		return nil, errors.New("gemini: model tidak valid")
	}
	voice := cfg.Voice
	if voice == "" {
		voice = "Kore"
	}
	url := a.Endpoint
	if url == "" {
		url = DefaultGeminiLiveURL
	}
	header := http.Header{}
	header.Set("x-goog-api-key", cfg.APIKey)
	dialCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	conn, resp, err := websocket.Dial(dialCtx, url, &websocket.DialOptions{
		HTTPClient: a.HTTPClient,
		HTTPHeader: header,
	})
	if err != nil {
		if resp != nil {
			// Status only: never echo a provider body (or the key).
			return nil, fmt.Errorf("gemini: handshake ditolak status %d", resp.StatusCode)
		}
		return nil, fmt.Errorf("gemini: dial gagal: %w", err)
	}
	conn.SetReadLimit(4 << 20)
	s := &geminiSession{conn: conn, events: make(chan Event, 64), done: make(chan struct{})}

	setupMsg := map[string]any{"setup": map[string]any{
		"model": "models/" + cfg.Model,
		"generationConfig": map[string]any{
			"responseModalities": []string{"AUDIO"},
			"speechConfig": map[string]any{"voiceConfig": map[string]any{
				"prebuiltVoiceConfig": map[string]any{"voiceName": voice}}},
		},
		"inputAudioTranscription":  map[string]any{},
		"outputAudioTranscription": map[string]any{},
		"systemInstruction": map[string]any{"parts": []map[string]any{
			{"text": setup.SystemInstruction}}},
	}}
	if err := s.writeJSON(ctx, setupMsg); err != nil {
		conn.CloseNow()
		return nil, fmt.Errorf("gemini: kirim setup gagal: %w", err)
	}
	ready := make(chan error, 1)
	go s.readLoop(ready)
	timeout := a.SetupTimeout
	if timeout <= 0 {
		timeout = 15 * time.Second
	}
	select {
	case err := <-ready:
		if err != nil {
			s.Close()
			return nil, err
		}
	case <-time.After(timeout):
		s.Close()
		return nil, errors.New("gemini: setupComplete tidak datang tepat waktu")
	case <-ctx.Done():
		s.Close()
		return nil, ctx.Err()
	}
	return s, nil
}

func (s *geminiSession) Events() <-chan Event { return s.events }

func (s *geminiSession) SendAudio(pcm16k []byte) error {
	return s.writeJSON(context.Background(), map[string]any{
		"realtimeInput": map[string]any{"audio": map[string]any{
			"data":     base64.StdEncoding.EncodeToString(pcm16k),
			"mimeType": "audio/pcm;rate=16000",
		}},
	})
}

func (s *geminiSession) writeJSON(ctx context.Context, v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	wctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return s.conn.Write(wctx, websocket.MessageText, raw)
}

func (s *geminiSession) Close() error {
	s.once.Do(func() {
		close(s.done)
		// No close handshake: the session is already settled server-side
		// and Close would block up to 5 s waiting for the provider reply.
		s.conn.CloseNow()
	})
	return nil
}

// --- wire parsing ---

type geminiMsg struct {
	SetupComplete json.RawMessage `json:"setupComplete"`
	ServerContent *struct {
		ModelTurn *struct {
			Parts []struct {
				InlineData *struct {
					Data     string `json:"data"`
					MimeType string `json:"mimeType"`
				} `json:"inlineData"`
				Text string `json:"text"`
			} `json:"parts"`
		} `json:"modelTurn"`
		InputTranscription *struct {
			Text     string `json:"text"`
			Finished bool   `json:"finished"`
		} `json:"inputTranscription"`
		OutputTranscription *struct {
			Text     string `json:"text"`
			Finished bool   `json:"finished"`
		} `json:"outputTranscription"`
		Interrupted  bool `json:"interrupted"`
		TurnComplete bool `json:"turnComplete"`
	} `json:"serverContent"`
	UsageMetadata json.RawMessage `json:"usageMetadata"`
	Error         *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
		Status  string `json:"status"`
	} `json:"error"`
	GoAway json.RawMessage `json:"goAway"`
}

type geminiUsage struct {
	PromptTokenCount    int64 `json:"promptTokenCount"`
	ResponseTokenCount  int64 `json:"responseTokenCount"`
	TotalTokenCount     int64 `json:"totalTokenCount"`
	PromptTokensDetails []struct {
		Modality   string `json:"modality"`
		TokenCount int64  `json:"tokenCount"`
	} `json:"promptTokensDetails"`
	ResponseTokensDetails []struct {
		Modality   string `json:"modality"`
		TokenCount int64  `json:"tokenCount"`
	} `json:"responseTokensDetails"`
}

func (s *geminiSession) emit(ev Event) {
	select {
	case s.events <- ev:
	case <-s.done:
	}
}

func (s *geminiSession) readLoop(ready chan<- error) {
	defer close(s.events)
	setupDone := false
	for {
		_, raw, err := s.conn.Read(context.Background())
		if err != nil {
			select {
			case <-s.done:
				return // we closed it ourselves
			default:
			}
			if !setupDone {
				ready <- fmt.Errorf("gemini: koneksi putus sebelum setupComplete")
				return
			}
			s.emit(Event{Kind: EventClosed, Err: errors.New("gemini: koneksi provider berakhir")})
			return
		}
		var msg geminiMsg
		if err := json.Unmarshal(raw, &msg); err != nil {
			continue // unknown/garbled frame: ignore, don't kill the session
		}
		if msg.SetupComplete != nil && !setupDone {
			setupDone = true
			ready <- nil
			continue
		}
		if msg.Error != nil {
			err := fmt.Errorf("gemini: error provider %s (%d)", msg.Error.Status, msg.Error.Code)
			if !setupDone {
				ready <- err
				return
			}
			s.emit(Event{Kind: EventError, Err: err})
			return
		}
		if sc := msg.ServerContent; sc != nil {
			if sc.InputTranscription != nil && sc.InputTranscription.Text != "" {
				s.emit(Event{Kind: EventTranscriptIn, Text: sc.InputTranscription.Text,
					Final: sc.InputTranscription.Finished})
			}
			if sc.OutputTranscription != nil && sc.OutputTranscription.Text != "" {
				s.emit(Event{Kind: EventTranscriptOut, Text: sc.OutputTranscription.Text,
					Final: sc.OutputTranscription.Finished})
			}
			if sc.ModelTurn != nil {
				for _, part := range sc.ModelTurn.Parts {
					if part.InlineData != nil && part.InlineData.Data != "" {
						if pcm, err := base64.StdEncoding.DecodeString(part.InlineData.Data); err == nil && len(pcm) > 0 {
							s.emit(Event{Kind: EventAudio, Audio: pcm})
						}
					}
				}
			}
			if sc.Interrupted {
				s.emit(Event{Kind: EventInterrupted})
			}
			if sc.TurnComplete {
				s.emit(Event{Kind: EventTurnComplete})
			}
		}
		if len(msg.UsageMetadata) > 0 {
			var u geminiUsage
			if err := json.Unmarshal(msg.UsageMetadata, &u); err == nil {
				usage := &Usage{TotalTokens: u.TotalTokenCount, Raw: msg.UsageMetadata}
				for _, d := range u.PromptTokensDetails {
					if strings.EqualFold(d.Modality, "AUDIO") {
						usage.InputAudioTokens += d.TokenCount
					}
				}
				for _, d := range u.ResponseTokensDetails {
					if strings.EqualFold(d.Modality, "AUDIO") {
						usage.OutputAudioTokens += d.TokenCount
					}
				}
				s.emit(Event{Kind: EventUsage, Usage: usage})
			}
		}
		if len(msg.GoAway) > 0 {
			s.emit(Event{Kind: EventClosed, Err: errors.New("gemini: provider meminta sesi ditutup (goAway)")})
			return
		}
	}
}
