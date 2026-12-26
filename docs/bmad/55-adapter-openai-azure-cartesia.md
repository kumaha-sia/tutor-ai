# 55 — Adapter OpenAI Realtime / Azure Pronunciation / Cartesia TTS

Tanggal: 26 Desember 2026. Arahan Juragan: bangun adapter nyata di
belakang interface provider per kemampuan; develop di VM; tanpa
kredensial nyata.

## Yang dibangun

| Provider | Kemampuan | Wire protocol | File |
|---|---|---|---|
| OpenAI Realtime mini | `realtime_conversation` (fallback prioritas 2) | WS `wss://api.openai.com/v1/realtime?model=…`, Bearer key, `session.update` PCM 24 kHz + server VAD + transkripsi input; audio learner 16 kHz di-resample ke 24 kHz; event audio/transkrip/barge-in (`speech_started`)/usage (`response.done`) dinormalisasi ke `voiceprovider.Event` yang sama dengan Gemini | `internal/voiceprovider/openai.go` |
| Azure Speech | `pronunciation_assessment` | REST short-audio `https://<region>.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`, `Ocp-Apim-Subscription-Key`, header `Pronunciation-Assessment` base64 JSON (HundredMark, Phoneme, Comprehensive, miscue + prosody `"True"`), body WAV PCM 16 kHz; parser menerima skor flattened REST maupun nested SDK. Field `model` admin = region Azure (seed `southeastasia`) | `internal/voiceprovider/azure.go` |
| Cartesia | `tts_material` | `POST https://api.cartesia.ai/tts/bytes`, Bearer key + `Cartesia-Version`, `{model_id, transcript, voice:"<id>", output_format raw pcm_s16le 24000}`; field `voice` admin = voice id Cartesia (wajib), model seed `sonic-3.6` | `internal/voiceprovider/cartesia.go` |

Interface baru `PronunciationAdapter`/`TTSAdapter` di
`voiceprovider/provider.go`; registry lintas kemampuan
(`HasAdapter`/`ValidModelFor`) menentukan `adapterRegistered` dan
`ready` di admin — label "Adapter belum dibangun" hilang hanya karena
adapter memang terdaftar dan terbukti tes; provider seed tetap
**disabled** sampai admin memasukkan key terenkripsi (+ voice id
Cartesia) dan meng-enable. Kill switch = `enabled=false` seperti
sebelumnya.

## Endpoint baru

- `POST /v1/pronunciation/assess` `{phraseId|referenceText, audioBase64}`
  (PCM s16le 16 kHz, maks 30 detik) → skor accuracy/fluency/
  completeness/prosody/pron + per kata.
- `POST /v1/tts/synthesize` `{text}` (maks 1000 char) →
  `audioBase64` PCM 24 kHz + metadata.

Keduanya: consent AI-processing (+ recording untuk pronunciation),
kuota harian per plan (pronunciation 20/200, TTS 30/300 free/premium),
routing prioritas hanya provider enabled + adapter + model valid +
key terenkripsi, pagar biaya harian (`provider_daily_spend`,
reserve→settle/release), idempotency-key dengan replay tanpa tagihan
ganda, rate limit. Belum konfigurasi → 503 jujur. Migrasi
`0022_speech_providers.sql` memperluas kind `ai_usage_events`.
Reservasi quota generik (`/v1/voice/reservations`) kini juga menerima
kedua kemampuan dengan cek eligibility yang sama.

Override endpoint dev/test (diabaikan di produksi):
`OPENAI_REALTIME_WS_URL`, `AZURE_SPEECH_BASE_URL`, `CARTESIA_BASE_URL`.

## Bukti

- Fake provider setia protokol: `voiceprovider/adapters_test.go`
  (OpenAI WS session.update/append resample 16→24 kHz/event/usage;
  Azure header+params+skor flattened; Cartesia body+header+voice wajib).
- Integrasi DB nyata: `httpapi/speech_providers_test.go` — 503 sebelum
  konfigurasi, consent gate, assess+TTS sukses, replay idempoten satu
  tagihan, kill switch 503, admin `adapterRegistered` true.
- Suite: `go vet ./...` bersih, `go test ./...` hijau dengan
  PostgreSQL lokal; admin `npm test` 17/17 + build.

Catatan model: `gpt-realtime-mini` deprecated (shutdown 20 Jan 2027,
pengganti resmi `gpt-realtime-2.1-mini` — itu seed sekarang);
Cartesia-Version dipin `2026-08-14`, voice sebagai string ID.

## Batas jujur

- **Belum terbukti ke provider asli**: tidak ada kredensial
  OpenAI/Azure/Cartesia Juragan di VM; yang terbukti adalah wire
  protocol terhadap fake server sesuai dokumentasi resmi. Smoke test
  pertama dengan key asli wajib sebelum mengklaim siap produksi
  (terutama: region/resource Azure, voice id Cartesia, nama model
  OpenAI yang masih tersedia di akun).
- Mobile belum memakai endpoint pronunciation/TTS (layar pronunciation
  masih frasa + rekaman lokal); wiring UI menyusul.
- Biaya per request memakai alias `cost_per_minute_micro_usd` sebagai
  estimasi per panggilan (pola ADR-5 text), bukan tarif token/karakter
  persis provider.
