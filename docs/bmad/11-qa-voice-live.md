# 11 — QA Voice Live: Gemini Nyata Lewat Backend LERIVO

24 Des 2026 (07:05–07:09 WIB). Peran: QA (BMad). Yang dibuktikan:
sesi speaking **Gemini Live asli** — bukan fake — mengalir lewat backend
Go LERIVO (`POST /v1/voice/sessions` → proxy WebSocket → adapter Gemini
→ settle server), dua kali, masing-masing dua giliran percakapan.
Dua bug ditemukan dari bukti nyata dan diperbaiki + dites (commit
terpisah, lihat §5). Tidak di-push.

## 1. Metode (bisa diulang, tanpa rahasia di repo/log)

- Stack lokal: PostgreSQL 17 portable `127.0.0.1:55432`, database segar
  `lerivo_voice_qa` (migrate + seed; seed menaruh `gemini_live`
  priority 1, model `gemini-2.5-flash-native-audio-latest`, voice
  `Kore`, `cost_per_minute_micro_usd=13000`,
  `daily_budget_micro_usd=50000000`, tanpa API key tersimpan),
  Go `~/workspace/tools/go/bin` (1.27.5), backend `APP_ENV=dev`,
  `ADDR=:18080`.
- Key: wrapper Python sekali pakai di luar repo mengambil **surrogate**
  connector `custom.google-gemini` lewat `dynamic_credentials` dan
  men-exec backend dengan surrogate itu sebagai env `GEMINI_API_KEY`
  (override dev). Surrogate tidak pernah dicetak/disimpan di
  file/log/chat; log backend dipindai bersih (`hsurr` tidak ada).
  `GEMINI_LIVE_WS_URL` **tidak diset** — backend men-dial endpoint
  Gemini asli `wss://generativelanguage.googleapis.com/...BidiGenerateContent`
  dengan header `x-goog-api-key`, lewat `HTTPS_PROXY` egress yang
  menukar surrogate menjadi key asli.
- Klien uji (script sekali pakai di luar repo): register → coba sesi
  tanpa consent → consent → buat sesi (`requestedSeconds=180`,
  difficulty A1) → WS stream (subprotocol `lerivo-stream` + token
  sekali pakai) → diam 2,5 dtk mengamati tutor membuka duluan →
  kirim audio contoh Inggris PCM s16le 16 kHz mono
  (`live_input_16k.wav` evidence connector, 164.160 byte = 5,13 dtk,
  header WAV dibuang) sebagai frame biner 100 ms realtime + 1,5 dtk
  silence ekor untuk VAD, dua giliran (audio contoh yang sama) →
  `{"type":"end"}` → `GET /v1/voice/sessions/{id}`, ledger,
  subscription → pakai ulang token stream → admin kill switch
  (nonaktifkan kedua provider realtime, coba sesi baru, aktifkan lagi).
- Run 1 sebelum fix §5.1, run 2 sesudah fix dengan database segar
  (data dir PG lama di `/tmp` terhapus pembersihan tmp di tengah QA
  sesudah bukti run 1 tertangkap; PG dibangun ulang di port yang sama).

## 2. Hasil per langkah (kedua run sama kecuali angka sesi)

| Langkah | Hasil |
|---|---|
| `GET /v1/health` | 200 `{"status":"ok"}` |
| Register | 201; subscription free quota `availableSeconds=600` |
| Sesi sebelum consent | **403 `CONSENT_REQUIRED`**, tanpa reservasi |
| Consent `recording` | 200, policy `recording-v1` + teks retensi |
| `POST /v1/voice/sessions` | 201, `reservedSeconds=180`, quota tersisa 420; pindai respons: tidak ada `gemini`/`Kore`/`x-goog`/`hsurr` |
| WS stream handshake | `101 Switching Protocols` |
| Tutor membuka duluan? | **Tidak**: 2,5 dtk diam → 0 byte audio, 0 frame transkrip sebelum input learner (gap §6) |
| Token stream dipakai ulang | **401 Unauthorized** |
| Kill switch (kedua provider nonaktif) | sesi baru **503 `SERVICE_UNAVAILABLE`**; log server menyebut alasan `gemini_live:disabled,openai_realtime_mini:disabled`; sesudah diaktifkan lagi konfigurasi pulih |
| Admin providers | `gemini_live`: `adapterRegistered=true`, `apiKeyConfigured=true` (env dev), `apiKeyMasked=""`, `readyForLive=true`; `openai_realtime_mini`: `adapterRegistered=false`, `readyForLive=false` |

## 3. Angka sesi nyata

| Ukuran | Run 1 | Run 2 |
|---|---|---|
| WS connect → `session_active` (termasuk dial+setup Gemini) | 0,572 dtk | 0,489 dtk |
| Latensi audio tutor pertama dari **akhir ucapan** giliran 1 / 2 | 1,787 / 2,143 dtk | 2,338 / 2,832 dtk |
| Latensi sama dari akhir silence ekor 1,5 dtk | 0,287 / 0,643 dtk | 0,841 / 1,334 dtk |
| `turn_complete` dari akhir ucapan giliran 1 / 2 | 6,426 / 6,685 dtk | 7,375 / 7,599 dtk |
| Audio tutor diterima (PCM 24 kHz) | 447.360 byte = 9,32 dtk, 187 frame | 472.320 byte = 9,84 dtk, 200 frame |
| Durasi aktif server (`ended_at-started_at`) | 27,66 dtk | 29,71 dtk |
| Settle / release dari reservasi 180 | **28 / 152 dtk** | **30 / 150 dtk** |
| Quota free | 600 → **572** | 600 → **570** |
| Ledger | grant 600, reserve 180, settle 28, release 152 | grant 600, reserve 180, settle 30, release 150 |
| Biaya sesi tercatat | 6.066 micro-USD ($0,006066) | 6.500 micro-USD ($0,006500) |
| `provider_daily_spend` gemini_live | spent 6.066, reserved 0 | spent 6.500, reserved 0 |

Latensi gabungan 4 giliran: dari akhir ucapan rata-rata 2,28 dtk
(median 2,24), dari akhir silence ekor rata-rata 0,78 dtk (median
0,74). Angka pertama memuat 1,5 dtk silence yang memang dikirim klien
uji untuk VAD; klien nyata yang terus mengalirkan mikrofon akan
mengalami jeda VAD provider yang setara, bukan 1,5 dtk tetap.

Settle persis durasi server dibulatkan ke atas (27,66→28; 29,71→30),
tidak pernah melebihi reservasi, sisa quota kembali penuh. Biaya =
durasi × tarif konfigurasi (13.000 micro-USD/menit = $0,013/menit,
28×13000/60=6.066; 30×13000/60=6.500) dan ditandai
`cost_estimated=true` — **bukan** hitungan tarif token (gap §6).

## 4. Transkrip + usage tersimpan

Transkrip final dua arah tersimpan berurutan dengan offset sesi
(`GET` sesi = isi tabel; audio tidak disimpan di mana pun):

Run 1:
- learner @4.870–8.008 ms: "Hello, my name is. I want to practice speaking English with you today."
- tutor @9.153–10.257 ms: "Hello, Dimas! I am Leri. Nice to meet you. How are you today?"
- learner @17.209–20.530 ms: (audio contoh sama)
- tutor @21.952–23.053 ms: "It's good to meet you too, Dimas. What do you like to do in your free time?"

Run 2 tutor menjawab berbeda ("Hello, Dimas! That sounds great. What
do you usually do on Thursdays?" lalu "I know. Let's practice now.
What do you usually do on Thursdays?") — perilaku model nyata, bukan
rekaman fake. Nama "Dimas" hilang dari transkrip learner (audio
sintetis flite) tetapi terdengar tutor; artefak sintesis yang sudah
dicatat di evidence connector, perlu dicek ulang dengan suara manusia.

Usage token tercatat per event (`provider_usage_events`, raw utuh)
dan di baris sesi (`model`/`voice`/`prompt_template_version=
lerivo-tutor-v1` ikut tersimpan):

| Event | promptTokenCount | audio masuk | audio keluar | totalTokenCount |
|---|---|---|---|---|
| Run 1 giliran 1 | 549 (teks 548 + audio 1) | 1 | 122 | 671 |
| Run 1 giliran 2 | 864 (teks 852 + audio 12) | 12 | 119 | 983 |
| Run 2 giliran 1 | 549 (teks 548 + audio 1) | 1 | 131 | 680 |
| Run 2 giliran 2 | 869 (teks 857 + audio 12) | 12 | 125 | 994 |

## 5. Bug ditemukan dari bukti nyata → diperbaiki + dites

1. **Slot registry tertahan close handshake** (`18041f4`). Run 1:
   kill switch sesudah sesi selesai normal melaporkan
   `killedActiveSessions=1` — sesi yang sudah settle terhitung
   terpotong. Sebab: `finish()` memblokir sampai 5 dtk di
   `conn.Close()` menunggu balasan close handshake dari klien uji
   yang tidak membalas, slot registry + goroutine handler tertahan.
   Fix: `finish()` menghapus sesi dari registry sebelum menutup
   socket dan memakai `CloseNow` (`session_ended` sudah terkirim);
   adapter Gemini juga `CloseNow`. Tes regresi klien raw yang
   mengabaikan close: **gagal sebelum fix, lulus sesudahnya**.
   Run 2 nyata membuktikan `killedActiveSessions=0` pada kedua
   penonaktifan.
2. **Output token usage mengecil** (`5833e88`). Tabel §4 membuktikan
   `usageMetadata` Gemini: prompt kumulatif (audio 1→12) tetapi
   `responseTokensDetails` **per giliran** (122 lalu 119; 131 lalu
   125), total = prompt kumulatif + respons giliran ini. Kode lama
   menyimpan laporan terbaru sehingga `output_audio_tokens` sesi
   turun. Fix: output diakumulasi per event (duplikat seq tidak
   dobel), input/total tetap laporan terbaru (run 2 seharusnya
   output 256, bukan 125), komentar kontrak dibetulkan, ada tesnya.
   Baris sesi run 1–2 di database QA masih angka lama; event raw
   utuh sehingga bisa dihitung ulang.

Quota habis dan kill switch memutus sesi **aktif** tidak diulang
secara live (menghabiskan 600 dtk / memutus sesi berbayar hanya untuk
bukti): keduanya tercakup tes fake yang hijau —
`TestVoiceQuotaExhaustedRejected`, `TestVoiceKillSwitchDisconnectsActive`,
`TestVoiceCutoffAndWrapUp`, `TestVoiceProviderFailureSettlesZero` —
dan penolakan sesi baru saat kill switch terbukti live di §2.

## 6. Gap jujur (belum terbukti / belum ada)

- **Perangkat fisik belum terbukti**: klien uji adalah script PCM di
  VM ini. Mikrofon OS, audio native iOS/Android, AEC speaker,
  interupsi telepon, latar belakang — belum ada buktinya. Wiring
  mobile speaking (Expo web) pekerjaan terpisah, bukan bukti QA ini.
- **Barge-in nyata belum diuji**: menyela tutor di tengah bicara pada
  sesi Gemini asli belum dilakukan; yang terbukti hanya normalisasi
  event `interrupted` adapter terhadap fake server
  (`TestGeminiAdapterAgainstFakeServer`, mode interrupt). Antrean
  putar klien yang dibuang saat interupsi belum terbukti end-to-end.
- **Tutor tidak membuka duluan**: 2,5 dtk diam sesudah
  `session_active` tidak menghasilkan sapaan (kedua run). Persona
  `lerivo-tutor-v1` tidak memicu giliran pembuka; learner harus
  bicara dulu. Bila produk menginginkan tutor menyapa, perlu injeksi
  giliran awal yang aman + uji tersendiri.
- **Biaya masih estimasi durasi**, bukan tarif token: usage token
  tercatat, tetapi `cost_micro_usd` = durasi × tarif konfigurasi
  dengan `cost_estimated=true`. Rekonsiliasi biaya token nyata vs
  estimasi (story V3.4/V6.4) belum dikerjakan; tarif $0,013/menit
  adalah asumsi konfigurasi seed, bukan tagihan terverifikasi.
- **Sesi panjang belum diuji live**: bukti ini 2×~30 dtk, bukan smoke
  5/10 menit story V6.4; batas durasi provider, `goAway`, resume
  sesi, dan latensi p95 beban belum terukur. Latensi di sini 4
  giliran dari satu VM, bukan statistik produksi.
- Input adalah suara sintetis yang sama dua giliran; kualitas
  transkrip suara manusia, aksen Indonesia, dan kebisingan belum
  dinilai. Key lewat override env dev + surrogate connector, bukan
  key admin terenkripsi di `provider_configs` (jalur itu tercakup
  tes `TestVoiceTokenExpiryReaperAndEncryptedKey`).
- Belum di-push; commit lokal saja. CI GitHub belum menjalankan ini.

## 7. Tes regresi

- `gofmt -l .` kosong · `go vet ./...` bersih.
- `go test ./... -count=1` dengan
  `TEST_DATABASE_URL=postgres://postgres@127.0.0.1:55432/lerivo_voice_qa_test`
  (sslmode disable): semua paket `ok`, 28 tes PASS, 0 FAIL/SKIP
  (termasuk 2 tes baru §5).
- Mobile: `apps/mobile` `tsc --noEmit` bersih (exit 0).

## 8. Screenshot D4/D5/D7 + katalog tutor yang hilang (24 Des 2026)

Stack: backend lokal `:18080` (`GEMINI_LIVE_WS_URL` → `cmd/fakegemini`
`:18099`, key dev dummy), Expo web **mode API**
(`EXPO_PUBLIC_API_URL=http://127.0.0.1:18080/v1`, export `--clear` —
Metro meng-cache env yang ter-inline, bundle lama menunjuk port mati),
Chromium headless fake media device
(`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`),
390×844. Script: `apps/mobile/docs/screenshots/qa-voice/capture.mjs`.
Hasil di `apps/mobile/docs/screenshots/qa-voice/`:

- `D4-voice-ready.png` — gerbang consent (`recording-v1`, tombol
  "I agree — enable voice", Start speaking nonaktif sebelum setuju).
- `D4-voice-ready-quota.png` — baris quota server "10 min 0 sec this
  period" (consent + quota tidak muat satu frame 390×844 bersama
  footer, jadi dua frame).
- `D5-voice-active.png` — sesi live, transkrip dua arah tampil
  ("Hello tutor, I want to practice." / "Hello! Let's practice
  speaking." — teks fake server, berulang per frame audio; script
  mute sesudah ±0,7 dtk audio lalu unmute sebelum capture).
- `D7-voice-results.png` — hasil server: durasi 00:03, 3 dtk terpakai,
  reservasi 5 mnt, 4 mnt 57 dtk kembali, sisa 9 mnt 57 dtk.

**Temuan yang memblokir, sudah diperbaiki**: alur UI API-mode tidak
bisa mencapai D4 sama sekali — backend belum punya
`GET /v1/tutor/modes|scenarios|scenarios/{id}` (kontrak `04` §6),
sehingga D1 "Practice modes" error 404 dan D4 tidak pernah bisa mulai
(`canStart` butuh data skenario). QA §1–7 berbasis script API tidak
menangkap ini. Fix: migrasi `0003_tutor_catalog` (tabel
`tutor_modes`/`tutor_scenarios`, tanpa system prompt), seed 6 mode +
6 skenario starter yang sama dengan seed demo mobile, 3 handler auth,
OpenAPI, tes `TestTutorCatalog`. Sesudah fix alur penuh
register → Speak → Free Talk → setup → D4 consent → D5 live → D7
berjalan di browser tanpa mengubah desain.

Verifikasi akhir sesudah fix: `gofmt -l .` kosong, `go vet ./...`
bersih, `go test ./... -count=1` (TEST_DATABASE_URL
`lerivo_voice_qa_test`) semua paket `ok`, **29 tes PASS** 0 FAIL/SKIP,
mobile `tsc --noEmit` bersih.

Gap yang tetap: screenshot memakai fake Gemini + mic palsu Chromium,
bukan Gemini asli/perangkat fisik (§6 tetap berlaku); endpoint lain
yang masih 404 dari mobile (mis. `/vocabulary`, `/conversations`)
di luar irisan voice ini.
