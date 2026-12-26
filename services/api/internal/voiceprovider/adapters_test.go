package voiceprovider

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// Fake OpenAI Realtime server faithful to the documented wire shape.
func TestOpenAIAdapterFakeProvider(t *testing.T) {
	var gotAuth, gotModel string
	var gotUpdate map[string]any
	appended := make(chan string, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotModel = r.URL.Query().Get("model")
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer conn.CloseNow()
		ctx := context.Background()
		_, raw, err := conn.Read(ctx) // session.update
		if err != nil {
			return
		}
		_ = json.Unmarshal(raw, &gotUpdate)
		_ = conn.Write(ctx, websocket.MessageText,
			[]byte(`{"type":"session.created","session":{"id":"sess_1"}}`))
		_ = conn.Write(ctx, websocket.MessageText,
			[]byte(`{"type":"session.updated","session":{"id":"sess_1"}}`))
		_, raw, err = conn.Read(ctx) // input_audio_buffer.append
		if err != nil {
			return
		}
		var appendMsg struct {
			Type  string `json:"type"`
			Audio string `json:"audio"`
		}
		_ = json.Unmarshal(raw, &appendMsg)
		appended <- appendMsg.Type + ":" + appendMsg.Audio
		audio := base64.StdEncoding.EncodeToString([]byte{1, 0, 2, 0})
		frames := []string{
			`{"type":"input_audio_buffer.speech_started"}`,
			`{"type":"response.output_audio.delta","delta":"` + audio + `"}`,
			`{"type":"response.output_audio_transcript.delta","delta":"Hel"}`,
			`{"type":"response.output_audio_transcript.delta","delta":"lo"}`,
			`{"type":"response.output_audio_transcript.done","transcript":"Hello"}`,
			`{"type":"conversation.item.input_audio_transcription.completed","transcript":"Hi there"}`,
			`{"type":"response.done","response":{"status":"completed","usage":{"total_tokens":42,"input_token_details":{"audio_tokens":10},"output_token_details":{"audio_tokens":20}}}}`,
		}
		for _, f := range frames {
			_ = conn.Write(ctx, websocket.MessageText, []byte(f))
		}
		time.Sleep(200 * time.Millisecond)
	}))
	defer srv.Close()

	a := NewOpenAI("ws" + strings.TrimPrefix(srv.URL, "http"))
	if !a.ValidModel("gpt-realtime-mini") || a.ValidModel("gpt-4o") {
		t.Fatal("ValidModel wrong")
	}
	sess, err := a.Open(context.Background(), Config{
		Model: "gpt-realtime-mini", Voice: "marin", APIKey: "sk-test",
	}, Setup{SystemInstruction: "You are Leri"})
	if err != nil {
		t.Fatal(err)
	}
	defer sess.Close()
	if gotAuth != "Bearer sk-test" || gotModel != "gpt-realtime-mini" {
		t.Fatalf("auth/model = %q %q", gotAuth, gotModel)
	}
	sessJSON, _ := json.Marshal(gotUpdate)
	if !strings.Contains(string(sessJSON), `"rate":24000`) ||
		!strings.Contains(string(sessJSON), "You are Leri") {
		t.Fatalf("session.update wrong: %s", sessJSON)
	}
	pcm16 := make([]byte, 3200) // 100 ms @16k
	if err := sess.SendAudio(pcm16); err != nil {
		t.Fatal(err)
	}
	select {
	case got := <-appended:
		parts := strings.SplitN(got, ":", 2)
		raw, _ := base64.StdEncoding.DecodeString(parts[1])
		if parts[0] != "input_audio_buffer.append" || len(raw) != 4800 {
			t.Fatalf("append wrong type=%s bytes=%d want 4800 (24k)", parts[0], len(raw))
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no append received")
	}
	kinds := []EventKind{}
	var usage *Usage
	var inText, outText string
	deadline := time.After(3 * time.Second)
loop:
	for {
		select {
		case ev := <-sess.Events():
			kinds = append(kinds, ev.Kind)
			if ev.Kind == EventUsage {
				usage = ev.Usage
			}
			if ev.Kind == EventTranscriptIn {
				inText += ev.Text
			}
			if ev.Kind == EventTranscriptOut {
				outText += ev.Text
			}
			if ev.Kind == EventTurnComplete {
				break loop
			}
		case <-deadline:
			t.Fatalf("timeout, kinds=%v", kinds)
		}
	}
	if inText != "Hi there" || outText != "Hello" {
		t.Fatalf("transcripts in=%q out=%q", inText, outText)
	}
	if usage == nil || usage.InputAudioTokens != 10 || usage.OutputAudioTokens != 20 || usage.TotalTokens != 42 {
		t.Fatalf("usage wrong: %+v", usage)
	}
}

func TestAzureAdapterFakeProvider(t *testing.T) {
	var gotKey, gotCT string
	var gotParams map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotKey = r.Header.Get("Ocp-Apim-Subscription-Key")
		gotCT = r.Header.Get("Content-Type")
		raw, _ := base64.StdEncoding.DecodeString(r.Header.Get("Pronunciation-Assessment"))
		_ = json.Unmarshal(raw, &gotParams)
		if r.URL.Query().Get("language") != "en-US" || r.URL.Query().Get("format") != "detailed" {
			t.Errorf("query wrong: %s", r.URL.RawQuery)
		}
		w.Header().Set("Content-Type", "application/json")
		// REST flattened shape per Microsoft docs.
		_, _ = w.Write([]byte(`{"RecognitionStatus":"Success","DisplayText":"Good morning.",
			"NBest":[{"Display":"Good morning.","AccuracyScore":91.5,"FluencyScore":88.0,
			"CompletenessScore":100.0,"ProsodyScore":87.8,"PronScore":90.1,
			"Words":[{"Word":"good","AccuracyScore":95.0,"ErrorType":"None"},
			         {"Word":"morning","AccuracyScore":88.0,"ErrorType":"Mispronunciation"}]}]}`))
	}))
	defer srv.Close()
	a := NewAzure(srv.URL)
	if !a.ValidModel("southeastasia") || a.ValidModel("azure-pronunciation") {
		t.Fatal("ValidModel wrong")
	}
	res, err := a.Assess(context.Background(), Config{
		Model: "southeastasia", APIKey: "azure-key",
	}, "Good morning.", make([]byte, 32000))
	if err != nil {
		t.Fatal(err)
	}
	if gotKey != "azure-key" || !strings.Contains(gotCT, "samplerate=16000") {
		t.Fatalf("headers key=%q ct=%q", gotKey, gotCT)
	}
	if gotParams["ReferenceText"] != "Good morning." ||
		gotParams["GradingSystem"] != "HundredMark" ||
		gotParams["EnableMiscue"] != "True" ||
		gotParams["EnableProsodyAssessment"] != "True" {
		t.Fatalf("params wrong: %v", gotParams)
	}
	if res.PronScore != 90.1 || res.ProsodyScore == nil || *res.ProsodyScore != 87.8 ||
		len(res.Words) != 2 || res.Words[1].ErrorType != "Mispronunciation" {
		t.Fatalf("result wrong: %+v", res)
	}
}

func TestCartesiaAdapterFakeProvider(t *testing.T) {
	var gotAuth, gotVersion string
	var gotBody map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotVersion = r.Header.Get("Cartesia-Version")
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		if r.URL.Path != "/tts/bytes" {
			t.Errorf("path %s", r.URL.Path)
		}
		_, _ = w.Write([]byte{1, 0, 2, 0, 3, 0})
	}))
	defer srv.Close()
	a := NewCartesia(srv.URL)
	if !a.ValidModel("sonic-3") || a.ValidModel("cartesia-sonic") {
		t.Fatal("ValidModel wrong")
	}
	audio, err := a.Synthesize(context.Background(), Config{
		Model: "sonic-3", Voice: "voice-123", APIKey: "cart-key",
	}, "Hello learner")
	if err != nil {
		t.Fatal(err)
	}
	if len(audio) != 6 || gotAuth != "Bearer cart-key" || gotVersion == "" {
		t.Fatalf("audio/auth/version %d %q %q", len(audio), gotAuth, gotVersion)
	}
	raw, _ := json.Marshal(gotBody)
	for _, want := range []string{`"model_id":"sonic-3"`, `"transcript":"Hello learner"`,
		`"voice":"voice-123"`, `"sample_rate":24000`, `"encoding":"pcm_s16le"`} {
		if !strings.Contains(string(raw), want) {
			t.Fatalf("body missing %s: %s", want, raw)
		}
	}
	if _, err := a.Synthesize(context.Background(), Config{
		Model: "sonic-3", APIKey: "k",
	}, "x"); err == nil {
		t.Fatal("missing voice id must fail")
	}
}
