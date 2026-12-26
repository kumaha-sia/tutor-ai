package voiceprovider

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// OpenAI Realtime adapter (fallback for realtime_conversation).
// Wire protocol (platform.openai.com/docs/guides/realtime): WebSocket
// wss://api.openai.com/v1/realtime?model=<model>, Authorization: Bearer
// key, session.update with audio/pcm 24 kHz in+out, server VAD,
// input transcription model; learner audio via input_audio_buffer.append
// (base64 PCM); tutor audio in response.output_audio.delta, tutor
// transcript in response.output_audio_transcript.delta, learner
// transcript in conversation.item.input_audio_transcription.completed,
// barge-in signalled by input_audio_buffer.speech_started, usage in
// response.done. Learner frames arrive from mobile at 16 kHz and are
// resampled to 24 kHz here; tutor audio is already 24 kHz.
const DefaultOpenAIRealtimeURL = "wss://api.openai.com/v1/realtime"

type OpenAIAdapter struct {
	Endpoint   string // override for fake provider (dev/test)
	HTTPClient *http.Client
	// SetupTimeout bounds waiting for session.created/updated.
	SetupTimeout time.Duration
}

func NewOpenAI(endpoint string) *OpenAIAdapter {
	return &OpenAIAdapter{
		Endpoint: endpoint,
		HTTPClient: &http.Client{
			Transport: &http.Transport{Proxy: http.ProxyFromEnvironment},
		},
		SetupTimeout: 15 * time.Second,
	}
}

func (a *OpenAIAdapter) ProviderKey() string { return "openai_realtime_mini" }

var openAIModelRe = regexp.MustCompile(`^gpt-realtime(-mini)?(-[A-Za-z0-9.\-]+)?$`)

func (a *OpenAIAdapter) ValidModel(model string) bool {
	return openAIModelRe.MatchString(model)
}

type openAISession struct {
	conn   *websocket.Conn
	events chan Event
	done   chan struct{}
	once   sync.Once
	wmu    sync.Mutex
}

func (a *OpenAIAdapter) Open(ctx context.Context, cfg Config, setup Setup) (Session, error) {
	if cfg.APIKey == "" {
		return nil, errors.New("openai: api key kosong")
	}
	if !a.ValidModel(cfg.Model) {
		return nil, errors.New("openai: model tidak valid")
	}
	voice := cfg.Voice
	if voice == "" {
		voice = "marin"
	}
	base := a.Endpoint
	if base == "" {
		base = DefaultOpenAIRealtimeURL
	}
	u, err := url.Parse(base)
	if err != nil {
		return nil, errors.New("openai: endpoint tidak valid")
	}
	q := u.Query()
	q.Set("model", cfg.Model)
	u.RawQuery = q.Encode()
	header := http.Header{}
	header.Set("Authorization", "Bearer "+cfg.APIKey)
	dialCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	conn, resp, err := websocket.Dial(dialCtx, u.String(), &websocket.DialOptions{
		HTTPClient: a.HTTPClient,
		HTTPHeader: header,
	})
	if err != nil {
		if resp != nil {
			return nil, fmt.Errorf("openai: handshake ditolak status %d", resp.StatusCode)
		}
		return nil, fmt.Errorf("openai: dial gagal: %w", err)
	}
	conn.SetReadLimit(4 << 20)
	s := &openAISession{conn: conn, events: make(chan Event, 64), done: make(chan struct{})}
	update := map[string]any{
		"type": "session.update",
		"session": map[string]any{
			"type":         "realtime",
			"model":        cfg.Model,
			"instructions": setup.SystemInstruction,
			"audio": map[string]any{
				"input": map[string]any{
					"format":        map[string]any{"type": "audio/pcm", "rate": 24000},
					"transcription": map[string]any{"model": "gpt-4o-mini-transcribe"},
					"turn_detection": map[string]any{
						"type": "server_vad", "threshold": 0.5,
						"prefix_padding_ms": 300, "silence_duration_ms": 500,
						"create_response": true, "interrupt_response": true,
					},
				},
				"output": map[string]any{
					"format": map[string]any{"type": "audio/pcm", "rate": 24000},
					"voice":  voice,
				},
			},
		},
	}
	if err := s.writeJSON(ctx, update); err != nil {
		conn.CloseNow()
		return nil, fmt.Errorf("openai: kirim session.update gagal: %w", err)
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
		return nil, errors.New("openai: session.updated tidak datang tepat waktu")
	case <-ctx.Done():
		s.Close()
		return nil, ctx.Err()
	}
	return s, nil
}

func (s *openAISession) Events() <-chan Event { return s.events }

func (s *openAISession) SendAudio(pcm16k []byte) error {
	return s.writeJSON(context.Background(), map[string]any{
		"type":  "input_audio_buffer.append",
		"audio": base64.StdEncoding.EncodeToString(resample16to24(pcm16k)),
	})
}

// resample16to24 linearly interpolates PCM s16le 16 kHz -> 24 kHz.
func resample16to24(in []byte) []byte {
	n := len(in) / 2
	if n == 0 {
		return nil
	}
	outN := n * 3 / 2
	out := make([]byte, outN*2)
	sample := func(i int) float64 {
		if i >= n {
			i = n - 1
		}
		return float64(int16(binary.LittleEndian.Uint16(in[i*2:])))
	}
	for i := 0; i < outN; i++ {
		pos := float64(i) * 2.0 / 3.0
		lo := int(math.Floor(pos))
		frac := pos - float64(lo)
		v := sample(lo)*(1-frac) + sample(lo+1)*frac
		binary.LittleEndian.PutUint16(out[i*2:], uint16(int16(v)))
	}
	return out
}

func (s *openAISession) writeJSON(ctx context.Context, v any) error {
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

func (s *openAISession) Close() error {
	s.once.Do(func() {
		close(s.done)
		s.conn.CloseNow()
	})
	return nil
}

type openAIMsg struct {
	Type       string `json:"type"`
	Delta      string `json:"delta"`
	Transcript string `json:"transcript"`
	Response   *struct {
		Status string          `json:"status"`
		Usage  json.RawMessage `json:"usage"`
	} `json:"response"`
	Error *struct {
		Type    string `json:"type"`
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

type openAIUsage struct {
	TotalTokens       int64 `json:"total_tokens"`
	InputTokenDetails *struct {
		AudioTokens int64 `json:"audio_tokens"`
	} `json:"input_token_details"`
	OutputTokenDetails *struct {
		AudioTokens int64 `json:"audio_tokens"`
	} `json:"output_token_details"`
}

func (s *openAISession) emit(ev Event) {
	select {
	case s.events <- ev:
	case <-s.done:
	}
}

func (s *openAISession) readLoop(ready chan<- error) {
	defer close(s.events)
	setupDone := false
	for {
		_, raw, err := s.conn.Read(context.Background())
		if err != nil {
			select {
			case <-s.done:
				return
			default:
			}
			if !setupDone {
				ready <- errors.New("openai: koneksi putus sebelum session.updated")
				return
			}
			s.emit(Event{Kind: EventClosed, Err: errors.New("openai: koneksi provider berakhir")})
			return
		}
		var msg openAIMsg
		if err := json.Unmarshal(raw, &msg); err != nil {
			continue
		}
		switch msg.Type {
		case "session.updated":
			if !setupDone {
				setupDone = true
				ready <- nil
			}
		case "error":
			code := "unknown"
			if msg.Error != nil && msg.Error.Code != "" {
				code = msg.Error.Code
			}
			err := fmt.Errorf("openai: error provider %s", code)
			if !setupDone {
				ready <- err
				return
			}
			// Non-fatal protocol errors (e.g. buffer too small) must not
			// kill a live session; only surface as error event for
			// server-side codes.
			if msg.Error != nil && strings.Contains(msg.Error.Type, "server") {
				s.emit(Event{Kind: EventError, Err: err})
				return
			}
		case "input_audio_buffer.speech_started":
			s.emit(Event{Kind: EventInterrupted})
		case "response.output_audio.delta":
			if pcm, err := base64.StdEncoding.DecodeString(msg.Delta); err == nil && len(pcm) > 0 {
				s.emit(Event{Kind: EventAudio, Audio: pcm})
			}
		case "response.output_audio_transcript.delta":
			if msg.Delta != "" {
				s.emit(Event{Kind: EventTranscriptOut, Text: msg.Delta})
			}
		case "response.output_audio_transcript.done":
			s.emit(Event{Kind: EventTranscriptOut, Final: true})
		case "conversation.item.input_audio_transcription.completed":
			// Only the completed event is surfaced (not .delta) so the
			// consumer's append-accumulator never double-counts text.
			if msg.Transcript != "" {
				s.emit(Event{Kind: EventTranscriptIn, Text: msg.Transcript, Final: true})
			}
		case "response.done":
			if msg.Response != nil && len(msg.Response.Usage) > 0 {
				var u openAIUsage
				if err := json.Unmarshal(msg.Response.Usage, &u); err == nil {
					usage := &Usage{TotalTokens: u.TotalTokens, Raw: msg.Response.Usage}
					if u.InputTokenDetails != nil {
						usage.InputAudioTokens = u.InputTokenDetails.AudioTokens
					}
					if u.OutputTokenDetails != nil {
						usage.OutputAudioTokens = u.OutputTokenDetails.AudioTokens
					}
					s.emit(Event{Kind: EventUsage, Usage: usage})
				}
			}
			s.emit(Event{Kind: EventTurnComplete})
		}
	}
}
