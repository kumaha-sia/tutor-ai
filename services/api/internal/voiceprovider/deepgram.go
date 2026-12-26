package voiceprovider

import (
	"context"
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

// Deepgram Voice Agent adapter (additional realtime_conversation
// provider, added for testing on Deepgram's free credit — Juragan
// 26 Dec 2026; ~$200 ≈ 2,666 minutes at the researched $0.075/min).
// Wire protocol (developers.deepgram.com/docs/voice-agent-message-flow
// and /configure-voice-agent): WebSocket
// wss://agent.deepgram.com/v1/agent/converse, Authorization: Token
// <api key> (Bearer is only for short-lived JWTs). Flow: wait for
// Welcome, send Settings, wait for SettingsApplied, then stream raw
// binary PCM both ways. Settings: audio linear16 in 16 kHz (learner
// frames as-is) / out 24 kHz container none (tutor PCM for mobile),
// listen Flux STT flux-general-en v2, think = managed LLM from the
// admin model field in "<provider>/<model>" form (e.g.
// "open_ai/gpt-4o-mini"; managed providers open_ai/anthropic/google/
// groq, billed through the Deepgram account), speak = Deepgram TTS
// voice from the admin voice field (flux-* = v2, aura-* = v1).
// Events: binary frames are tutor audio, ConversationText carries
// role+content transcripts, UserStartedSpeaking is barge-in,
// AgentAudioDone ends the turn, Error/Warning carry code+description.
// No usage event exists; cost settles from session duration x the
// admin cost_per_minute, like every other provider here.
const DefaultDeepgramAgentURL = "wss://agent.deepgram.com/v1/agent/converse"

type DeepgramAdapter struct {
	Endpoint   string // override for fake provider (dev/test)
	HTTPClient *http.Client
	// SetupTimeout bounds waiting for Welcome/SettingsApplied.
	SetupTimeout time.Duration
}

func NewDeepgram(endpoint string) *DeepgramAdapter {
	return &DeepgramAdapter{
		Endpoint: endpoint,
		HTTPClient: &http.Client{
			Transport: &http.Transport{Proxy: http.ProxyFromEnvironment},
		},
		SetupTimeout: 15 * time.Second,
	}
}

func (a *DeepgramAdapter) ProviderKey() string { return "deepgram_voice_agent" }

// Admin model field: "<managed think provider>/<llm model>".
var deepgramModelRe = regexp.MustCompile(`^(open_ai|anthropic|google|groq)/[A-Za-z0-9][A-Za-z0-9.\-]*$`)

func (a *DeepgramAdapter) ValidModel(model string) bool {
	return deepgramModelRe.MatchString(model)
}

type deepgramSession struct {
	conn   *websocket.Conn
	events chan Event
	done   chan struct{}
	once   sync.Once
	wmu    sync.Mutex
}

func (a *DeepgramAdapter) Open(ctx context.Context, cfg Config, setup Setup) (Session, error) {
	if cfg.APIKey == "" {
		return nil, errors.New("deepgram: api key kosong")
	}
	if !a.ValidModel(cfg.Model) {
		return nil, errors.New("deepgram: model tidak valid (format provider/model)")
	}
	thinkProvider, thinkModel, _ := strings.Cut(cfg.Model, "/")
	voice := cfg.Voice
	if voice == "" {
		voice = "flux-kit-en"
	}
	speakVersion := "v2"
	if strings.HasPrefix(voice, "aura-") {
		speakVersion = "v1"
	}
	endpoint := a.Endpoint
	if endpoint == "" {
		endpoint = DefaultDeepgramAgentURL
	}
	header := http.Header{}
	header.Set("Authorization", "Token "+cfg.APIKey)
	dialCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	conn, resp, err := websocket.Dial(dialCtx, endpoint, &websocket.DialOptions{
		HTTPClient: a.HTTPClient,
		HTTPHeader: header,
	})
	if err != nil {
		if resp != nil {
			return nil, fmt.Errorf("deepgram: handshake ditolak status %d", resp.StatusCode)
		}
		return nil, fmt.Errorf("deepgram: dial gagal: %w", err)
	}
	conn.SetReadLimit(4 << 20)
	s := &deepgramSession{conn: conn, events: make(chan Event, 64), done: make(chan struct{})}
	settings := map[string]any{
		"type":        "Settings",
		"tags":        []string{"lerivo", "testing"},
		"mip_opt_out": true,
		"audio": map[string]any{
			"input":  map[string]any{"encoding": "linear16", "sample_rate": 16000},
			"output": map[string]any{"encoding": "linear16", "sample_rate": 24000, "container": "none"},
		},
		"agent": map[string]any{
			"listen": map[string]any{"provider": map[string]any{
				"type": "deepgram", "model": "flux-general-en", "version": "v2",
			}},
			"think": map[string]any{
				"provider": map[string]any{"type": thinkProvider, "model": thinkModel},
				"prompt":   setup.SystemInstruction,
			},
			"speak": map[string]any{"provider": map[string]any{
				"type": "deepgram", "version": speakVersion, "model": voice,
			}},
		},
	}
	ready := make(chan error, 1)
	go s.readLoop(settings, ready)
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
		return nil, errors.New("deepgram: SettingsApplied tidak datang tepat waktu")
	case <-ctx.Done():
		s.Close()
		return nil, ctx.Err()
	}
	return s, nil
}

func (s *deepgramSession) Events() <-chan Event { return s.events }

func (s *deepgramSession) SendAudio(pcm16k []byte) error {
	s.wmu.Lock()
	defer s.wmu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return s.conn.Write(ctx, websocket.MessageBinary, pcm16k)
}

func (s *deepgramSession) writeJSON(v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return s.conn.Write(ctx, websocket.MessageText, raw)
}

func (s *deepgramSession) Close() error {
	s.once.Do(func() {
		close(s.done)
		s.conn.CloseNow()
	})
	return nil
}

type deepgramMsg struct {
	Type        string `json:"type"`
	Role        string `json:"role"`
	Content     string `json:"content"`
	Code        string `json:"code"`
	Description string `json:"description"`
}

func (s *deepgramSession) emit(ev Event) {
	select {
	case s.events <- ev:
	case <-s.done:
	}
}

// readLoop runs the documented sequence: Welcome -> send Settings ->
// SettingsApplied -> conversation events. Audio must not flow before
// SettingsApplied, which Open enforces by only returning after it.
func (s *deepgramSession) readLoop(settings map[string]any, ready chan<- error) {
	defer close(s.events)
	setupDone := false
	settingsSent := false
	for {
		typ, raw, err := s.conn.Read(context.Background())
		if err != nil {
			select {
			case <-s.done:
				return
			default:
			}
			if !setupDone {
				ready <- errors.New("deepgram: koneksi putus sebelum SettingsApplied")
				return
			}
			s.emit(Event{Kind: EventClosed, Err: errors.New("deepgram: koneksi provider berakhir")})
			return
		}
		if typ == websocket.MessageBinary {
			if setupDone && len(raw) > 0 {
				s.emit(Event{Kind: EventAudio, Audio: raw})
			}
			continue
		}
		var msg deepgramMsg
		if err := json.Unmarshal(raw, &msg); err != nil {
			continue
		}
		switch msg.Type {
		case "Welcome":
			if !settingsSent {
				settingsSent = true
				if err := s.writeJSON(settings); err != nil {
					ready <- fmt.Errorf("deepgram: kirim Settings gagal: %w", err)
					return
				}
			}
		case "SettingsApplied":
			if !setupDone {
				setupDone = true
				ready <- nil
			}
		case "ConversationText":
			if msg.Content == "" {
				continue
			}
			// Whole-turn transcripts: Final so the consumer's
			// append-accumulator stores one segment per turn.
			switch msg.Role {
			case "user":
				s.emit(Event{Kind: EventTranscriptIn, Text: msg.Content, Final: true})
			case "assistant":
				s.emit(Event{Kind: EventTranscriptOut, Text: msg.Content, Final: true})
			}
		case "UserStartedSpeaking":
			s.emit(Event{Kind: EventInterrupted})
		case "AgentAudioDone":
			s.emit(Event{Kind: EventTurnComplete})
		case "Error":
			code := msg.Code
			if code == "" {
				code = "unknown"
			}
			err := fmt.Errorf("deepgram: error provider %s", code)
			if !setupDone {
				ready <- err
				return
			}
			s.emit(Event{Kind: EventError, Err: err})
			return
		case "Warning":
			// Degradation notice only; the session continues.
		}
	}
}
