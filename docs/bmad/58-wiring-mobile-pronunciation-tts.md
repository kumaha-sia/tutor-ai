# 58 — Wiring mobile pronunciation assessment + TTS

Tanggal: 26 Des 2026. Backend sudah ada (doc 55): `POST
/v1/pronunciation/assess` (Azure, PCM s16le 16 kHz mono 0,1–30 dtk)
dan `POST /v1/tts/synthesize` (Cartesia, PCM s16le 24 kHz, teks
1–1000). Slice ini menyambungkan mobile ke keduanya; backend tidak
diubah.

## Yang dibangun (apps/mobile)

- `src/data/speechCore.ts` (murni, unit-tested): codec base64 PCM,
  split teks TTS ≤1000 (transkrip pelajaran panjang disintesis per
  potongan), cache TTS lokal (memori LRU + persisten via pola
  localDrafts; kunci hash + verifikasi teks persis, jadi replay
  tidak makan kuota harian), parse/validasi respons, mapping error
  jujur (consent/quota/rate-limit/503/transport) bilingual EN/ID.
- `src/data/speech.ts` (preseden voiceLive.ts): assess + synthesize
  dengan Idempotency-Key UUID baru per aksi dan timeout client 45 dtk
  (`httpClient` dapat opsi `timeoutMs`), grant consent
  `POST /v1/me/consents`, player tunggal (listen baru menghentikan
  yang lama), support check jujur per platform.
- Playback-only tanpa izin mic: web hanya membuka AudioContext
  (tanpa getUserMedia); Android method native baru
  `startPlaybackOnlyAsync`/`stopPlaybackOnlyAsync` di modul Kotlin
  (AudioTrack USAGE_MEDIA, tanpa AudioRecord, tanpa cek/prompt
  RECORD_AUDIO — deklarasi manifest tetap, prompt runtime tidak
  pernah diminta untuk dengarkan). Build lama tanpa method itu
  gagal jujur, bukan fallback minta mic. Enqueue native bertahap
  (chunk 0,5 dtk, maks ±1,5 dtk di depan) menghormati antrean 2 dtk.
- Record finite: akumulasi PCM16 16 kHz maks 30 dtk (cap otomatis
  berhenti + label truncated), minimum 0,1 dtk, interupsi native
  membatalkan dengan copy jujur, mic dilepas di semua jalur.
- UI: PronunciationScreen (dengarkan model, rekam ucap, skor Azure
  nyata accuracy/fluency/completeness/prosody + per kata dengan
  errorType omission/insertion/mispronunciation, typed fallback
  tetap ada terlabeli bukan skor pelafalan), VocabularyDetail +
  review (dengarkan kata + kalimat contoh), SamplePlayer pelajaran
  (dengarkan transkrip via TTS; assessment/session-replay tetap
  transkrip-saja terlabeli). Consent flow: dialog kebijakan persis
  dari details 403 (ai_processing lalu recording), grant, retry aksi
  yang sama tanpa rekam ulang. Copy lama yang tidak akurat diganti
  (typed-only, no-audio-model, read-along). iOS/Expo Go/demo jujur
  tidak mendukung rekam/playback server.

## Verifikasi

- `npm run typecheck` (tsc strict) hijau.
- `npm test` hijau semua suite termasuk baru `test:speech` (13 tes:
  cache, base64, error mapping, split, parse, staged playback,
  playback-only tanpa izin mic web+native, recorder finite).
- Kotlin: kedua file modul tercompile dengan kotlinc 1.9.24 vs
  android.jar API 35 + expo-modules-core classes.jar. Gradle penuh
  tidak jalan di VM (daemon mati, memori VM penuh) — build APK
  tetap perlu dibuktikan di jalur build biasa.

## Batas jujur

- Belum terbukti di perangkat fisik / provider nyata: skor Azure dan
  suara Cartesia baru muncul bila provider dikonfigurasi admin;
  sebelum itu UI menampilkan 503 jujur, bukan skor karangan.
- Cache persisten native dibatasi 256 KB/entri (SecureStore);
  audio lebih panjang hanya cache memori sesi. Web 2 MB/entri.
- iOS belum punya modul audio native (sama seperti live voice).
