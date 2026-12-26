package httpapi

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/voiceprovider"
)

// WebSocket proxy for one live voice session (docs/bmad/09 §4.2):
// binary frames are raw PCM (16 kHz learner -> server, 24 kHz tutor ->
// learner), text frames are JSON control. Auth is the single-use stream
// token in the Sec-WebSocket-Protocol header (never the query string).
// This handler must run outside the bufferedResponse envelope wrapper,
// which is not an http.Hijacker (see Server.Handler).

var errKillSwitch = errors.New("kill switch admin")
var errProviderDisabledAtConnect = errors.New("provider disabled or out of budget at connect")

type liveSession struct {
	id          string
	userID      string
	capability  string
	providerKey string
	cancel      context.CancelCauseFunc
}

type liveRegistry struct {
	mu   sync.Mutex
	byID map[string]*liveSession
	max  int
}

func newLiveRegistry(max int) *liveRegistry {
	if max < 1 {
		max = 20
	}
	return &liveRegistry{byID: map[string]*liveSession{}, max: max}
}

// add reserves a concurrency slot; false means the instance is full.
func (r *liveRegistry) add(ls *liveSession) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.byID) >= r.max {
		return false
	}
	r.byID[ls.id] = ls
	return true
}

func (r *liveRegistry) remove(id string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.byID, id)
}

func (r *liveRegistry) has(id string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	_, ok := r.byID[id]
	return ok
}

// killSession disconnects one active session (account deletion).
func (r *liveRegistry) killSession(id string) {
	r.mu.Lock()
	ls := r.byID[id]
	r.mu.Unlock()
	if ls != nil {
		ls.cancel(errKillSwitch)
	}
}

// killCapability disconnects every active session of a capability
// (admin kill switch). Returns how many were cut.
func (r *liveRegistry) killCapability(capability string) int {
	return r.killWhere(func(ls *liveSession) bool { return ls.capability == capability })
}

// killProvider disconnects active sessions of ONE provider, even
// when other providers for the capability stay enabled: disabling
// a provider must cut its own live sessions, not only refuse new
// ones. Returns how many were cut.
func (r *liveRegistry) killProvider(capability, providerKey string) int {
	return r.killWhere(func(ls *liveSession) bool {
		return ls.capability == capability && ls.providerKey == providerKey
	})
}

// killUser disconnects every active session of one learner
// (recording consent revoked, account deletion).
func (r *liveRegistry) killUser(userID string) int {
	return r.killWhere(func(ls *liveSession) bool { return ls.userID == userID })
}

func (r *liveRegistry) killWhere(match func(*liveSession) bool) int {
	r.mu.Lock()
	var victims []*liveSession
	for _, ls := range r.byID {
		if match(ls) {
			victims = append(victims, ls)
		}
	}
	r.mu.Unlock()
	for _, ls := range victims {
		ls.cancel(errKillSwitch)
	}
	return len(victims)
}

// reapDisabledProviders enforces the per-provider kill switch on
// sessions that already exist: live sessions of a disabled provider
// are disconnected (other providers' sessions keep running) and
// reserved-but-never-connected sessions of that provider settle 0.
// Runs on the reaper tick; the stream heartbeat enforces the same
// rule between ticks.
func (s *Server) reapDisabledProviders(ctx context.Context) {
	rows, err := s.pool.Query(ctx, `SELECT provider_key FROM provider_configs
		WHERE capability=$1 AND enabled=false`, voiceCapability)
	if err != nil {
		return
	}
	var disabled []string
	for rows.Next() {
		var key string
		if rows.Scan(&key) == nil {
			disabled = append(disabled, key)
		}
	}
	rows.Close()
	for _, key := range disabled {
		if killed := s.live.killProvider(voiceCapability, key); killed > 0 {
			s.log.Info("kill switch: live sessions cut for disabled provider",
				"provider", key, "sessions", killed)
		}
	}
	if len(disabled) == 0 {
		return
	}
	rows, err = s.pool.Query(ctx, `SELECT id FROM voice_sessions
		WHERE status='reserved' AND capability=$1 AND provider_key=ANY($2)`,
		voiceCapability, disabled)
	if err != nil {
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	for _, id := range ids {
		if _, _, err := s.closeVoiceSession(ctx, id, "cutoff", "kill_switch", 0, -1); err != nil {
			s.log.Error("reap reserved session of disabled provider",
				"session_id", id, "err", err.Error())
		}
	}
}

type streamControl struct {
	Type string `json:"type"`
}

// audioBucket is a byte token bucket pacing PCM frames at the real
// sample rate (learner 16 kHz s16le = 32000 B/s, tutor 24 kHz =
// 48000 B/s) with a small burst allowance for network jitter. Frames
// beyond the budget are dropped, never forwarded: without this a
// client could stream hours of audio inside a minutes-long
// reservation and the provider bill would outrun every fence, which
// settles from wall-clock duration only (audit C-1).
type audioBucket struct {
	ratePerSec float64
	burst      float64
	tokens     float64
	last       time.Time
	forwarded  int64
	dropped    int64
}

func newAudioBucket(bytesPerSec int, burstSeconds float64, now time.Time) *audioBucket {
	burst := float64(bytesPerSec) * burstSeconds
	return &audioBucket{ratePerSec: float64(bytesPerSec), burst: burst, tokens: burst, last: now}
}

func (b *audioBucket) allow(n int, now time.Time) bool {
	if now.After(b.last) {
		b.tokens += now.Sub(b.last).Seconds() * b.ratePerSec
		if b.tokens > b.burst {
			b.tokens = b.burst
		}
		b.last = now
	}
	if float64(n) > b.tokens {
		b.dropped += int64(n)
		return false
	}
	b.tokens -= float64(n)
	b.forwarded += int64(n)
	return true
}

const (
	learnerAudioBytesPerSec = 32000 // 16 kHz PCM16 mono
	tutorAudioBytesPerSec   = 48000 // 24 kHz PCM16 mono
	// Sustained flooding beyond this many dropped learner bytes ends
	// the session (30 s worth of excess audio).
	maxDroppedLearnerBytes = 30 * learnerAudioBytesPerSec
)

func (s *Server) voiceStream(w http.ResponseWriter, r *http.Request) {
	sessionID := r.PathValue("id")
	if origin := r.Header.Get("Origin"); origin != "" && !s.corsOriginAllowed(origin) {
		writeErr(w, r, http.StatusForbidden, "FORBIDDEN", "Origin not allowed", nil)
		return
	}
	if !s.rl.allow("voice-stream-ip:"+s.clientIP(r), 30, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many connection attempts", nil)
		return
	}
	token, offered := streamTokenFromHeader(r)
	if token == "" {
		writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED", "Session token is required", nil)
		return
	}
	ctx := r.Context()
	var userID, reservationID, providerKey, model, voice, status string
	var setupRaw []byte
	var tokenHash []byte
	var tokenExpires time.Time
	var tokenUsedAt *time.Time
	var reservedSeconds int
	err := s.pool.QueryRow(ctx, `SELECT vs.user_id,vs.reservation_id,vs.provider_key,
		vs.model,vs.voice,vs.status,vs.setup,vs.stream_token_hash,
		vs.stream_token_expires_at,vs.stream_token_used_at,qr.reserved_seconds
		FROM voice_sessions vs JOIN quota_reservations qr ON qr.id=vs.reservation_id
		WHERE vs.id=$1`, sessionID).
		Scan(&userID, &reservationID, &providerKey, &model, &voice, &status,
			&setupRaw, &tokenHash, &tokenExpires, &tokenUsedAt, &reservedSeconds)
	if isNoRows(err) {
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "Session not found", nil)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// One generic refusal for wrong/used/expired token or wrong state:
	// don't leak which check failed.
	if status != "reserved" || tokenUsedAt != nil || s.now().After(tokenExpires) ||
		subtle.ConstantTimeCompare(platform.HashToken(token), tokenHash) != 1 {
		writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED",
			"Session token is invalid, expired, or already used", nil)
		return
	}
	streamCtx, cancel := context.WithCancelCause(context.Background())
	ls := &liveSession{id: sessionID, userID: userID, capability: voiceCapability, providerKey: providerKey, cancel: cancel}
	if !s.live.add(ls) {
		cancel(nil)
		w.Header().Set("Retry-After", "30")
		writeErr(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE",
			"Concurrent voice session limit reached; try again shortly", nil)
		return
	}
	defer s.live.remove(sessionID)
	defer cancel(nil)
	// Consume the token atomically: a second connect with it must fail
	// even if it raced this one.
	tag, err := s.pool.Exec(ctx, `UPDATE voice_sessions SET stream_token_used_at=now(),
		updated_at=now() WHERE id=$1 AND stream_token_used_at IS NULL AND status='reserved'`, sessionID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED", "Session token already used", nil)
		return
	}
	acceptOpts := &websocket.AcceptOptions{InsecureSkipVerify: true} // origin checked above
	for _, p := range offered {
		if p == "lerivo-stream" {
			acceptOpts.Subprotocols = []string{"lerivo-stream"}
		}
	}
	conn, err := websocket.Accept(w, r, acceptOpts)
	if err != nil {
		// Upgrade failed after token consumption: settle 0, release all.
		_, _, _ = s.closeVoiceSession(context.Background(), sessionID, "failed", "connect_failed", 0, -1)
		return
	}
	conn.SetReadLimit(64 << 10)
	defer conn.CloseNow()

	run := &streamRun{
		s: s, conn: conn, sessionID: sessionID, userID: userID, reservationID: reservationID,
		providerKey: providerKey, model: model, voice: voice,
		reservedSeconds: reservedSeconds, setupRaw: setupRaw,
	}
	run.execute(streamCtx)
}

func streamTokenFromHeader(r *http.Request) (string, []string) {
	var offered []string
	for _, h := range r.Header.Values("Sec-WebSocket-Protocol") {
		for _, p := range strings.Split(h, ",") {
			if p = strings.TrimSpace(p); p != "" {
				offered = append(offered, p)
			}
		}
	}
	for _, p := range offered {
		if strings.HasPrefix(p, "vst_") {
			return p, offered
		}
	}
	return "", offered
}

// streamRun owns one connected session. All writes to the mobile socket
// happen on execute's goroutine; the mobile reader and the provider
// adapter feed it through channels.
type streamRun struct {
	s               *Server
	conn            *websocket.Conn
	sessionID       string
	userID          string
	reservationID   string
	providerKey     string
	model, voice    string
	reservedSeconds int
	setupRaw        []byte

	provider        voiceprovider.Session
	costPerMinute   int64
	startedAt       time.Time
	firstTutorAudio bool
	tutorSpeaking   bool
	lastActivity    time.Time
	idleWarned      bool
	usageSeq        int
	segments        map[string]*segmentBuf
	learnerAudio    *audioBucket
	tutorAudio      *audioBucket
	controlWindow   []time.Time
}

type segmentBuf struct {
	text        strings.Builder
	startedMs   int64
	lastChunkMs int64
}

type mobileMsg struct {
	binary  []byte
	control string
	err     error
}

func (run *streamRun) execute(streamCtx context.Context) {
	s := run.s
	ctx := context.Background()
	// Recording consent may have been revoked inside the token
	// window: never open the provider without current consent.
	if consent, err := hasRecordingConsent(ctx, s.pool, run.userID); err != nil || !consent {
		s.log.Info("voice connect refused: recording consent not current",
			"session_id", run.sessionID)
		run.finish("failed", "consent_required", 0, true)
		return
	}
	// Revalidate at connect time (H-11): the provider may have been
	// disabled, repriced to zero, or had its budget cut inside the
	// stream-token window. Model/voice/cost were pinned to the
	// session at creation; config supplies the key and the current
	// enable/budget state.
	var ciphertext []byte
	var cfgEnabled bool
	var cfgCost, cfgBudget int64
	err := s.pool.QueryRow(ctx, `SELECT enabled,cost_per_minute_micro_usd,
		daily_budget_micro_usd,api_key_ciphertext
		FROM provider_configs WHERE capability=$1 AND provider_key=$2`,
		voiceCapability, run.providerKey).
		Scan(&cfgEnabled, &cfgCost, &cfgBudget, &ciphertext)
	if err == nil {
		var pinnedCost int64
		_ = s.pool.QueryRow(ctx, `SELECT cost_per_minute_micro_usd FROM voice_sessions WHERE id=$1`,
			run.sessionID).Scan(&pinnedCost)
		run.costPerMinute = pinnedCost
		if run.costPerMinute <= 0 {
			run.costPerMinute = cfgCost // sessions created before pinning
		}
		if !cfgEnabled || cfgCost <= 0 || cfgBudget <= 0 {
			err = errProviderDisabledAtConnect
		} else {
			// Budget fence re-check: today's spend + reservations
			// (which include this session's estimate) must still fit.
			today := s.now().UTC().Truncate(24 * time.Hour)
			var spent, reserved int64
			_ = s.pool.QueryRow(ctx, `SELECT spent_micro_usd,reserved_micro_usd
				FROM provider_daily_spend WHERE spend_date=$1 AND capability=$2 AND provider_key=$3`,
				today, voiceCapability, run.providerKey).Scan(&spent, &reserved)
			if spent+reserved > cfgBudget {
				err = errProviderDisabledAtConnect
			}
		}
	}
	adapter, hasAdapter := s.adapters.Get(run.providerKey)
	if err == nil && hasAdapter && !adapter.ValidModel(run.model) {
		err = errProviderDisabledAtConnect
	}
	var apiKey string
	if err == nil && hasAdapter {
		apiKey, err = s.resolveProviderKey(run.providerKey, ciphertext)
	}
	if err != nil || !hasAdapter {
		s.log.Error("voice provider unavailable at connect", "session_id", run.sessionID)
		run.finish("failed", "provider_unavailable", 0, true)
		return
	}
	var setup voiceSetup
	_ = json.Unmarshal(run.setupRaw, &setup)
	if setup.Difficulty == "" {
		setup.Difficulty = "A1"
	}
	if setup.CorrectionStyle == "" {
		setup.CorrectionStyle = "balanced"
	}
	provider, err := adapter.Open(ctx, voiceprovider.Config{
		ProviderKey: run.providerKey, Model: run.model, Voice: run.voice, APIKey: apiKey,
	}, voiceprovider.Setup{SystemInstruction: tutorInstruction(setup)})
	if err != nil {
		// Provider failure before any tutor audio: learner pays 0.
		s.log.Error("voice provider open failed", "session_id", run.sessionID, "err", err.Error())
		run.finish("failed", "provider_error", 0, true)
		return
	}
	run.provider = provider
	defer provider.Close()

	run.startedAt = s.now()
	run.learnerAudio = newAudioBucket(learnerAudioBytesPerSec, 3, run.startedAt)
	run.tutorAudio = newAudioBucket(tutorAudioBytesPerSec, 3, run.startedAt)
	run.lastActivity = run.startedAt
	run.segments = map[string]*segmentBuf{}
	if _, err := s.pool.Exec(ctx, `UPDATE voice_sessions SET status='active',
		started_at=$2,updated_at=now() WHERE id=$1`, run.sessionID, run.startedAt); err != nil {
		s.log.Error("mark voice session active", "session_id", run.sessionID, "err", err.Error())
	}
	if _, err := s.pool.Exec(ctx, `UPDATE quota_reservations SET heartbeat_at=$2,expires_at=$3
		WHERE id=$1`, run.reservationID, run.startedAt, run.startedAt.Add(s.cfg.ReservationTTL)); err != nil {
		s.log.Error("voice heartbeat init", "session_id", run.sessionID, "err", err.Error())
	}
	endsAt := run.startedAt.Add(time.Duration(run.reservedSeconds) * time.Second)
	run.sendJSON(map[string]any{
		"type": "session_active", "sessionId": run.sessionID,
		"reservedSeconds": run.reservedSeconds, "endsAt": iso(endsAt),
	})

	mobile := make(chan mobileMsg, 32)
	go func() {
		for {
			typ, raw, err := run.conn.Read(context.Background())
			if err != nil {
				mobile <- mobileMsg{err: err}
				return
			}
			if typ == websocket.MessageBinary {
				mobile <- mobileMsg{binary: raw}
			} else {
				mobile <- mobileMsg{control: string(raw)}
			}
		}
	}()

	wrapUpSecs := s.wrapUpSecs
	if half := run.reservedSeconds / 2; half < wrapUpSecs {
		wrapUpSecs = half
	}
	wrapUpAt := endsAt.Add(-time.Duration(wrapUpSecs) * time.Second)
	wrapTimer := time.NewTimer(time.Until(wrapUpAt))
	defer wrapTimer.Stop()
	cutoffTimer := time.NewTimer(time.Until(endsAt))
	defer cutoffTimer.Stop()
	heartbeat := time.NewTicker(s.heartbeatEvery)
	defer heartbeat.Stop()
	idleTick := time.NewTicker(500 * time.Millisecond)
	defer idleTick.Stop()

	events := provider.Events()
	for {
		select {
		case <-streamCtx.Done():
			if errors.Is(context.Cause(streamCtx), errKillSwitch) {
				run.finish("cutoff", "kill_switch", run.elapsedUsed(), false)
			} else {
				run.finish("ended", "disconnected", run.elapsedUsed(), false)
			}
			return
		case <-wrapTimer.C:
			left := int(math.Ceil(time.Until(endsAt).Seconds()))
			if left < 0 {
				left = 0
			}
			run.sendJSON(map[string]any{"type": "wrap_up", "secondsLeft": left})
		case <-cutoffTimer.C:
			run.finish("cutoff", "quota_exhausted", run.reservedSeconds, false)
			return
		case <-heartbeat.C:
			now := s.now()
			hctx, cancel := context.WithTimeout(ctx, 2*time.Second)
			_, err := s.pool.Exec(hctx, `UPDATE quota_reservations SET heartbeat_at=$2,
				expires_at=$3 WHERE id=$1 AND status='active'`,
				run.reservationID, now, now.Add(s.cfg.ReservationTTL))
			if err != nil {
				s.log.Error("voice heartbeat", "session_id", run.sessionID, "err", err.Error())
			}
			// Per-provider kill switch + consent revocation are
			// enforced on the live session itself, not only at
			// creation: disabling THIS provider (even while another
			// stays enabled) or revoking recording consent cuts the
			// session at the next heartbeat.
			var providerEnabled bool
			perr := s.pool.QueryRow(hctx, `SELECT enabled FROM provider_configs
				WHERE capability=$1 AND provider_key=$2`,
				voiceCapability, run.providerKey).Scan(&providerEnabled)
			consent, cerr := hasRecordingConsent(hctx, s.pool, run.userID)
			cancel()
			if perr == nil && !providerEnabled {
				run.finish("cutoff", "kill_switch", run.elapsedUsed(), false)
				return
			}
			if cerr == nil && !consent {
				run.finish("cutoff", "consent_revoked", run.elapsedUsed(), false)
				return
			}
		case <-idleTick.C:
			idle := s.now().Sub(run.lastActivity)
			if s.idleEndAfter > 0 && idle >= s.idleEndAfter {
				run.finish("ended", "idle", run.elapsedUsed(), false)
				return
			}
			if s.idleWarnAfter > 0 && idle >= s.idleWarnAfter && !run.idleWarned {
				run.idleWarned = true
				run.sendJSON(map[string]any{"type": "idle_warning"})
			}
		case msg := <-mobile:
			if msg.err != nil {
				run.finish("ended", "disconnected", run.elapsedUsed(), false)
				return
			}
			if msg.binary != nil {
				run.lastActivity = s.now()
				run.idleWarned = false
				if !run.learnerAudio.allow(len(msg.binary), s.now()) {
					// Excess audio is dropped, never billed. A
					// sustained flood ends the session at the
					// server-measured duration.
					if run.learnerAudio.dropped > maxDroppedLearnerBytes {
						s.log.Warn("voice session cut: learner audio flood",
							"session_id", run.sessionID,
							"forwarded_bytes", run.learnerAudio.forwarded,
							"dropped_bytes", run.learnerAudio.dropped)
						run.finish("cutoff", "audio_rate_exceeded", run.elapsedUsed(), false)
						return
					}
					continue
				}
				if err := provider.SendAudio(msg.binary); err != nil {
					run.finish("failed", "provider_error", run.providerErrorUsed(), false)
					return
				}
				continue
			}
			var ctl streamControl
			if json.Unmarshal([]byte(msg.control), &ctl) != nil {
				continue // invalid control frame: ignore, never crash
			}
			if ctl.Type != "end" {
				// Control frames are rare (mute/unmute); flood guard.
				now := s.now()
				kept := run.controlWindow[:0]
				for _, t := range run.controlWindow {
					if now.Sub(t) < 10*time.Second {
						kept = append(kept, t)
					}
				}
				run.controlWindow = append(kept, now)
				if len(run.controlWindow) > 30 {
					continue
				}
			}
			switch ctl.Type {
			case "end":
				run.finish("ended", "completed", run.elapsedUsed(), false)
				return
			case "mute", "unmute":
				// Status only; the session clock keeps running.
			}
		case ev, ok := <-events:
			if !ok {
				run.finish("failed", "provider_error", run.providerErrorUsed(), false)
				return
			}
			switch ev.Kind {
			case voiceprovider.EventAudio:
				run.lastActivity = s.now()
				run.idleWarned = false
				run.firstTutorAudio = true
				if !run.tutorSpeaking {
					run.tutorSpeaking = true
					run.sendJSON(map[string]any{"type": "tutor_speaking"})
				}
				if run.tutorAudio.allow(len(ev.Audio), s.now()) {
					run.sendBinary(ev.Audio)
				}
			case voiceprovider.EventTranscriptIn:
				run.onTranscript("learner", ev)
			case voiceprovider.EventTranscriptOut:
				run.onTranscript("tutor", ev)
			case voiceprovider.EventInterrupted:
				run.tutorSpeaking = false
				run.flushSegment("tutor")
				run.sendJSON(map[string]any{"type": "interrupted"})
			case voiceprovider.EventTurnComplete:
				run.tutorSpeaking = false
				run.flushSegment("learner")
				run.flushSegment("tutor")
				run.sendJSON(map[string]any{"type": "turn_complete"})
			case voiceprovider.EventUsage:
				run.onUsage(ev.Usage)
			case voiceprovider.EventError, voiceprovider.EventClosed:
				run.finish("failed", "provider_error", run.providerErrorUsed(), false)
				return
			}
		}
	}
}

func (run *streamRun) elapsedUsed() int {
	used := int(math.Ceil(run.s.now().Sub(run.startedAt).Seconds()))
	if used < 0 {
		used = 0
	}
	if used > run.reservedSeconds {
		used = run.reservedSeconds
	}
	return used
}

// providerErrorUsed: failure before the first tutor audio settles 0 —
// the learner never pays for a provider failure.
func (run *streamRun) providerErrorUsed() int {
	if !run.firstTutorAudio {
		return 0
	}
	return run.elapsedUsed()
}

func (run *streamRun) onTranscript(speaker string, ev voiceprovider.Event) {
	run.lastActivity = run.s.now()
	run.idleWarned = false
	other := "tutor"
	if speaker == "tutor" {
		other = "learner"
	}
	run.flushSegment(other)
	offset := run.s.now().Sub(run.startedAt).Milliseconds()
	buf := run.segments[speaker]
	if buf == nil {
		buf = &segmentBuf{startedMs: offset}
		run.segments[speaker] = buf
	}
	buf.text.WriteString(ev.Text)
	buf.lastChunkMs = offset
	run.sendJSON(map[string]any{
		"type": "transcript", "speaker": speaker, "text": ev.Text, "final": ev.Final,
	})
	if ev.Final {
		run.flushSegment(speaker)
	}
}

func (run *streamRun) flushSegment(speaker string) {
	buf := run.segments[speaker]
	if buf == nil {
		return
	}
	delete(run.segments, speaker)
	text := strings.TrimSpace(buf.text.String())
	if text == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if _, err := run.s.pool.Exec(ctx, `INSERT INTO voice_transcript_segments
		(id,voice_session_id,speaker,text,started_offset_ms,ended_offset_ms,source)
		VALUES($1,$2,$3,$4,$5,$6,'provider')`,
		platform.NewUUID(), run.sessionID, speaker, text, buf.startedMs, buf.lastChunkMs); err != nil {
		run.s.log.Error("store transcript segment", "session_id", run.sessionID, "err", err.Error())
	}
}

func (run *streamRun) onUsage(u *voiceprovider.Usage) {
	if u == nil {
		return
	}
	run.usageSeq++
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	tag, err := run.s.pool.Exec(ctx, `INSERT INTO provider_usage_events
		(id,voice_session_id,provider_key,seq,input_audio_tokens,output_audio_tokens,total_tokens,raw)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (voice_session_id,seq) DO NOTHING`,
		platform.NewUUID(), run.sessionID, run.providerKey, run.usageSeq,
		u.InputAudioTokens, u.OutputAudioTokens, u.TotalTokens, u.Raw)
	if err != nil {
		run.s.log.Error("store usage event", "session_id", run.sessionID, "err", err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		return // duplicate seq: never double-count output tokens
	}
	// Real Gemini usageMetadata (QA 24 Des 2026, two live sessions):
	// promptTokenCount/promptTokensDetails are cumulative across turns
	// (audio 1 -> 12), but responseTokensDetails is per turn (122 then
	// 119), and totalTokenCount = cumulative prompt + current response.
	// So input/total keep the latest report while output accumulates.
	if _, err := run.s.pool.Exec(ctx, `UPDATE voice_sessions SET input_audio_tokens=$2,
		output_audio_tokens=output_audio_tokens+$3,total_tokens=$4,updated_at=now() WHERE id=$1`,
		run.sessionID, u.InputAudioTokens, u.OutputAudioTokens, u.TotalTokens); err != nil {
		run.s.log.Error("store usage totals", "session_id", run.sessionID, "err", err.Error())
	}
}

// finish flushes transcript, settles from server-measured duration, and
// tells the mobile client the outcome before closing both sockets.
func (run *streamRun) finish(status, reason string, used int, providerFailed bool) {
	// Free the concurrency slot before closing sockets: the session is
	// settling now, and a client that never answers the close handshake
	// must not keep the slot (or be reported as kill-switch-killed).
	run.s.live.remove(run.sessionID)
	if run.segments != nil {
		run.flushSegment("learner")
		run.flushSegment("tutor")
	}
	if providerFailed {
		run.sendJSON(map[string]any{"type": "error", "code": "PROVIDER_UNAVAILABLE",
			"message": "Voice tutor unavailable; this session does not use quota"})
	}
	settled, q, err := run.s.closeVoiceSession(context.Background(), run.sessionID,
		status, reason, used, run.costPerMinute)
	if err != nil {
		run.s.log.Error("close voice session", "session_id", run.sessionID, "err", err.Error())
		settled = used
	}
	run.sendJSON(map[string]any{
		"type": "session_ended", "reason": reason,
		"settledSeconds": settled, "reservedSeconds": run.reservedSeconds,
		"quota": map[string]any{"availableSeconds": q.Available},
	})
	if run.provider != nil {
		_ = run.provider.Close()
	}
	// session_ended is already delivered; CloseNow avoids blocking up to
	// 5 s on a close handshake a broken client may never answer.
	_ = run.conn.CloseNow()
}

func (run *streamRun) sendJSON(v map[string]any) {
	raw, _ := json.Marshal(v)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = run.conn.Write(ctx, websocket.MessageText, raw)
}

func (run *streamRun) sendBinary(pcm []byte) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	// A slow-reading client must not stall the session: the write times
	// out and stale tutor audio is dropped rather than queued forever.
	_ = run.conn.Write(ctx, websocket.MessageBinary, pcm)
}
