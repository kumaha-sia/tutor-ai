# lerivo-voice-audio

Local Expo module (Android only): full-duplex voice audio for LERIVO
live sessions. Design: `docs/bmad/12-architecture-audio-native-android.md`;
implementation record: `docs/bmad/14-implementasi-audio-native.md`.

- Capture: `AudioRecord` `VOICE_COMMUNICATION`, PCM16 mono 16 kHz,
  40 ms chunks, platform AEC/NS/AGC when available (reported, not claimed).
- Playback: `AudioTrack` `MODE_STREAM`, PCM16 mono 24 kHz,
  `USAGE_VOICE_COMMUNICATION`, bounded 2 s queue, `flushPlayback()`
  barge-in with generation counter.
- Audio focus, route (speaker/headset/Bluetooth), interruption events,
  RMS levels, `RECORD_AUDIO` permission helpers.

Requires a development/preview build — Expo Go cannot load it, and
`isAvailable()` returns `false` there (and on web/iOS) honestly.
iOS has no implementation yet.
