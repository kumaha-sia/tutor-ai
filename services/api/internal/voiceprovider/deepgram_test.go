package voiceprovider

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// Fake Deepgram Voice Agent server faithful to the documented flow:
// Welcome -> Settings -> SettingsApplied -> binary audio +
// ConversationText/UserStartedSpeaking/AgentAudioDone.
func TestDeepgramAdapterFakeProvider(t *testing.T) {
	var gotAuth string
	var gotSettings map[string]any
	audioIn := make(chan []byte, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer conn.CloseNow()
		ctx := context.Background()
		_ = conn.Write(ctx, websocket.MessageText,
			[]byte(`{"type":"Welcome","request_id":"req_1"}`))
		_, raw, err := conn.Read(ctx) // Settings
		if err != nil {
			return
		}
		_ = json.Unmarshal(raw, &gotSettings)
		_ = conn.Write(ctx, websocket.MessageText, []byte(`{"type":"SettingsApplied"}`))
		typ, raw, err := conn.Read(ctx) // learner binary audio
		if err != nil {
			return
		}
		if typ == websocket.MessageBinary {
			audioIn <- raw
		}
		_ = conn.Write(ctx, websocket.MessageText,
			[]byte(`{"type":"ConversationText","role":"user","content":"Hello Leri"}`))
		_ = conn.Write(ctx, websocket.MessageText,
			[]byte(`{"type":"UserStartedSpeaking"}`))
		_ = conn.Write(ctx, websocket.MessageBinary, []byte{1, 0, 2, 0})
		_ = conn.Write(ctx, websocket.MessageText,
			[]byte(`{"type":"ConversationText","role":"assistant","content":"Hello! Great to see you."}`))
		_ = conn.Write(ctx, websocket.MessageText,
			[]byte(`{"type":"Warning","code":"SOME_WARNING","description":"degraded"}`))
		_ = conn.Write(ctx, websocket.MessageText, []byte(`{"type":"AgentAudioDone"}`))
		time.Sleep(200 * time.Millisecond)
	}))
	defer srv.Close()

	a := NewDeepgram("ws" + strings.TrimPrefix(srv.URL, "http"))
	if !a.ValidModel("open_ai/gpt-4o-mini") || !a.ValidModel("google/gemini-2.5-flash") ||
		a.ValidModel("gpt-4o-mini") || a.ValidModel("deepgram/nova-3") || a.ValidModel("") {
		t.Fatal("ValidModel wrong")
	}
	sess, err := a.Open(context.Background(), Config{
		Model: "open_ai/gpt-4o-mini", Voice: "flux-kit-en", APIKey: "dg-test-key",
	}, Setup{SystemInstruction: "You are Leri"})
	if err != nil {
		t.Fatal(err)
	}
	defer sess.Close()
	if gotAuth != "Token dg-test-key" {
		t.Fatalf("auth = %q, want Token scheme", gotAuth)
	}
	raw, _ := json.Marshal(gotSettings)
	for _, want := range []string{
		`"type":"Settings"`, `"sample_rate":16000`, `"sample_rate":24000`,
		`"container":"none"`, `"model":"flux-general-en"`, `"version":"v2"`,
		`"type":"open_ai"`, `"model":"gpt-4o-mini"`, "You are Leri",
		`"model":"flux-kit-en"`, `"mip_opt_out":true`,
	} {
		if !strings.Contains(string(raw), want) {
			t.Fatalf("Settings missing %s: %s", want, raw)
		}
	}
	pcm16 := make([]byte, 3200) // 100 ms @16k, sent as-is (no resample)
	if err := sess.SendAudio(pcm16); err != nil {
		t.Fatal(err)
	}
	select {
	case got := <-audioIn:
		if len(got) != 3200 {
			t.Fatalf("audio bytes = %d, want 3200 raw 16k", len(got))
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no binary audio received")
	}
	var kinds []EventKind
	var inText, outText string
	var audioBytes int
	deadline := time.After(3 * time.Second)
loop:
	for {
		select {
		case ev := <-sess.Events():
			kinds = append(kinds, ev.Kind)
			switch ev.Kind {
			case EventTranscriptIn:
				inText += ev.Text
				if !ev.Final {
					t.Fatal("user transcript must be Final")
				}
			case EventTranscriptOut:
				outText += ev.Text
			case EventAudio:
				audioBytes += len(ev.Audio)
			case EventTurnComplete:
				break loop
			case EventError:
				t.Fatalf("unexpected error event: %v", ev.Err)
			}
		case <-deadline:
			t.Fatalf("timeout, kinds=%v", kinds)
		}
	}
	if inText != "Hello Leri" || outText != "Hello! Great to see you." || audioBytes != 4 {
		t.Fatalf("in=%q out=%q audio=%d", inText, outText, audioBytes)
	}
	foundInterrupt := false
	for _, k := range kinds {
		if k == EventInterrupted {
			foundInterrupt = true
		}
	}
	if !foundInterrupt {
		t.Fatalf("barge-in missing, kinds=%v", kinds)
	}
}

// Provider Error before SettingsApplied must fail Open, not hang.
func TestDeepgramAdapterSettingsError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer conn.CloseNow()
		ctx := context.Background()
		_ = conn.Write(ctx, websocket.MessageText, []byte(`{"type":"Welcome"}`))
		_, _, _ = conn.Read(ctx)
		_ = conn.Write(ctx, websocket.MessageText,
			[]byte(`{"type":"Error","code":"INVALID_SETTINGS","description":"bad model"}`))
		time.Sleep(100 * time.Millisecond)
	}))
	defer srv.Close()
	a := NewDeepgram("ws" + strings.TrimPrefix(srv.URL, "http"))
	_, err := a.Open(context.Background(), Config{
		Model: "open_ai/gpt-4o-mini", APIKey: "dg-test-key",
	}, Setup{SystemInstruction: "x"})
	if err == nil || !strings.Contains(err.Error(), "INVALID_SETTINGS") {
		t.Fatalf("want INVALID_SETTINGS error, got %v", err)
	}
}
