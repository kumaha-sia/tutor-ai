// Package voiceprovider holds the per-capability provider adapters
// (docs/bmad/09 §3). Domain voice code talks to the realtime_conversation
// capability through Adapter; every vendor detail (endpoint, setup shape,
// transcription/usage field names) lives inside an adapter implementation.
// The API key is passed in by the caller (decrypted server-side, or the
// dev env override) and must never leave the server: adapters must not log
// it or embed it in errors.
package voiceprovider

import "context"

// Config is the admin-configured provider row plus the resolved API key.
// Model/Voice come from provider_configs, never from the mobile client.
type Config struct {
	ProviderKey string
	Model       string
	Voice       string
	APIKey      string
}

// Setup is the session context composed by the Go backend (persona
// template, learner level, correction style). No user identity, history,
// or other learners' data ever goes in here.
type Setup struct {
	SystemInstruction string
}

// Usage is one normalized provider usage report, as reported. Gemini
// Live semantics proven in QA: input audio tokens and total are
// cumulative snapshots, output audio tokens are per turn and must be
// accumulated by the consumer. Raw is the provider payload for
// audit/recompute.
type Usage struct {
	InputAudioTokens  int64
	OutputAudioTokens int64
	TotalTokens       int64
	Raw               []byte
}

type EventKind string

const (
	EventAudio         EventKind = "audio"          // tutor PCM s16le 24 kHz
	EventTranscriptIn  EventKind = "transcript_in"  // learner speech, chunk
	EventTranscriptOut EventKind = "transcript_out" // tutor speech, chunk
	EventInterrupted   EventKind = "interrupted"    // barge-in: drop tutor playback
	EventTurnComplete  EventKind = "turn_complete"
	EventUsage         EventKind = "usage"
	EventError         EventKind = "error"  // provider-side failure; session ends
	EventClosed        EventKind = "closed" // provider connection ended
)

// Event is one normalized provider event. Transcript text arrives as
// incremental chunks; the caller accumulates and persists final segments.
type Event struct {
	Kind  EventKind
	Audio []byte // EventAudio only
	Text  string // transcript chunks only
	Final bool   // transcript chunk ends a segment (provider-flagged)
	Usage *Usage // EventUsage only
	Err   error  // EventError/EventClosed, sanitized (no key)
}

// Session is one live provider conversation.
type Session interface {
	// SendAudio forwards one learner PCM s16le 16 kHz frame.
	SendAudio(pcm16k []byte) error
	// Events delivers normalized events until the session ends; the
	// channel is closed after a terminal EventError/EventClosed (or
	// after Close).
	Events() <-chan Event
	// Close ends the provider session. Idempotent.
	Close() error
}

// Adapter opens sessions for one provider_key of a capability.
type Adapter interface {
	ProviderKey() string
	// ValidModel reports whether an admin-configured model id is usable
	// for this provider (routing refuses placeholder/invalid models).
	ValidModel(model string) bool
	Open(ctx context.Context, cfg Config, setup Setup) (Session, error)
}

// Registry maps provider_key -> adapter compiled into this binary. A
// provider_configs row without a registered adapter is future
// configuration, never a fallback that routing may silently pick.
type Registry struct {
	byKey map[string]Adapter
	pron  map[string]PronunciationAdapter
	tts   map[string]TTSAdapter
}

func NewRegistry(adapters ...Adapter) *Registry {
	r := &Registry{byKey: map[string]Adapter{},
		pron: map[string]PronunciationAdapter{}, tts: map[string]TTSAdapter{}}
	for _, a := range adapters {
		r.byKey[a.ProviderKey()] = a
	}
	return r
}

func (r *Registry) AddPronunciation(a PronunciationAdapter) { r.pron[a.ProviderKey()] = a }
func (r *Registry) AddTTS(a TTSAdapter)                     { r.tts[a.ProviderKey()] = a }

func (r *Registry) Get(providerKey string) (Adapter, bool) {
	a, ok := r.byKey[providerKey]
	return a, ok
}

func (r *Registry) Pronunciation(providerKey string) (PronunciationAdapter, bool) {
	a, ok := r.pron[providerKey]
	return a, ok
}

func (r *Registry) TTS(providerKey string) (TTSAdapter, bool) {
	a, ok := r.tts[providerKey]
	return a, ok
}

// HasAdapter reports whether any compiled adapter exists for the key,
// across capabilities (admin readiness label).
func (r *Registry) HasAdapter(providerKey string) bool {
	if _, ok := r.byKey[providerKey]; ok {
		return true
	}
	if _, ok := r.pron[providerKey]; ok {
		return true
	}
	_, ok := r.tts[providerKey]
	return ok
}

// ValidModelFor checks the model against whichever adapter is
// registered for the key.
func (r *Registry) ValidModelFor(providerKey, model string) bool {
	if a, ok := r.byKey[providerKey]; ok {
		return a.ValidModel(model)
	}
	if a, ok := r.pron[providerKey]; ok {
		return a.ValidModel(model)
	}
	if a, ok := r.tts[providerKey]; ok {
		return a.ValidModel(model)
	}
	return false
}

// --- pronunciation_assessment capability ---

type WordScore struct {
	Word          string  `json:"word"`
	AccuracyScore float64 `json:"accuracyScore"`
	ErrorType     string  `json:"errorType,omitempty"`
}

type PronunciationResult struct {
	AccuracyScore     float64     `json:"accuracyScore"`
	FluencyScore      float64     `json:"fluencyScore"`
	CompletenessScore float64     `json:"completenessScore"`
	ProsodyScore      *float64    `json:"prosodyScore,omitempty"`
	PronScore         float64     `json:"pronScore"`
	RecognizedText    string      `json:"recognizedText"`
	Words             []WordScore `json:"words"`
}

type PronunciationAdapter interface {
	ProviderKey() string
	ValidModel(model string) bool
	// Assess scores learner PCM s16le 16 kHz mono against referenceText.
	Assess(ctx context.Context, cfg Config, referenceText string, pcm16k []byte) (*PronunciationResult, error)
}

// --- tts_material capability ---

type TTSAdapter interface {
	ProviderKey() string
	ValidModel(model string) bool
	// Synthesize returns PCM s16le 24 kHz mono. cfg.Voice is the
	// provider voice id configured by admin.
	Synthesize(ctx context.Context, cfg Config, text string) ([]byte, error)
}
