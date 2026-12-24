package voiceprovider

import (
	"bufio"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/fakegemini"
)

func TestGeminiAdapterAgainstFakeServer(t *testing.T) {
	fake := fakegemini.New(fakegemini.ModeInterrupt)
	ts := httptest.NewServer(fake.Handler())
	defer ts.Close()
	wsURL := "ws" + strings.TrimPrefix(ts.URL, "http")

	a := NewGemini(wsURL)
	sess, err := a.Open(context.Background(), Config{
		ProviderKey: "gemini_live",
		Model:       "gemini-2.5-flash-native-audio-latest",
		Voice:       "Kore",
		APIKey:      "test-key-1234567890",
	}, Setup{SystemInstruction: "You are Leri."})
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer sess.Close()

	key, setupRaw, _, conns := fake.Snapshot()
	if key != "test-key-1234567890" || conns != 1 {
		t.Fatalf("handshake key/conns = %q/%d", key, conns)
	}
	var setup struct {
		Setup struct {
			Model            string `json:"model"`
			GenerationConfig struct {
				ResponseModalities []string `json:"responseModalities"`
				SpeechConfig       struct {
					VoiceConfig struct {
						PrebuiltVoiceConfig struct {
							VoiceName string `json:"voiceName"`
						} `json:"prebuiltVoiceConfig"`
					} `json:"voiceConfig"`
				} `json:"speechConfig"`
			} `json:"generationConfig"`
			InputAudioTranscription  json.RawMessage `json:"inputAudioTranscription"`
			OutputAudioTranscription json.RawMessage `json:"outputAudioTranscription"`
			SystemInstruction        struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"systemInstruction"`
		} `json:"setup"`
	}
	if err := json.Unmarshal(setupRaw, &setup); err != nil {
		t.Fatalf("setup json: %v (%s)", err, setupRaw)
	}
	su := setup.Setup
	if su.Model != "models/gemini-2.5-flash-native-audio-latest" ||
		len(su.GenerationConfig.ResponseModalities) != 1 ||
		su.GenerationConfig.ResponseModalities[0] != "AUDIO" ||
		su.GenerationConfig.SpeechConfig.VoiceConfig.PrebuiltVoiceConfig.VoiceName != "Kore" ||
		su.InputAudioTranscription == nil || su.OutputAudioTranscription == nil ||
		len(su.SystemInstruction.Parts) != 1 || su.SystemInstruction.Parts[0].Text != "You are Leri." {
		t.Fatalf("setup tidak sesuai bukti spike: %s", setupRaw)
	}

	if err := sess.SendAudio(make([]byte, 3200)); err != nil {
		t.Fatalf("send audio: %v", err)
	}
	var kinds []EventKind
	var usage *Usage
	deadline := time.After(5 * time.Second)
	for {
		select {
		case ev := <-sess.Events():
			kinds = append(kinds, ev.Kind)
			if ev.Kind == EventUsage {
				usage = ev.Usage
			}
			if ev.Kind == EventTurnComplete {
				goto done
			}
		case <-deadline:
			t.Fatalf("timeout, events=%v", kinds)
		}
	}
done:
	want := []EventKind{EventTranscriptIn, EventTranscriptOut, EventAudio,
		EventUsage, EventInterrupted, EventTurnComplete}
	if len(kinds) != len(want) {
		t.Fatalf("events=%v want %v", kinds, want)
	}
	for i := range want {
		if kinds[i] != want[i] {
			t.Fatalf("events=%v want %v", kinds, want)
		}
	}
	if usage == nil || usage.InputAudioTokens != 1 || usage.OutputAudioTokens != 167 ||
		usage.TotalTokens != 648 {
		t.Fatalf("usage=%+v", usage)
	}
}

func TestGeminiAdapterSetupFailureAndModelValidation(t *testing.T) {
	fake := fakegemini.New(fakegemini.ModeFailSetup)
	ts := httptest.NewServer(fake.Handler())
	defer ts.Close()
	a := NewGemini("ws" + strings.TrimPrefix(ts.URL, "http"))
	_, err := a.Open(context.Background(), Config{
		Model: "gemini-2.5-flash-native-audio-latest", APIKey: "k",
	}, Setup{})
	if err == nil || strings.Contains(err.Error(), "test-key") {
		t.Fatalf("setup failure harus error bersih, dapat %v", err)
	}
	for model, ok := range map[string]bool{
		"gemini-2.5-flash-native-audio-latest": true,
		"gemini-live":                          false, // placeholder seed lama
		"":                                     false,
		"gpt-realtime-mini":                    false,
	} {
		if a.ValidModel(model) != ok {
			t.Errorf("ValidModel(%q) != %v", model, ok)
		}
	}
}

// The dial must honour the proxy from the environment: production wiring
// is ProxyFromEnvironment, so a wss dial goes through an HTTP CONNECT.
// Proven here by pointing the same transport mechanism at a recording
// proxy and asserting the CONNECT for the Gemini host.
func TestGeminiDialHonoursProxy(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	connects := make(chan string, 1)
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		line, _ := bufio.NewReader(conn).ReadString('\n')
		connects <- strings.TrimSpace(line)
		_, _ = conn.Write([]byte("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n"))
	}()
	proxyURL, _ := url.Parse("http://" + ln.Addr().String())
	a := NewGemini("") // real endpoint; must be reached via proxy CONNECT
	a.HTTPClient = &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(proxyURL)}}
	_, err = a.Open(context.Background(), Config{
		Model: "gemini-2.5-flash-native-audio-latest", APIKey: "k",
	}, Setup{})
	if err == nil {
		t.Fatal("dial lewat proxy 502 harus gagal")
	}
	select {
	case line := <-connects:
		if !strings.HasPrefix(line, "CONNECT generativelanguage.googleapis.com:443") {
			t.Fatalf("proxy menerima %q, want CONNECT ke host Gemini", line)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("proxy tidak menerima CONNECT: dial tidak menghormati proxy")
	}
	// Default adapter transport is environment-proxy based.
	def := NewGemini("")
	tr, ok := def.HTTPClient.Transport.(*http.Transport)
	if !ok || tr.Proxy == nil {
		t.Fatal("transport default harus memasang Proxy (ProxyFromEnvironment)")
	}
}
