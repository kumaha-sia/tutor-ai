# 09 — Arsitektur Voice Live Gemini (BMad Architect)

Pasangan `08-prd-voice-live.md` (kebutuhan) dan `10-stories-voice-live.md`
(story). Menghormati `03-architecture.md` (adapter per kemampuan §9,
quota §8, persona §9.3, rahasia §9.4) dan menyesuaikannya ke dua fakta:
transport irisan ini **WebSocket ter-proxy Go** (bukan LiveKit dulu,
`08` §3.4) dan kode yang sudah jalan (`quota.go`, `admin.go`, seed
`store.go` — inventaris gap di `08` §7). Penanda
`[NEEDS CLARIFICATION]`/`[ASSUMPTION]` mengikuti `KEPUTUSAN_TERBUKA.md`.
Nama model/field persis Gemini Live **tidak dikunci di sini**; ia
diverifikasi spike V0 (`10`) dan hanya hidup di dalam adapter.

## 1. Ringkasan keputusan

| Hal | Keputusan |
|---|---|
| Transport | Mobile ↔ Go WebSocket (TLS); Go ↔ Gemini Live WebSocket. Go meneruskan audio dua arah, tidak menyimpan audio |
| Audio | PCM 16-bit little-endian mono; **16 kHz mobile→tutor, 24 kHz tutor→mobile**; frame biner = audio, frame teks JSON = kontrol |
| Adapter | Satu interface kemampuan `realtime_conversation` di Go; `gemini_live` implementasi pertama. Domain voice tidak tahu vendor |
| Key provider | Hanya di server: terenkripsi AES-256-GCM di `provider_configs` (sudah ada), didekripsi sesaat oleh adapter saat membuka sesi. Mobile tidak pernah menerimanya |
| Token sesi | Sekali pakai, terikat `sessionId`+pengguna, umur sambung `[ASSUMPTION]` 60 detik, hash disimpan server, dikirim bukan lewat query string |
| Quota | Reservasi atomik yang sudah terbukti (maks 900 dtk, min 60, satu aktif); jam berjalan saat sesi aktif; cutoff = server menutup kedua WebSocket |
| Settle quota | Durasi aktif terukur server, cap reservasi, sisa release. Klaim durasi mobile tidak dipakai |
| Biaya provider | Estimasi seluruh reservasi ditahan di muka di pagar harian (sudah ada); aktual dari usage token provider, estimasi ditandai bila usage hilang |
| Transkrip | Segmen dua arah disimpan terikat sesi+learner; audio tidak disimpan |
| Fallback | Routing priority admin, hanya provider enabled + beradapter + berkey + di bawah pagar; selain itu tolak jujur. Adapter OpenAI belum ada |
| Kill switch | Nonaktif = tolak sesi baru; semua nonaktif = putus sesi aktif kemampuan itu + settle titik potong |
| Skala | Satu instance API memegang sesi stateful di memori; batas sesi konkuren terkonfigurasi. Multi-instance butuh ADR (risiko §12) |

Prinsip tidak ditawar: mobile untrusted; deny-by-default; ledger
append-only; rahasia tidak ke mobile/log/audit; AI/provider tidak
memutuskan entitlement; tidak ada fallback palsu.

## 2. Topologi runtime

```
┌─────────────┐  HTTPS /v1 (buat sesi, hasil)  ┌──────────────────────────────┐
│ Mobile RN / │ ─────────────────────────────► │ services/api (Go monolith)   │
│ Expo web    │                                │  httpapi: auth, quota, admin │
│ (untrusted) │  WSS /v1/voice/sessions/{id}/  │  voice: sesi, proxy, token   │
│             │ ◄═══ stream (PCM + kontrol) ═► │  provider: adapter Gemini    │
└─────────────┘                                └──────┬───────────────┬───────┘
                                                      │ WSS (key      │
                                                      │  server saja) ▼
                                               ┌─────────────┐  PostgreSQL
                                               │ Gemini Live │  (state kanonis:
                                               └─────────────┘   ledger, sesi,
                                                                 transkrip, usage)
```

- Mobile bicara ke **satu** tempat: API Go. Tidak ada koneksi mobile ke
  Google, tidak ada ephemeral token provider di mobile pada irisan ini
  (berbeda dari rancangan LiveKit `03` §2 — di sana token transport
  diterbitkan Go; di sini Go sendiri transportnya).
- Setiap sesi aktif = 2 koneksi WebSocket + goroutine pompa dua arah +
  entri registry sesi di memori proses. PostgreSQL tetap sumber
  kebenaran quota/sesi/transkrip; registry hanya untuk memutus sesi
  aktif (kill switch/cutoff) pada instance yang sama.
- Bandwidth proxy: uplink 16 kHz×2 byte = 32 KB/dtk, downlink 48 KB/dtk
  per sesi sebelum overhead — kecil per sesi, tetapi biaya egress dan
  file descriptor tumbuh linear dengan konkurensi; batas konkuren §10.

## 3. Interface adapter per kemampuan

Package `provider` (baru; hari ini logika provider masih di `httpapi`
— pemisahan package mengikuti `03` §3 sejauh irisan ini menyentuhnya,
tanpa refactor besar-besaran di luar jalur voice). Domain voice memanggil
kemampuan, bukan vendor:

```go
// Konseptual — bentuk persis diputuskan saat implementasi V0/V2.
type RealtimeAdapter interface {
    ProviderKey() string // "gemini_live"
    // Buka sesi provider dengan bundel konteks dari Go (§5).
    // Key didekripsi adapter dari konfigurasi; tidak keluar package.
    Open(ctx context.Context, cfg ProviderConfig, setup SessionSetup) (ProviderSession, error)
}

type ProviderSession interface {
    SendAudio(pcm16k []byte) error          // frame learner
    Events() <-chan ProviderEvent           // ternormalisasi, di bawah
    SendText(text string) error             // mis. arahan wrap-up (bila spike membuktikan aman)
    Close(reason string) error              // idempoten
}

type ProviderEvent struct {
    Kind string // audio | transcript_in | transcript_out |
                // interrupted | turn_complete | usage | error | closed
    AudioPCM24k []byte
    Text        string
    Final       bool   // segmen transkrip final vs parsial
    Usage       *Usage // token audio masuk/keluar (kumulatif/delta sesuai provider)
    Err         error
}
```

Aturan adapter:

1. **Semua kekhasan Gemini** (endpoint, bentuk pesan setup, encoding
   audio di dalam pesan provider, nama field transkripsi/usage/
   interupsi, batas sesi provider) hidup di implementasi `gemini_live`
   dan tidak bocor ke domain/mobile. Hasil spike V0 mengubah isi
   adapter, bukan kontrak mobile — persis janji `03` §15.4.
2. **Registry adapter** memetakan `provider_key` → adapter yang
   terdaftar di binary. Routing (§8) hanya mempertimbangkan provider
   yang ada di registry; baris konfigurasi `openai_realtime_mini` tanpa
   adapter adalah konfigurasi masa depan, bukan fallback yang bisa
   dipilih diam-diam.
3. Kemampuan lain (`pronunciation_assessment`, `tts_material`) tetap
   konfigurasi saja di irisan ini; interface-nya tidak dibangun
   seremonial sebelum ada implementasi pertama masing-masing.
4. Event tidak dikenal dari provider diabaikan + dicatat metrik, tidak
   menjatuhkan sesi; event error provider mengakhiri sesi dengan alasan
   tercatat (§7).

## 4. Protokol mobile ↔ Go (kontrak kita, stabil terhadap ganti provider)

### 4.1 Buat sesi (REST)

`POST /v1/voice/sessions`, Bearer + `Idempotency-Key` wajib.
Body setup minimal `[ASSUMPTION]`: `{difficulty, correctionStyle,
requestedSeconds?}` — divalidasi enum server; field provider/model/
system prompt dari klien ditolak (unknown field). Respons `201`:

```json
{
  "sessionId": "0190…", "reservationId": "0190…",
  "streamUrl": "wss://<host>/v1/voice/sessions/0190…/stream",
  "streamToken": "<sekali pakai>", "streamTokenExpiresAt": "…",
  "reservedSeconds": 600, "maxDurationSeconds": 600,
  "quota": { "availableSeconds": 0, "resetDate": "2027-01-01" },
  "audio": { "inputSampleRateHz": 16000, "outputSampleRateHz": 24000,
             "encoding": "pcm_s16le", "channels": 1 }
}
```

Error mengikuti katalog `04` §1.2: `403 CONSENT_REQUIRED`,
`403 QUOTA_EXHAUSTED` (+`resetDate`), `409 SESSION_ALREADY_ACTIVE`,
`503 PROVIDER_BUDGET_EXHAUSTED`, `503 SERVICE_UNAVAILABLE` (kill
switch / konfigurasi belum lengkap / batas konkuren), `429 RATE_LIMITED`.

Endpoint reservasi lama (`/voice/reservations…`) tidak menjadi kontrak
mobile baru; ia mesin internal yang dipakai jalur sesi. Settle oleh
klien untuk sesi live ditolak (`08` §7.1) — penghapusan/penolakan route
itu story eksplisit di `10`, dengan test regresi.

### 4.2 Stream (WebSocket)

- **Auth sambung**: token sesi dikirim sebagai subprotocol
  (`Sec-WebSocket-Protocol`) atau frame kontrol pertama dalam
  `[ASSUMPTION]` 5 detik — **bukan query string** (bocor ke log proxy).
  Server memeriksa hash token, ikatan sesi+pengguna, kedaluwarsa, dan
  menandainya terpakai atomik; token sama dipakai lagi → tolak.
  Origin diperiksa untuk klien web; rate limit percobaan sambung.
- **Frame biner** = audio PCM mentah satu arah sesuai §1. Ukuran frame
  dibatasi (mis. ≤64 KB); frame biner dari mobile selain PCM 16 kHz
  tidak bisa dideteksi server secara isi — format adalah kontrak klien,
  penyimpangan menghasilkan audio rusak, bukan celah quota (quota
  dihitung waktu, bukan byte).
- **Frame teks JSON** = kontrol. Server→mobile:
  `session_active {reservedSeconds, endsAt}`, `transcript {speaker,
  text, final}`, `tutor_speaking`, `interrupted` (mobile membuang
  antrean putar tutor), `wrap_up {secondsLeft}`, `session_ended
  {reason, settledSeconds, quota}`, `error {code, message}`.
  Mobile→server: `end` (akhiri sopan), `mute`/`unmute` (status saja;
  server tetap menghitung waktu sesi aktif). Klaim durasi/quota dari
  mobile diabaikan.
- **Chunking** `[ASSUMPTION]`: mobile mengirim ±40 ms per frame
  (1.280 byte @16 kHz); server meneruskan apa adanya ke adapter tanpa
  re-encode. Downlink diteruskan per event audio provider; mobile
  memutar dengan jitter buffer kecil dan membuangnya saat `interrupted`.
- Backpressure: antrean per arah terbatas; mobile yang lambat membaca
  tidak boleh menahan goroutine tanpa batas — frame audio tutor yang
  tertinggal jauh dibuang (audio basi tidak berguna) dan dicatat metrik,
  sesi tidak digantung.

### 4.3 Hasil sesi (REST)

`GET /v1/voice/sessions/{id}` (milik sendiri; milik orang lain 404):
status, alasan berakhir, durasi aktif, detik terpotong, sisa quota,
transkrip segmen final berurutan. Bentuk D7 kontrak `04` §6.3 dipakai
sejauh subset ini ada; `summary`/`feedback`/`xpEarned` **tidak**
dikarang — absen sampai irisan feedback dibangun.

## 5. Bundel konteks & persona (kepemilikan Go — menjawab #6)

Saat sesi dibuka, Go menyusun setup provider dari:

- **Template instruksi tutor berversi** milik repo (persona LERIVO:
  tutor speaking suportif, koreksi sesuai gaya, penjelasan singkat,
  membuka percakapan, menutup sopan saat diarahkan wrap-up). Versi
  template dicatat di baris sesi (provenance). Admin-editable prompt
  (`prompt_templates` rancangan `03`) menyusul; irisan ini tidak
  membangun UI/endpoint prompt.
- **Level & gaya koreksi** dari setup sesi + profil (level pengakuan
  sendiri selama `estimatedLevel` belum tersambung — dinyatakan).
- **Memori belajar seminimal mungkin**: irisan ini **tidak** mengirim
  riwayat/transkrip lama ke provider. Ringkasan memory adalah keputusan
  privasi tersendiri (#1/#10); ketiadaannya dinyatakan, bukan ditambal
  diam-diam. Tidak ada data pengguna lain dalam konteks, pernah.
- Bahasa penjelasan mengikuti preferensi yang tersimpan bila ada;
  keputusan bahasa UI produk #7 tetap terbuka.

## 6. Siklus hidup sesi & aliran quota

```
reserved ──token dipakai, Gemini setup OK, audio pertama──► active
   │                                                          │
   │ token kedaluwarsa / tak tersambung                       ├─ sisa ≤60 dtk ─► wrap_up (tetap active)
   ▼                                                          ├─ reservasi habis ─► cutoff
expired (settle 0, release penuh)                             ├─ mobile end / putus ─► ended
                                                              ├─ provider error ─► failed
                                                              └─ kill switch ─► cutoff
```

Aliran persisnya:

1. **Reserve** (transaksi DB, memakai ulang mesin `quota.go`):
   kunci baris pengguna (serialisasi yang sudah ada) → entitlement →
   cek satu aktif → saldo → routing+pagar (§8) → baris reservasi +
   ledger `reserve` + tahan estimasi biaya → baris `voice_sessions`
   (`reserved`) → token sesi (hash). Gagal di titik mana pun sesudah
   reserve (mis. konfigurasi ternyata tak lengkap) → release penuh,
   tidak ada quota tertinggal.
2. **Connect**: mobile menyambung dengan token → server membuka sesi
   Gemini lewat adapter (dekripsi key sesaat) → setup persona →
   `session_active`. Jam quota mulai di sini (`started_at` server).
   Gagal membuka Gemini sebelum audio tutor pertama → sesi `failed`,
   settle 0, release penuh, estimasi biaya dilepas.
3. **Active**: pompa audio dua arah; event transkrip final ditulis
   sebagai segmen (parsial hanya diteruskan ke UI, tidak disimpan);
   event usage dicatat (§7 biaya); heartbeat reservasi diperbarui
   server berkala `[ASSUMPTION]` tiap 15 detik selama koneksi hidup
   (TTL 90 detik tetap jendela mati); timer cutoff di server dari
   `started_at + reservedSeconds`.
4. **Wrap-up** pada sisa ≤60 detik (atau separuh reservasi bila
   reservasi <120 detik): frame `wrap_up` ke mobile; arahan teks ke
   tutor hanya bila spike membuktikan injeksi tengah sesi tidak
   merusak percakapan — bila tidak terbukti, wrap-up hanya UI + tutor
   berhenti di cutoff. Ini keputusan spike, bukan asumsi diam-diam.
5. **End/cutoff/failed**: tutup kedua WebSocket → hitung durasi aktif
   server → `closeReservation` yang sudah ada (settle cap reservasi +
   release sisa + ledger + spend) diperluas sumber biayanya (§7) →
   sesi ditutup dengan alasan → frame `session_ended` bila mobile
   masih tersambung. Idempoten: end ganda, webhook susulan, dan reaper
   yang balapan menghasilkan tepat satu settle (invariant sekarang).
6. **Reaper berkala** (baru, menutup gap lazy `08` §7.8): tiap
   `[ASSUMPTION]` 30 detik menutup reservasi `reserved` yang tokennya
   kedaluwarsa (settle 0) dan sesi `active` tanpa heartbeat melewati
   TTL (settle sampai heartbeat terakhir) — termasuk yatim sesudah
   restart proses, yang registry memorinya hilang tetapi baris DB-nya
   tidak. Satu instance: ticker di proses API; worker terpisah
   mengikuti rancangan `03` §11 bila nanti perlu.

Diam/idle: tidak ada frame audio learner dan tidak ada audio tutor
selama `[ASSUMPTION]` 60 detik → peringatan UI, 30 detik berikutnya
sesi diakhiri sopan (`end_reason=idle`) dan settle sampai titik itu.
Ambang diukur/disetel dari smoke; tujuannya quota pengguna dan biaya
tidak terbakar oleh sesi yang ditinggal, tanpa memutus learner yang
sedang berpikir menyusun kalimat.

## 7. Settle & biaya dari usage nyata

Dua angka berbeda, tidak dicampur (pemisahan `03` §8.2.6 dipertahankan):

- **Quota learner (detik)** = durasi aktif terukur jam server,
  `ceil`, cap reservasi. Bukan dari token provider, bukan dari klaim
  mobile, bukan dari byte audio.
- **Biaya provider (micro-USD)** = usage token Gemini yang dilaporkan
  di stream (audio masuk/keluar) × tarif per token tercatat di
  konfigurasi provider. Konfigurasi biaya diperluas dari sekadar
  `cost_per_minute_micro_usd` (estimasi pagar) dengan tarif token
  `[ASSUMPTION]` kolom/JSON konfigurasi — bentuk persis mengikuti field
  usage hasil spike. Event usage disimpan mentah ter-normalisasi
  (sesi, urutan, token masuk/keluar, biaya hitung) agar bisa diaudit
  dan dihitung ulang bila tarif dikoreksi.
- `provider_daily_spend`: estimasi ditahan saat reserve (sudah ada);
  saat settle, estimasi dilepas dan aktual masuk (pola
  `closeReservation` sekarang, sumber aktualnya diganti dari
  `used × costPerMinute` menjadi biaya usage). Usage hilang →
  aktual = estimasi durasi dan ditandai `estimated`; selisih
  estimasi-vs-aktual per sesi/hari terlihat admin dan jadi bahan
  mengoreksi `cost_per_minute` serta angka quota plan.
- Tarif yang dipakai adalah tarif konfigurasi **saat sesi berjalan**
  disalin ke baris sesi/usage, bukan tarif settle-time yang bisa sudah
  diubah admin di tengah sesi (memperbaiki perilaku sekarang yang
  membaca tarif saat settle).
- Webhook generik HMAC yang sudah ada tetap untuk provider berwebhook;
  ia tidak dipakai Gemini dan tidak boleh double-settle (idempotensi
  `closeReservation` + `webhook_events` dipertahankan).

## 8. Routing, pagar biaya, kill switch, fallback

- Urutan routing = `priority` admin (sudah ada), disaring:
  `enabled` ∧ adapter terdaftar ∧ key terisi ∧ model terisi ∧
  pagar harian > 0 `[ASSUMPTION 08 §4.6]` ∧
  `spent + reserved + estimasi sesi ≤ pagar`. Provider pertama yang
  lolos dipilih; `on_budget_exceeded=reject` menghentikan pencarian
  (semantik sekarang dipertahankan dan didokumentasikan ke admin),
  `fallback` lanjut ke berikutnya. Tidak ada yang lolos →
  `503 PROVIDER_BUDGET_EXHAUSTED` (kena pagar) atau
  `503 SERVICE_UNAVAILABLE` (kill switch/konfigurasi), tanpa ledger
  tertinggal.
- Karena estimasi **seluruh** reservasi ditahan di muka, pagar tidak
  bisa jebol di tengah sesi oleh sesi yang sama; sesi konkuren lain
  melihat tahanan itu (transaksi + lock baris spend yang sudah ada).
  Perpanjangan reservasi di tengah sesi tidak ada di irisan ini —
  batas sesi adalah reservasi awal.
- **Paksa pindah tanpa deploy**: ubah priority/enabled/model/key
  berlaku untuk sesi berikutnya pada proses yang sama (konfigurasi
  dibaca per pembuatan sesi; tidak ada cache yang menahan perubahan
  admin melewati sesi berikutnya). Sesi berjalan tidak dipindah.
- **Kill switch**: `enabled=false` pada satu provider → sesi baru
  tidak memilihnya; sesi aktifnya berjalan sampai selesai normal.
  Semua provider kemampuan nonaktif → sesi aktif kemampuan itu diputus
  dari registry (tutup WebSocket, settle titik potong) dan respons
  admin menyebut berapa sesi dipotong. Ini perilaku darurat yang
  disengaja dan teraudit.
- Rotasi key di tengah sesi tidak memengaruhi sesi berjalan; sesi
  berikutnya memakai key baru.

## 9. Skema tambahan (migrasi baru, mengikuti konvensi `03` §5)

| Tabel | Isi kunci |
|---|---|
| `voice_sessions` | `id`, `user_id`, `reservation_id` FK unik, `capability`, `provider_key`, `model`, `prompt_template_version`, `setup jsonb` (difficulty/correction), `status` (`reserved/active/ended/cutoff/failed/expired`), `end_reason`, `stream_token_hash`, `stream_token_expires_at`, `stream_token_used_at`, `started_at`, `ended_at`, `active_seconds`, `settled_seconds`, `cost_micro_usd`, `cost_estimated bool`, tarif tersalin |
| `voice_transcript_segments` | `id`, `voice_session_id` FK, `speaker` (`learner/tutor`), `text`, `started_offset_ms`, `ended_offset_ms`, `source` (`provider`), `created_at`; indeks `(voice_session_id, started_offset_ms)` |
| `provider_usage_events` | `id`, `voice_session_id` FK, `provider_key`, `seq`, `input_audio_tokens`, `output_audio_tokens`, `cost_micro_usd`, `raw jsonb` teredaksi seperlunya, `received_at`; unik `(voice_session_id, seq)` untuk idempotensi |
| `consents` | `id`, `user_id`, `kind` (`recording`), `granted bool`, `policy_version`, `recorded_at`, `source`; append-only, status terkini = baris terakhir per kind |

`quota_reservations`/`quota_ledger`/`provider_configs`/
`provider_daily_spend`/`audit_log` dipakai ulang apa adanya sejauh
mungkin; perubahan kolom hanya yang disebut §7 (tarif token) dan
status reservasi yang sudah mencakup `settled/expired/cutoff`.
Tidak ada tabel rekaman audio. Transkrip ikut terhapus bersama akun
pada jalur hapus akun kelak (FK cascade dalam agregat pengguna).

## 10. Keamanan, privasi, batas operasi

- Deny-by-default: buat sesi/hasil butuh Bearer valid + kepemilikan;
  stream butuh token sesi sekali pakai; admin tetap role admin +
  audit (MFA admin tetap gap gerbang rilis, `07` §6.9 — tidak diklaim
  ada).
- Rate limit buat sesi per akun + per IP (endpoint mahal,
  `SECURITY_GATE.md`); batas sesi konkuren global terkonfigurasi
  `[ASSUMPTION]` awal 20, di atasnya `503` jujur + `Retry-After`,
  bukan antre diam-diam. Angka final dari test beban A11 (`08` §5).
- Log terstruktur tanpa key, token, audio, atau isi transkrip;
  `session_id`/`user_id`/`request_id`, durasi, alasan berakhir, token
  usage, biaya — itu saja. Alert log: pagar 80%/100%, biaya sesi di
  luar kewajaran, lonjakan `failed` provider.
- TLS di semua jalur publik (WSS); konfigurasi production menolak
  placeholder seperti sekarang, ditambah menolak mengaktifkan sesi
  live tanpa encryption key/webhook secret yang benar.
- Data ke provider seminimal mungkin: audio live + setup persona/level
  sesi ini. Tidak ada email, nama akun, riwayat, atau data pengguna
  lain yang dikirim sebagai konteks.

## 11. Jalan ke LiveKit nanti (yang tetap, yang berubah)

Tetap: interface adapter per kemampuan, reservasi/ledger/pagar,
consent, transkrip+hasil, persona milik Go, kontrak REST buat/hasil
sesi, layar mobile. Berubah: kaki transport mobile (WebRTC LiveKit +
token room dari Go menggantikan stream PCM ke Go), tempat pompa audio
(agent LiveKit), dan penegakan cutoff (tutup room/agent + heartbeat
tetap milik Go). Pemicu pindah yang terukur: konkurensi melewati
batas proxy satu instance, kualitas audio perangkat fisik (jitter/AEC)
tidak memadai lewat WebSocket, atau kebutuhan resume/reconnect yang
terbukti dari beta. Sampai pemicu itu ada, LiveKit tidak dibangun —
dan irisan ini tidak mengklaim manfaatnya.

## 12. Risiko & mitigasi

| Risiko | Dampak | Mitigasi di rancangan ini |
|---|---|---|
| Model/field Gemini berubah cepat (preview) | Adapter rusak, sesi gagal | Semua kekhasan di adapter; model dari konfigurasi admin; spike V0 verifikasi + catat; error provider = sesi `failed` settle jujur, bukan gantung |
| Biaya nyata ≫ estimasi $0.013/mnt (konteks terkirim ulang, sesi panjang) | Margin strategi volume jebol | Pagar harian ditahan di muka; biaya token nyata dicatat per sesi; laporan A9 sebelum quota/harga dikunci; batas sesi 900 dtk |
| WebSocket proxy: jitter, tanpa AEC native, putus = sesi berakhir | Pengalaman speaking kasar, terutama speaker perangkat fisik | Dinyatakan sebagai batas irisan; barge-in via event interupsi + buang antrean; bukti web dulu; pemicu LiveKit §11 |
| Satu instance stateful | Restart memutus semua sesi aktif; tidak bisa scale horizontal | Reaper menutup yatim dari DB dengan settle heartbeat terakhir; batas konkuren; multi-instance = ADR tersendiri, bukan tambalan |
| Quota terbakar saat diam/ditinggal | Learner kehilangan menit, biaya jalan | Idle warning + auto-end §6; wrap-up + cutoff server; settle 0 bila tak pernah aktif |
| Transkrip provider tidak lengkap/salah dengar aksen Indonesia | Caption/hasil menyesatkan, feedback kelak salah | Transkrip dilabeli sumber provider; tidak dipakai menilai pronunciation; kualitas transkrip diukur di smoke (A1/A9), bukan diklaim |
| Key bocor lewat log/respons/bundle | Tagihan pihak lain, insiden | Key hanya didekripsi di adapter; pindai otomatis A2; token sesi sekali pakai bukan query string; audit tanpa rahasia |
| Fallback dikira ada padahal adapter OpenAI belum dibangun | Admin mengandalkan cadangan kosong saat Gemini tumbang | Registry adapter menyaring routing; UI/API admin menyatakan provider tanpa adapter; tolak jujur |
| Segmen/retensi (#1/#10) belum diputuskan | Risiko privasi bila dibuka umum | Beta tertutup; consent eksplisit; audio tidak disimpan; transkrip terikat akun; gerbang rilis tetap |
| Penyalahgunaan sesi (bot, berbagi akun) membakar pagar harian | Biaya + quota | Rate limit per akun/IP, satu sesi aktif, pagar harian, batas konkuren, kill switch |

## 13. Strategi testing (bukti, bukan klaim)

| Lapis | Isi |
|---|---|
| Unit | State machine sesi, hitung settle/cap, routing saring adapter/pagar, token sekali pakai, idle/wrap-up timer (jam palsu) |
| Integrasi DB | Reserve→active→settle/release ledger utuh; konkurensi buat sesi; reaper yatim; consent gate; kepemilikan transkrip 404 |
| Fake adapter | Provider palsu berlabel test mengemudikan seluruh jalur WebSocket: audio dua arah, transkrip, interupsi, usage, error tengah sesi, cutoff — ini yang jalan di CI tanpa key/biaya |
| Kontrak | OpenAPI diperluas endpoint sesi/hasil; frame kontrol terdokumentasi + fixture |
| Beban | 50 sesi fake konkuren lokal: selesai, memori/goroutine kembali, batas konkuren menolak berlebih |
| Smoke nyata (manual, tercatat) | Gemini asli dengan key admin: sesi 5 & 10 menit, latensi p50/p95, biaya token nyata vs estimasi, kualitas transkrip/barge-in, cutoff, kill switch. Hasilnya laporan bernomor berikutnya, bukan klaim di PR |
| Keamanan | Pindai key di respons/frame/log/bundle; token reuse/kedaluwarsa; settle klien ditolak; lintas pengguna ditolak |

Tidak ada test yang mengklaim perangkat fisik, LiveKit, Azure, atau
Cartesia — keempatnya di luar irisan (`08` §6) dan tetap dinyatakan
belum terbukti sampai irisannya sendiri.
