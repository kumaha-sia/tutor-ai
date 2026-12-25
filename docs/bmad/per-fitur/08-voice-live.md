# Per-fitur 08 — Voice live (24 Des 2026, malam WIB)

Stack VM (API 18190, web 18191, PG 55450). Dua kondisi dibuktikan:
(1) provider belum terkonfigurasi — kondisi nyata produksi saat ini,
key Gemini belum masuk admin; (2) harness `fakegemini` lokal
(127.0.0.1:18099, mode normal + fail_setup) + env dev
`GEMINI_LIVE_WS_URL`/`GEMINI_API_KEY` palsu di VM saja + mic palsu
Chromium (`--use-fake-device-for-media-stream`). Tidak ada klaim
perangkat fisik. Chromium 390×844 + 1440×900, light + dark (layar
aktif memang desain gelap). Tidak deploy, tidak push.

## Yang ditelusuri

Tutor home (mode, badge text/voice, Pro lock), setup (scenario,
difficulty, style, voice, accent, corrections, durasi — semua chip
diklik), Ready tanpa consent → agree → consent tersimpan, Start
dengan provider mati (penolakan jujur, quota utuh 600), Try again,
mic tidak ada/ditolak (tanpa reservasi), live dengan fake provider:
session_active, transkrip dua arah, mute/unmute (jam jalan terus),
toggle transkrip, klik ganda Start (satu sesi), End → processing →
results (menit terpakai/reservasi/dikembalikan/sisa dari server),
quota 600→420 saat reservasi 180, settle 13 dtk → 587, history
voice tercatat. Refresh tengah live → TutorHome, server menutup
sesi settle 6 dtk, quota tidak menggantung. Browser back tengah
live → Ready, settle sama. Quota rendah 30 dtk (ledger di-adjust di
DB VM): banner not-enough + API 403 QUOTA_EXHAUSTED; quota 120 dtk
minta 5 menit: banner capped. Provider fail_setup: sesi dibuat,
stream gagal sebelum audio, settle 0, pesan jujur. API: consent
403, mode/scenario sampah 400, difficulty sampah 422, detik negatif
422, replay idempotency = sesi sama, sesi aktif kedua 409, user lain
404, sesi reservasi tak terhubung kedaluwarsa → quota kembali penuh.
Offline emulasi Chromium tidak memutus WebSocket yang sudah terbuka
(elapsed jalan terus) — jalur putus nyata ditutup heartbeat/reaper
server + tes Go, bukan dibuktikan di sini.

## Temuan & perbaikan (0 kritis, 0 tinggi, 2 sedang, 4 rendah)

### PF08-S1 (sedang) Pilihan setup kosmetik: style/voice/accent tak pernah dikirim
Chip Guided/Free-flow, Warm/Calm/Energetic, American/British/
Australian bisa dipilih dan ditampilkan di ringkasan, tetapi
`createVoiceSession` hanya mengirim difficulty/corrections/mode/
scenario dan instruksi tutor server tidak mengenal ketiganya —
kontrol palsu. Perbaikan ujung-ke-ujung: klien mengirim
style/voicePersona/accent, server memvalidasi enum (422 bila
sampah), menyimpannya di setup sesi, dan `tutorInstruction`
memasukkannya (persona nada, aksen model, guided vs free-flow).

### PF08-S2 (sedang) Ready mengklaim "Leri is ready" tanpa tahu provider
Consent + quota dicek, ketersediaan provider tidak: dengan provider
mati layar tetap badge siap + bubble "Tap start and just talk",
baru gagal sesudah Start + izin mic. Perbaikan: endpoint
`GET /v1/voice/availability` (provider aktif + adapter + model valid
+ key + sisa budget harian untuk sesi minimum; tanpa nama
provider/model/key), Ready mengeceknya: badge/banner jujur
(not_configured vs budget_exhausted), Start nonaktif, bubble
menyesuaikan. OpenAPI ditambah (tes kontrak menangkapnya).

### PF08-R1..R4 (rendah)
- R1 Tombol Start nonaktif tanpa alasan terlihat (kartu consent di
  bawah fold). Label kini menyebut blocker: "Agree below to start" /
  "Not enough voice minutes" / "Voice tutor unavailable".
- R2 Ikon ellipsis di layar aktif ternyata End terselubung (tiga
  kontrol end). Kini toggle transkrip; chip Mute/End duplikat di
  bawah fold dihapus (footer sudah punya keduanya).
- R3 Hasil sesi tidak menyebut XP sama sekali (XP +10 hanya sesi
  ≥60 dtk). Server kini mengirim `xpEarned` dari ledger, hasil
  menampilkan baris XP jujur termasuk alasan 0.
- R4 Bubble demo Ready menyuruh "tap start and just talk" padahal
  demo diketik; kini "Type each spoken turn…".

## Design (screenshot dilihat sendiri)

Tutor home hero gradien violet-coral + Leri 3D kopi, kartu mode
bergantian tone, badge Pro coral; 1440 dark tanpa overflow, sidebar
rapi. Setup chip/choice besar terbaca. Ready kartu deep violet, Leri
lingkaran cincin, waveform, bubble. Aktif: header Live hijau, kartu
Leri, hero besar, waveform gradien, timer + sisa reservasi, bubble
learner gradien/Leri putih, footer mic merah besar + transkrip/end.
Results hero sunset confetti, kartu menit/reservasi/XP/sisa. Semua
playful premium, tidak flat/sempit; transkrip fake provider berulang
per frame adalah artefak harness (replyEvery=1), bukan UI.

## Bukti

- Screenshot (untracked): `08-tutor-home-390-light`,
  `08-setup-390-light`, `08-ready-consent-390-light`,
  `08-ready-agreed-390-light`, `08-active-unconfigured-390-light`,
  `08-active-live-390-light`, `08-active-muted-390-light`,
  `08-processing-or-results-390-light`, `08-results-390-light`,
  `08-mic-denied-390-light`, `08-refresh-midlive-390-light`,
  `08-back-midlive-390-light`, `08-offline-midlive-390-light`,
  `08-quota-low-390-light`, `08-quota-capped-390-light`, dan
  sesudah perbaikan `08fix-ready-consent-390-light` (unavailable),
  `08fix-active-live/muted/results-390-light`,
  `08fix-tutor-home-1440-dark`, `08fix-setup-1440-dark`.
- Verifikasi ulang: provider mati → badge/banner/Start
  "Voice tutor unavailable", tidak bisa start; fake provider →
  live, mute, settle 13 dtk quota 587, baris XP jujur di hasil.
- Tes regresi: Go `pf08_test.go` 2 tes (instruksi memuat
  style/persona/accent; availability not_configured tanpa bocor
  identitas provider, available dengan fake, setup sampah 422,
  xpEarned 0) — `go test ./...` hijau. Mobile
  `tests/pf08Voice.test.ts` 5 tes; `tsc` hijau; `npm test` penuh
  hijau 19 suite.

## Sisa jujur

- Provider produksi belum terkonfigurasi (key Gemini belum masuk
  admin): voice live nyata belum bisa jalan di produksi; yang
  terbukti adalah penolakan jujur + jalur penuh melawan fake
  provider. Audio/transkrip nyata, barge-in nyata, dan perangkat
  fisik (Android native module, iOS belum ada) tidak diklaim.
- Pronunciation scoring live belum terhubung — dinyatakan di layar
  aktif + hasil, tanpa skor karangan.
- Persona/accent bekerja lewat instruksi prompt; suara provider
  tetap konfigurasi admin (Kore), bukan per-pilihan pengguna.
- Emulasi offline Chromium tidak memutus WS terbuka; putus nyata
  mengandalkan heartbeat/idle/reaper server (tes Go).
