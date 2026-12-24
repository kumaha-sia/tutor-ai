# PRD: LERIVO — Irisan Voice Live Gemini (Sesi Speaking Nyata Pertama)

BMad Method · Peran: Analyst + PM · 24 Des 2026 · Status: rancangan untuk
disetujui Juragan sebelum dibangun; prasyarat eksekusi ada di §8.
Sumber: `01-prd-irisan-vertikal.md`, `02-epics-stories.md`,
`03-architecture.md`, `04-api-contract.md`, `05-mobile-contract-map.md`,
`06-backend-proof.md`, `07-qa-report.md`, `docs/KEPUTUSAN_TERBUKA.md`,
`docs/RISET_PROVIDER_VOICE.md`, `docs/SECURITY_GATE.md`, dan kode yang
sudah jalan di `services/api/internal/httpapi/quota.go`, `admin.go`,
`services/api/internal/store/store.go` (seed provider/plan).
Dokumen turunan: `09-architecture-voice-live.md` (arsitektur),
`10-stories-voice-live.md` (epic & story).
`docs/implementation-pack/` read-only dan tidak diubah oleh dokumen ini.

## 1. Masalah dan tujuan irisan ini

Irisan pertama membuktikan fondasi: akun, katalog, attempt, progress,
entitlement, **mesin quota voice** (ledger append-only, reservasi atomik
satu aktif per learner, heartbeat TTL, settle/release, pagar biaya harian
per provider, kill switch, key terenkripsi ter-mask — terbukti test dan
QA 53/53, `06`/`07`). Yang belum ada adalah janji inti produknya sendiri:
**belum pernah ada satu detik pun percakapan suara nyata** dengan tutor.
Layar Tutor masih error jujur (modes 404) dengan badge "● Live" yang
menyesatkan (`07` §6.8), dan quota yang dipotong selama ini adalah
reservasi tanpa sesi di belakangnya.

Tujuan irisan ini satu: membuktikan rantai speaking ujung ke ujung dengan
provider nyata —

> consent perekaman → buat sesi (quota direservasi atomik, pagar biaya
> dicek) → token sesi pendek → mobile streaming audio ke backend Go →
> Go meneruskan ke **Gemini Live** memakai key server → tutor menjawab
> suara + transkrip dua arah tersimpan → wrap-up sebelum quota habis →
> cutoff ditegakkan server → settle dari durasi/usage nyata, sisa
> dikembalikan → hasil sesi + transkrip terbaca learner → admin bisa
> mematikan/mengalihkan provider tanpa deploy

— tanpa placeholder: provider yang belum dibangun dinyatakan belum ada
(§6), bukan disimulasikan. Irisan ini **bukan rilis publik**: ia beta
tertutup untuk akun uji/Juragan sampai gerbang §2 dan §6 terpenuhi.

## 2. Pengguna dan gerbang yang belum boleh dilanggar

- **Learner beta tertutup** — akun uji yang dibuat sadar untuk irisan
  ini. Segmen persis (usia, bahasa ibu, negara) masih
  `[NEEDS CLARIFICATION]` #1 dan retensi audio/transkrip #10; selama
  keduanya terbuka, irisan ini **tidak boleh dibuka ke pengguna nyata
  umum**, apalagi bila ada kemungkinan pengguna di bawah umur (produk
  merekam suara; `SECURITY_GATE.md` privasi voice). Yang dibangun di
  sini adalah consent eksplisit + audio tidak disimpan + transkrip
  terikat akun, supaya keputusan #1/#10 kelak masuk tanpa bongkar.
- **Admin** — Juragan/operator: memasukkan API key Gemini (write-only,
  terenkripsi, ter-mask seperti sekarang), menetapkan model + pagar
  biaya harian secara sadar, kill switch, melihat biaya nyata vs
  estimasi. Tetap API admin; admin web UI di luar scope (§6).

## 3. Invariant (keputusan terkunci + satu deviasi urutan yang dinyatakan)

1. **Go modular monolith pemilik state kanonis**; mobile untrusted.
   Otorisasi, quota, cutoff, dan settle diputuskan server, bukan dijanjikan
   mobile. (Terkunci, `01` §3.)
2. **Provider di balik adapter per kemampuan**, dikonfigurasi admin;
   mobile tidak tahu provider. Kombinasi terkunci tetap: Gemini Live
   utama, OpenAI Realtime mini cadangan, Azure pronunciation, Cartesia
   TTS. Irisan ini mengisi **satu** provider dulu — Gemini Live — sesuai
   urutan bangun terkunci ("isi satu provider dulu sampai terbukti",
   `RISET_PROVIDER_VOICE.md`). (Terkunci 23 Des 2026.)
3. **Kredensial provider permanen tidak pernah ke mobile**, tidak pernah
   tampil utuh di API/log/audit. Mobile hanya menerima **token sesi
   berumur pendek**, terikat satu sesi, sekali pakai. (Terkunci +
   `SECURITY_GATE.md`.)
4. **Transport irisan ini: WebSocket ter-proxy backend Go** — mobile
   streaming ke Go, Go membuka sesi Gemini Live dan meneruskan audio
   dua arah. Ini **deviasi urutan yang disengaja** dari keputusan
   terkunci "transport LiveKit": LiveKit belum dibangun (§6), bukan
   dibatalkan. Alasan urutan: proxy menaruh server persis di jalur audio
   sehingga cutoff quota, settle dari usage nyata, dan transkrip
   ditegakkan server tanpa bergantung webhook provider (kontrol server
   Gemini memang belum terverifikasi penuh, `RISET_PROVIDER_VOICE.md`),
   dan membuktikan ekonomi/latensi Gemini sebelum investasi WebRTC.
   Pemicu pindah ke LiveKit dicatat di `09` §11 (konkurensi, jitter/AEC
   perangkat nyata, SDK RN). Kontrak mobile↔Go dirancang agar pindah
   transport tidak mengubah layar.
5. **Usage ledger append-only**; saldo adalah turunan ledger + reservasi
   aktif. Settle sesi live **tidak pernah** dari klaim durasi mobile
   (lihat gap §7.1 — endpoint settle sekarang masih menerima
   `usedSeconds` dari klien; itu harus ditutup untuk sesi live).
6. **Pagar biaya per provider ditegakkan sebelum sesi jalan**, bukan
   sesudah tagihan datang: estimasi biaya seluruh reservasi ditahan di
   `provider_daily_spend` dalam transaksi yang sama dengan reservasi
   quota (perilaku kode sekarang, dipertahankan). Batas tercapai →
   fallback termurah di bawah batasnya **yang adapternya benar-benar
   ada**, atau tolak sesi dengan error stabil. Tidak ada jalur diam-diam
   melewati batas, dan tidak ada fallback palsu ke provider tanpa adapter.
7. **Audio tidak disimpan.** Proxy meneruskan stream, tidak menulis
   rekaman ke disk/object storage. Yang disimpan adalah **transkrip**
   (teks dua arah) sebagai bahan hasil/feedback, terikat akun learner.
   Retensi transkrip final menunggu #10; default irisan ini di §4.5.
8. **Ekonomi volume tetap remnya**: free ±600 detik, premium ±18.000
   detik/bulan, batas satu sesi 900 detik, minimum reservasi 60 detik
   (angka `[ASSUMPTION]` `01` §4.7, sudah hidup sebagai data plan).
   Biaya Gemini ±$0.013/menit adalah estimasi riset; irisan ini wajib
   **mengukur** biaya nyata per sesi dan melaporkannya (§5), bukan
   mengulang estimasi sebagai fakta.
9. **Tidak ada stub/mock sebagai fitur.** Fake provider hanya untuk test
   otomatis dan diberi label test; build dengan API asli yang gagal
   menghubungi Gemini menampilkan error jujur, tidak pernah beralih ke
   tutor aturan lokal seolah AI asli (`05` §7–§8).

## 4. Scope persis irisan voice live

### 4.1 Consent perekaman (prasyarat sesi pertama)

- Sebelum sesi voice pertama, learner memberi consent perekaman
  eksplisit: apa yang dikirim (audio live ke provider untuk diproses),
  apa yang disimpan (transkrip, bukan audio), berapa lama (default
  §4.5), dan bahwa sesi memotong quota. Consent tercatat server:
  kind, granted, versi kebijakan, waktu. Tanpa consent aktif, buat sesi
  ditolak `403 CONSENT_REQUIRED` (kode sudah ada di kontrak `04` §1.2).
- Mencabut consent menolak sesi baru; sesi berjalan tidak diputus oleh
  pencabutan dari perangkat lain di irisan ini `[ASSUMPTION]` — dicatat
  jujur, ditinjau ulang saat #1/#10 diputuskan.
- Ini memenuhi satu item `SECURITY_GATE.md`; item lain (verifikasi
  email, reset, ekspor/hapus akun, backup drill) tetap gerbang rilis
  publik, bukan prasyarat beta tertutup ini — dan tetap dinyatakan
  terbuka, bukan dianggap lulus.

### 4.2 Buat sesi: reservasi + routing + token pendek

- `POST /v1/voice/sessions` (kontrak `04` §6.1; endpoint reservasi
  sekarang `POST /v1/voice/reservations` adalah mesin di bawahnya —
  pemetaan persis di `09` §6) dengan `Idempotency-Key` wajib dan setup
  minimal: level kesulitan (CEFR), gaya koreksi, durasi diminta
  `[ASSUMPTION]` mengikuti `ConversationSetup` mobile seperlunya.
  Skenario/mode katalog belum ada endpointnya (`07` §6.3) — irisan ini
  **satu persona tutor percakapan bebas** (§4.3), bukan katalog skenario.
- Dalam satu transaksi: cek consent → entitlement + saldo quota →
  reservasi `min(saldo, 900, diminta)` detik (minimum 60, di bawah itu
  `403 QUOTA_EXHAUSTED` + `resetDate`) → satu sesi aktif per learner
  (`409 SESSION_ALREADY_ACTIVE`) → routing provider kemampuan
  `realtime_conversation` menurut priority admin, hanya provider
  enabled **dan** beradapter **dan** berkey → pagar biaya harian
  (estimasi seluruh reservasi ditahan; `503 PROVIDER_BUDGET_EXHAUSTED`
  bila semua di atas batas, tanpa entri ledger tertinggal) → buat baris
  sesi + terbitkan token sesi pendek.
- Respons: `sessionId`, URL WebSocket backend, token sesi (umur
  `[ASSUMPTION]` 60 detik untuk menyambung, sekali pakai, terikat
  sesi+pengguna), `reservedSeconds`, sisa quota, batas durasi. **Tidak
  ada** key Gemini, nama provider, atau model di respons mobile.
- Reservasi yang tidak pernah tersambung (token kedaluwarsa/tidak
  dipakai) ditutup dengan settle **0 detik** dan release penuh — quota
  tidak terbakar untuk sesi yang tidak pernah mulai. Jam quota mulai
  berjalan saat sesi aktif (audio pertama diterima server), bukan saat
  reservasi dibuat.

### 4.3 Percakapan live dengan tutor Gemini

- Audio: **PCM 16-bit mono, 16 kHz dari mobile, 24 kHz dari tutor**
  (format Gemini Live), diteruskan Go dua arah lewat WebSocket.
  Mobile menangkap mikrofon, memutar jawaban tutor, menampilkan status
  (menyambung / mendengarkan / tutor bicara / wrap-up / berakhir /
  error) dan transkrip berjalan (caption dua arah) dari event server.
- Persona & konteks disusun **Go** saat sesi dibuat (menjawab #6 untuk
  irisan ini): instruksi sistem tutor LERIVO berversi (persona, level
  learner, gaya koreksi, bahasa penjelasan, aturan membuka dan menutup
  percakapan), disuntikkan adapter ke konfigurasi sesi Gemini. Mobile
  tidak pernah mengirim system prompt. Level memakai data profil yang
  ada; `estimatedLevel` yang belum tersambung (`07` §6.1) dinyatakan
  apa adanya — level pengakuan sendiri, bukan placement.
- Tutor membuka percakapan (learner tidak menatap layar diam), learner
  bisa menyela tutor (barge-in: pemutaran tutor berhenti saat learner
  bicara, sesuai event interupsi provider), dan jeda diam panjang tidak
  membakar quota tanpa batas: peringatan diam lalu sesi diakhiri sopan
  `[ASSUMPTION]` ambang di `09` §7, diukur di spike.
- Kegagalan provider di tengah sesi (koneksi Gemini putus, error
  model) mengakhiri sesi dengan error jujur ke mobile dan settle hanya
  sampai titik gagal; kegagalan **sebelum audio tutor pertama** settle
  0 detik (learner tidak membayar kegagalan provider).

### 4.4 Heartbeat, wrap-up, cutoff — server yang memutus

Ini mekanisme konkret untuk keputusan terbuka #5 pada irisan ini
(rancangan `03` §8, disesuaikan ke fakta kode sekarang di §7):

- Liveness sesi dibuktikan koneksi WebSocket itu sendiri; server
  memperbarui heartbeat reservasi secara internal (TTL sekarang 90
  detik dipertahankan sebagai jendela mati). Mobile tidak perlu — dan
  tidak bisa — memalsukan heartbeat untuk memperpanjang sesi.
- Saat sisa reservasi `[ASSUMPTION]` ≤60 detik: server mengirim sinyal
  `wrap_up` (UI hitung mundur; tutor diarahkan menutup percakapan).
- Saat reservasi habis: **server menutup kedua kaki WebSocket**
  (mobile dan Gemini) — cutoff tidak menunggu mobile patuh. Audio
  sesudah batas tidak diteruskan dan tidak ditagih ke quota learner.
- Koneksi mobile putus (jaringan, aplikasi ditutup) = sesi berakhir:
  settle sampai heartbeat/frame terakhir yang diterima server,
  sisanya di-release. **Tidak ada resume/reconnect sesi yang sama** di
  irisan ini (§6); learner memulai sesi baru dengan sisa quota yang
  sudah kembali. Ini dinyatakan ke pengguna apa adanya, bukan
  disembunyikan.
- Kill switch admin: menonaktifkan kemampuan/provider menolak sesi
  baru seketika tanpa deploy; menonaktifkan **semua** provider
  kemampuan itu (kill darurat) memutus sesi aktif kemampuan itu dan
  settle sampai titik potong (perilaku kode sekarang dipertahankan dan
  dibuat terlihat jumlah sesi yang dipotong). Mengubah priority/
  fallback tidak memindahkan sesi berjalan; sesi baru mengikuti
  konfigurasi baru.

### 4.5 Settle dari usage nyata, transkrip, dan hasil sesi

- **Quota learner** di-settle dari durasi aktif terukur server
  (detik, dibulatkan ke atas, tidak pernah melebihi reservasi —
  invariant kode sekarang), selisih reservasi−aktual di-release.
  Ledger menunjukkan grant→reserve→settle→release berurutan seperti
  sekarang, kini di belakangnya ada sesi nyata.
- **Biaya provider** dicatat dari usage nyata Gemini (token audio
  masuk/keluar per event usage provider) × tarif tercatat di
  konfigurasi, menggantikan estimasi di `provider_daily_spend`.
  Bila usage provider tidak datang (putus di tengah), biaya dicatat
  sebagai **estimasi** durasi × biaya/menit dan ditandai estimated —
  tidak disajikan sebagai angka pasti. Selisih estimasi vs aktual
  terlihat admin per hari.
- **Transkrip disimpan**: segmen dua arah (speaker, teks, offset waktu
  sesi, sumber) terikat sesi+learner, hanya bisa dibaca pemiliknya;
  admin tidak membaca transkrip lewat endpoint irisan ini. Default
  retensi `[ASSUMPTION]` sampai learner menghapus sesi/akun atau
  keputusan #10 menetapkan lain; penghapusan akun/sesi sendiri adalah
  gerbang rilis (§6), jadi selama beta tertutup transkrip akun uji
  dihapus manual oleh operator bila diminta — dinyatakan jujur.
- **Hasil sesi** terbaca sesudah berakhir: durasi, detik quota
  terpotong, sisa quota, transkrip penuh, alasan berakhir
  (selesai normal / quota habis / putus / provider gagal / kill
  switch). Ringkasan/feedback AI atas transkrip, XP speaking, dan
  menit speaking di progress **belum** di irisan ini (§6) — durasi sesi
  disimpan agar agregasi itu kelak dihitung dari data nyata, bukan
  dikarang sekarang. Angka speaking di UI tetap nol jujur sampai
  agregasinya dibangun, dan itu dicatat sebagai gap, bukan ditutupi.

### 4.6 Admin & operasi

- Admin menetapkan sebelum live: key Gemini (endpoint write-only yang
  sudah ada), **model Gemini Live yang benar** (seed sekarang
  `gemini-live` adalah label placeholder, bukan model id terverifikasi —
  §7.4), biaya tercatat, dan **pagar biaya harian > 0 secara sadar**
  (seed $50/hari adalah angka contoh; di ±$0.013/menit itu ±3.800
  menit/hari — keputusan belanja Juragan, bukan default yang diam-diam
  berlaku). Sesi live menolak jalan bila konfigurasi belum lengkap
  (tanpa key/model/pagar), dengan error yang bisa ditindak admin,
  bukan gagal misterius di learner.
- Peringatan pagar 80% yang sudah ada dipertahankan; lonjakan biaya
  per sesi di luar kewajaran dicatat log alert (`SECURITY_GATE.md`
  monitoring biaya).
- Semua mutasi admin tetap teraudit tanpa rahasia (perilaku sekarang).

### 4.7 Mobile minimal yang nyata

- Satu jalur speaking yang bekerja: izin mikrofon, mulai sesi, status
  live, caption transkrip, hitung mundur wrap-up, akhiri sesi, layar
  hasil+transkrip, dan error jujur untuk quota habis / consent belum /
  provider tidak tersedia / jaringan putus. Badge "● Live" palsu
  (`07` §6.8) dicabut atau hanya tampil saat sesi benar-benar live.
- Bukti irisan ini di **Expo web/Chromium dengan mikrofon nyata** +
  test otomatis fake provider. **Perangkat fisik iOS/Android belum
  terbukti** (§6): audio native, izin OS, dan perilaku latar belakang
  adalah gerbang beta perangkat, bukan klaim irisan ini.

## 5. Acceptance criteria terukur (ringkas; rincian per story di `10`)

| # | Kriteria | Ambang / bukti |
|---|---|---|
| A1 | Sesi nyata ujung ke ujung | 1 sesi ≥3 menit dengan Gemini nyata (key admin) tercatat: audio dua arah, transkrip dua arah tersimpan, settle+release benar di ledger. Bukti: laporan smoke + baris DB, bukan klaim |
| A2 | Key tidak pernah ke mobile | Pindai respons API, frame WebSocket, log, dan bundle mobile: key Gemini tidak muncul di mana pun; mobile hanya token sesi 60 detik sekali pakai (pakai ulang ditolak) |
| A3 | Akurasi quota | Settle = durasi aktif server ±2 detik, tidak pernah > reservasi; sesi gagal sebelum audio tutor pertama settle 0; reservasi tak tersambung settle 0 release penuh |
| A4 | Cutoff ditegakkan server | Sesi dibiarkan melewati batas: audio berhenti ≤2 detik sesudah reservasi habis walau mobile tidak mengirim apa pun; `wrap_up` terkirim pada ≤60 detik tersisa |
| A5 | Konkurensi & satu aktif | 20 permintaan buat sesi paralel satu learner → tepat 1 aktif; total reserve+settle tidak pernah melebihi grant (test yang sudah ada diperluas ke jalur sesi) |
| A6 | Pagar biaya | Pagar Gemini diturunkan di bawah estimasi sesi → sesi ditolak/dialihkan sesuai konfigurasi tanpa entri ledger tertinggal; biaya aktual sesi tercatat dari usage token, selisih vs estimasi dilaporkan |
| A7 | Kill switch & fallback jujur | Nonaktifkan Gemini → sesi baru ditolak seketika; nonaktifkan semua → sesi aktif terputus + settle titik potong; provider tanpa adapter tidak pernah dipilih seolah fallback |
| A8 | Putus koneksi | Mobile diputus di tengah sesi → sesi tertutup, settle sampai frame terakhir, sisa kembali, tidak ada settle ganda saat end/webhook susulan datang |
| A9 | Latensi & biaya diukur | Laporan angka nyata dari smoke: waktu sambung→audio tutor pertama, latensi giliran (selesai bicara→audio tutor) p50/p95 sesi uji, biaya nyata per menit sesi 5 dan 10 menit vs estimasi $0.013. Target adalah **mengukur**, bukan menjanjikan angka riset |
| A10 | Consent & kepemilikan | Tanpa consent → 403; transkrip sesi learner lain → 404; learner ke endpoint admin → 403; token sesi kedaluwarsa/dipakai ulang → ditolak |
| A11 | Beban proxy (fake provider) | 50 sesi fake konkuren di test beban lokal selesai tanpa error dan tanpa kebocoran goroutine/koneksi; batas sesi konkuren produksi terkonfigurasi dan menolak berlebih dengan 503 jujur |
| A12 | Kejujuran UI | API/provider mati → error jujur berlabel; tidak ada tutor lokal, transkrip karangan, atau badge Live tanpa sesi |

## 6. Di luar scope irisan ini (eksplisit)

| Di luar scope | Kenapa / pemicu masuk |
|---|---|
| **LiveKit / WebRTC** | Keputusan transport terkunci, tetapi dibangun sesudah ekonomi+latensi Gemini terbukti lewat proxy; pemicu di `09` §11. Irisan ini tidak mengklaim kualitas WebRTC (jitter buffer, AEC native) |
| **Azure Pronunciation Assessment** | Kemampuan terpisah; konfigurasi+seed biaya sudah ada, panggilan live menyusul sesudah jalur percakapan terbukti. Skor pronunciation dari LLM/transkrip tidak disajikan sebagai skor fonem |
| **Cartesia TTS materi** | Sama: konfigurasi ada, sintesis+cache audio materi irisan tersendiri |
| **Adapter OpenAI Realtime mini** | Cadangan terkunci, belum dibangun; fallback irisan ini hanya sejauh provider beradapter (praktis: tolak jujur saat Gemini kena pagar/kill). Membangun adapter kedua sebelum yang pertama terbukti melanggar urutan terkunci |
| **Perangkat fisik iOS/Android** | Belum ada dev build + uji perangkat: izin mikrofon OS, audio native, interupsi telepon, latar belakang, AEC speaker belum terbukti. Gerbang sebelum beta ke perangkat pengguna |
| Resume/reconnect sesi, session resumption provider | Putus = berakhir + settle jujur dulu; resume masuk bila data putus-sambung beta menunjukkan perlu dan mekanisme provider terverifikasi di spike |
| Katalog mode/skenario tutor, placement, feedback/ringkasan AI, XP & menit speaking progress | Butuh endpoint katalog + keputusan orchestration/eval; durasi+transkrip irisan ini adalah bahan bakunya |
| Rekaman audio disimpan, pemutaran ulang sesi | Sengaja tidak: privasi + retensi #10 belum diputuskan |
| Pembayaran, harga final, verifikasi email/reset, ekspor/hapus akun, admin web UI, multi-instance | Gerbang/irisan tersendiri seperti `01` §6; proxy sesi stateful mengasumsikan satu instance API (risiko `09` §12) |
| Rilis publik / segmen di bawah umur | Menunggu #1 + #10 + `SECURITY_GATE.md` penuh |

## 7. Fakta kode sekarang yang menjadi titik berangkat (dan gap-nya)

Dibaca langsung dari kode 24 Des 2026; irisan ini dibangun di atasnya,
bukan mengulang dari nol:

1. **Settle masih percaya klien.** `POST /voice/reservations/{id}/settle`
   menerima `usedSeconds` dari mobile. Untuk sesi live ini lubang quota:
   mobile bisa mengaku memakai 0 detik. Harus ditutup (settle sesi live
   hanya internal server; endpoint klien ditolak/dihapus untuk sesi live).
2. **Heartbeat belum punya sinyal.** Handler heartbeat hanya
   memperpanjang TTL dan selalu menjawab `action:"continue"`; belum ada
   elapsed/wrap_up/stop seperti kontrak `04` §6.2. Di desain proxy,
   sinyal itu pindah ke frame kontrol WebSocket (`09` §7).
3. **Pagar biaya: budget 0 = tanpa batas.** Routing sekarang melewati
   cek bila `daily_budget_micro_usd=0`. Untuk provider live itu rem yang
   bisa tidak sengaja terbuka; irisan ini mensyaratkan pagar >0 untuk
   sesi live `[ASSUMPTION]` (§4.6), bukan mengubah semantik diam-diam.
4. **Seed provider adalah placeholder yang masuk akal, bukan konfigurasi
   live.** `store.go` menanam gemini_live (model `gemini-live`, 13.000
   micro-USD/menit, pagar $50/hari, fallback), openai_realtime_mini
   (35.000, $20, reject), azure (22.000, $10), cartesia (30.000, $10).
   Nama model dan tarif harus diverifikasi ke provider saat spike;
   seed tidak menimpa konfigurasi admin (perilaku idempoten sekarang).
5. **Key terenkripsi sudah ada, pemakai dekripsinya belum.**
   `EncryptSecret`/`DecryptSecret` (AES-256-GCM) terbukti test, endpoint
   key write-only ter-mask + audit jalan; belum ada kode produksi yang
   mendekripsi untuk memanggil provider. Adapter adalah pemakai pertama.
6. **Belum ada tabel sesi/transkrip/consent/usage provider.** Skema
   sekarang: `quota_reservations`, `quota_ledger`, `provider_configs`,
   `provider_daily_spend`, `webhook_events`, `audit_log`. Tabel sesi,
   segmen transkrip, event usage token, dan consent adalah migrasi baru
   irisan ini (`09` §9). `daily_activity` hanya penanda tanggal streak —
   belum ada kolom menit speaking.
7. **Webhook usage generik HMAC sudah ada** (`POST /webhooks/voice/{key}`,
   idempoten, tanda tangan salah 401) — tetapi Gemini Live lewat proxy
   melaporkan usage **di dalam stream ke backend**, bukan webhook.
   Jalur webhook dipertahankan untuk provider yang memang begitu;
   tidak boleh diklaim sebagai jalur usage Gemini, dan tidak boleh
   double-settle sesi yang sama (invariant `closeReservation` idempoten
   sekarang dipertahankan).
8. **Expiry masih malas (lazy).** Reservasi kedaluwarsa ditutup saat
   akses berikutnya/heartbeat, belum ada worker reaper berkala
   (`06` gap). Untuk sesi live, penutupan digerakkan koneksi proxy itu
   sendiri; reaper berkala tetap dibutuhkan untuk reservasi yang tidak
   pernah tersambung dan sesi yatim sesudah restart proses (`09` §7).
9. **Kill switch sekarang** memotong reservasi aktif hanya bila tidak
   ada provider enabled tersisa untuk kemampuan itu, settle dari
   `now−created`. Untuk sesi live, titik potong harus dari durasi aktif
   terukur dan pemutusan koneksi nyata, bukan hanya baris DB.

## 8. Prasyarat eksekusi & definisi selesai

Prasyarat sebelum story live pertama digabung:

- **Spike verifikasi Gemini** (`10` Epic V0): model Live yang berlaku,
  format/setup sesi, event transkripsi masuk/keluar, event interupsi,
  field usage token, batas durasi sesi provider, dan tarif terkini —
  diverifikasi dari dokumentasi/akun provider saat itu, dicatat di
  repo. Dokumen ini sengaja tidak mengunci nama model/field yang belum
  diverifikasi.
- **API key Gemini milik Juragan** dimasukkan lewat endpoint admin
  (tidak pernah lewat chat/repo), pagar harian ditetapkan sadar.
- Persetujuan Juragan atas deviasi urutan transport (§3.4) dan default
  `[ASSUMPTION]` §4 (token 60 detik, wrap-up 60 detik, retensi
  transkrip, pagar >0 wajib).

Irisan selesai bila seluruh AC §5 terbukti dengan test yang dijalankan
(fake provider di CI) **dan** smoke Gemini nyata tercatat angkanya
(latensi, biaya/menit, transkrip, ledger), mobile web berbicara nyata
dengan tutor, dan §6 tetap dinyatakan belum ada. Selesai sebagai beta
tertutup yang terbukti — bukan izin rilis publik, bukan klaim perangkat
fisik, bukan klaim LiveKit/Azure/Cartesia.
