// Package fakegemini is a TEST HARNESS ONLY: a fake Gemini Live
// (BidiGenerateContent) WebSocket server speaking the proven wire shape,
// so adapter/session tests and the local dev stack can run without a real
// API key or cost. It is never imported by cmd/api and must never be
// presented as a real provider (docs/bmad/08 §3.9).
package fakegemini

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

type Mode string

const (
	ModeNormal    Mode = "normal"     // setupComplete, then reply per audio frame batch
	ModeFailSetup Mode = "fail_setup" // close before setupComplete (provider failure)
	ModeInterrupt Mode = "interrupt"  // reply, then interrupted (barge-in)
	ModeSilent    Mode = "silent"     // setupComplete, never replies
)

type Server struct {
	Mode Mode
	// ReplyEvery: send one tutor reply after this many learner audio
	// frames (default 1). InputText/OutputText are the transcript chunks.
	ReplyEvery int
	InputText  string
	OutputText string

	mu          sync.Mutex
	APIKey      string
	SetupRaw    json.RawMessage
	AudioFrames int
	Connections int
}

func New(mode Mode) *Server {
	return &Server{Mode: mode, ReplyEvery: 1,
		InputText: "Hello tutor, I want to practice.", OutputText: "Hello! Let's practice speaking."}
}

func (s *Server) Snapshot() (apiKey string, setup json.RawMessage, audioFrames, connections int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.APIKey, s.SetupRaw, s.AudioFrames, s.Connections
}

func (s *Server) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		s.APIKey = r.Header.Get("x-goog-api-key")
		s.Connections++
		s.mu.Unlock()
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
		if err != nil {
			return
		}
		defer conn.CloseNow()
		conn.SetReadLimit(4 << 20)
		ctx := r.Context()
		// First frame must be setup.
		_, raw, err := conn.Read(ctx)
		if err != nil {
			return
		}
		s.mu.Lock()
		s.SetupRaw = append(json.RawMessage(nil), raw...)
		s.mu.Unlock()
		if s.Mode == ModeFailSetup {
			conn.Close(websocket.StatusInternalError, "fake setup failure")
			return
		}
		if !write(ctx, conn, map[string]any{"setupComplete": map[string]any{}}) {
			return
		}
		frames := 0
		for {
			_, raw, err := conn.Read(ctx)
			if err != nil {
				return
			}
			var msg struct {
				RealtimeInput *struct {
					Audio *struct {
						Data     string `json:"data"`
						MimeType string `json:"mimeType"`
					} `json:"audio"`
				} `json:"realtimeInput"`
			}
			if json.Unmarshal(raw, &msg) != nil || msg.RealtimeInput == nil || msg.RealtimeInput.Audio == nil {
				continue
			}
			frames++
			s.mu.Lock()
			s.AudioFrames++
			s.mu.Unlock()
			if s.Mode == ModeSilent || frames%s.replyEvery() != 0 {
				continue
			}
			if !s.reply(ctx, conn) {
				return
			}
		}
	})
}

func (s *Server) replyEvery() int {
	if s.ReplyEvery < 1 {
		return 1
	}
	return s.ReplyEvery
}

func (s *Server) reply(ctx context.Context, conn *websocket.Conn) bool {
	pcm := make([]byte, 4800) // 100 ms of silence @24 kHz s16le
	for i := range pcm {
		pcm[i] = byte(i % 251)
	}
	msgs := []map[string]any{
		{"serverContent": map[string]any{
			"inputTranscription": map[string]any{"text": s.InputText}}},
		{"serverContent": map[string]any{
			"outputTranscription": map[string]any{"text": s.OutputText},
			"modelTurn": map[string]any{"parts": []map[string]any{
				{"inlineData": map[string]any{
					"data":     base64.StdEncoding.EncodeToString(pcm),
					"mimeType": "audio/pcm;rate=24000"}}}}}},
		{"usageMetadata": map[string]any{
			"promptTokenCount": 481, "responseTokenCount": 167, "totalTokenCount": 648,
			"promptTokensDetails": []map[string]any{
				{"modality": "TEXT", "tokenCount": 480},
				{"modality": "AUDIO", "tokenCount": 1}},
			"responseTokensDetails": []map[string]any{
				{"modality": "AUDIO", "tokenCount": 167}}}},
	}
	if s.Mode == ModeInterrupt {
		msgs = append(msgs, map[string]any{"serverContent": map[string]any{"interrupted": true}})
	}
	msgs = append(msgs, map[string]any{"serverContent": map[string]any{"turnComplete": true}})
	for _, m := range msgs {
		if !write(ctx, conn, m) {
			return false
		}
	}
	return true
}

func write(ctx context.Context, conn *websocket.Conn, v any) bool {
	raw, _ := json.Marshal(v)
	wctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	return conn.Write(wctx, websocket.MessageText, raw) == nil
}
