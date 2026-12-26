package voiceprovider

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"time"
)

// Azure AI Speech pronunciation assessment (short audio REST).
// Wire protocol (learn.microsoft.com/azure/ai-services/speech-service/
// pronunciation-assessment): POST https://<region>.stt.speech.microsoft
// .com/speech/recognition/conversation/cognitiveservices/v1?language=
// en-US with Ocp-Apim-Subscription-Key, Content-Type audio/wav;
// codecs=audio/pcm; samplerate=16000, and Pronunciation-Assessment:
// base64(JSON{ReferenceText, GradingSystem:"HundredMark",
// Granularity:"Phoneme", Dimension:"Comprehensive", EnableMiscue:true}).
// cfg.Model holds the Azure region (e.g. "southeastasia"); the admin
// sets it per deployment. Response: RecognitionStatus + NBest[0] with
// PronunciationAssessment scores and per-Word scores.
type AzureAdapter struct {
	// BaseURL overrides https://<region>.stt.speech.microsoft.com
	// (fake provider in tests / dev). Empty means real Azure.
	BaseURL    string
	HTTPClient *http.Client
}

func NewAzure(baseURL string) *AzureAdapter {
	return &AzureAdapter{
		BaseURL: baseURL,
		HTTPClient: &http.Client{
			Timeout:   30 * time.Second,
			Transport: &http.Transport{Proxy: http.ProxyFromEnvironment},
		},
	}
}

func (a *AzureAdapter) ProviderKey() string { return "azure_pronunciation" }

var azureRegionRe = regexp.MustCompile(`^[a-z][a-z0-9]{2,30}$`)

// ValidModel: model field carries the Azure region. The old seed
// placeholder "azure-pronunciation" is not a region and is refused.
func (a *AzureAdapter) ValidModel(model string) bool {
	return azureRegionRe.MatchString(model)
}

func wavPCM16k(pcm []byte) []byte {
	var b bytes.Buffer
	dataLen := uint32(len(pcm))
	b.WriteString("RIFF")
	_ = binary.Write(&b, binary.LittleEndian, 36+dataLen)
	b.WriteString("WAVEfmt ")
	_ = binary.Write(&b, binary.LittleEndian, uint32(16))
	_ = binary.Write(&b, binary.LittleEndian, uint16(1))     // PCM
	_ = binary.Write(&b, binary.LittleEndian, uint16(1))     // mono
	_ = binary.Write(&b, binary.LittleEndian, uint32(16000)) // rate
	_ = binary.Write(&b, binary.LittleEndian, uint32(32000)) // byte rate
	_ = binary.Write(&b, binary.LittleEndian, uint16(2))     // block align
	_ = binary.Write(&b, binary.LittleEndian, uint16(16))    // bits
	b.WriteString("data")
	_ = binary.Write(&b, binary.LittleEndian, dataLen)
	b.Write(pcm)
	return b.Bytes()
}

type azureResponse struct {
	RecognitionStatus string `json:"RecognitionStatus"`
	DisplayText       string `json:"DisplayText"`
	// REST flattens scores into NBest[0]/Words[]; SDK-shaped payloads
	// nest them under PronunciationAssessment. Accept both.
	NBest []struct {
		Display           string   `json:"Display"`
		AccuracyScore     *float64 `json:"AccuracyScore"`
		FluencyScore      *float64 `json:"FluencyScore"`
		CompletenessScore *float64 `json:"CompletenessScore"`
		ProsodyScore      *float64 `json:"ProsodyScore"`
		PronScore         *float64 `json:"PronScore"`
		PA                *struct {
			AccuracyScore     float64  `json:"AccuracyScore"`
			FluencyScore      float64  `json:"FluencyScore"`
			CompletenessScore float64  `json:"CompletenessScore"`
			ProsodyScore      *float64 `json:"ProsodyScore"`
			PronScore         float64  `json:"PronScore"`
		} `json:"PronunciationAssessment"`
		Words []struct {
			Word          string   `json:"Word"`
			AccuracyScore *float64 `json:"AccuracyScore"`
			ErrorType     string   `json:"ErrorType"`
			PA            *struct {
				AccuracyScore float64 `json:"AccuracyScore"`
				ErrorType     string  `json:"ErrorType"`
			} `json:"PronunciationAssessment"`
		} `json:"Words"`
	} `json:"NBest"`
}

func (a *AzureAdapter) Assess(ctx context.Context, cfg Config, referenceText string, pcm16k []byte) (*PronunciationResult, error) {
	if cfg.APIKey == "" {
		return nil, errors.New("azure: api key kosong")
	}
	if !a.ValidModel(cfg.Model) {
		return nil, errors.New("azure: region (model) tidak valid")
	}
	if referenceText == "" || len(pcm16k) == 0 {
		return nil, errors.New("azure: teks referensi/audio kosong")
	}
	base := a.BaseURL
	if base == "" {
		base = "https://" + cfg.Model + ".stt.speech.microsoft.com"
	}
	u := base + "/speech/recognition/conversation/cognitiveservices/v1?language=" +
		url.QueryEscape("en-US") + "&format=detailed"
	params, _ := json.Marshal(map[string]any{
		"ReferenceText": referenceText, "GradingSystem": "HundredMark",
		"Granularity": "Phoneme", "Dimension": "Comprehensive",
		"EnableMiscue": "True", "EnableProsodyAssessment": "True",
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u,
		bytes.NewReader(wavPCM16k(pcm16k)))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Ocp-Apim-Subscription-Key", cfg.APIKey)
	req.Header.Set("Content-Type", "audio/wav; codecs=audio/pcm; samplerate=16000")
	req.Header.Set("Pronunciation-Assessment", base64.StdEncoding.EncodeToString(params))
	req.Header.Set("Accept", "application/json")
	resp, err := a.HTTPClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("azure: request gagal: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("azure: ditolak status %d", resp.StatusCode)
	}
	var ar azureResponse
	if err := json.Unmarshal(body, &ar); err != nil {
		return nil, errors.New("azure: respons tidak terbaca")
	}
	if ar.RecognitionStatus != "Success" || len(ar.NBest) == 0 {
		return nil, fmt.Errorf("azure: pengenalan gagal (%s)", ar.RecognitionStatus)
	}
	best := ar.NBest[0]
	pick := func(flat *float64, nested float64) float64 {
		if flat != nil {
			return *flat
		}
		return nested
	}
	var nAcc, nFlu, nCom, nPron float64
	var nPros *float64
	if best.PA != nil {
		nAcc, nFlu, nCom, nPron, nPros = best.PA.AccuracyScore, best.PA.FluencyScore,
			best.PA.CompletenessScore, best.PA.PronScore, best.PA.ProsodyScore
	}
	prosody := best.ProsodyScore
	if prosody == nil {
		prosody = nPros
	}
	out := &PronunciationResult{
		AccuracyScore: pick(best.AccuracyScore, nAcc), FluencyScore: pick(best.FluencyScore, nFlu),
		CompletenessScore: pick(best.CompletenessScore, nCom), ProsodyScore: prosody,
		PronScore: pick(best.PronScore, nPron), RecognizedText: best.Display,
		Words: []WordScore{},
	}
	if out.RecognizedText == "" {
		out.RecognizedText = ar.DisplayText
	}
	for _, w := range best.Words {
		acc, et := 0.0, w.ErrorType
		if w.PA != nil {
			acc = w.PA.AccuracyScore
			if et == "" {
				et = w.PA.ErrorType
			}
		}
		if w.AccuracyScore != nil {
			acc = *w.AccuracyScore
		}
		out.Words = append(out.Words, WordScore{Word: w.Word, AccuracyScore: acc, ErrorType: et})
	}
	return out, nil
}
