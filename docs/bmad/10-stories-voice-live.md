# Epics & Stories: LERIVO — Irisan Voice Live Gemini

BMad Method · Peran: Analyst + PM · 24 Des 2026 · Status: siap dibangun
sesudah persetujuan Juragan atas `08-prd-voice-live.md` +
`09-architecture-voice-live.md` dan prasyarat `08` §8.
Sumber: PRD voice live §4–§8, arsitektur `09`, mesin quota/admin yang
sudah terbukti (`06`/`07`). Setiap epic lulus uji penerimaannya sebelum
epic yang bergantung padanya dimulai. Story: tujuan, cakupan, acceptance
criteria (AC) terukur. Tidak ada story selesai dengan placeholder/stub/
mock sebagai fitur; fake provider hanya alat test berlabel test.
Di luar scope (`08` §6) — LiveKit, Azure, Cartesia, adapter OpenAI,
perangkat fisik, resume sesi — tidak punya story di sini dan tidak
boleh disamarkan masuk.

Urutan bangun mengikuti dependensi: V0 spike verifikasi → V1 sesi+
consent+token → V2 adapter Gemini + proxy → V3 quota/cutoff/settle
nyata → V4 transkrip+hasil → V5 mobile speaking → V6 admin/operasi+
bukti. V3 sebagian bisa paralel dengan V2 di atas fake adapter.

---

## Epic V0 — Spike verifikasi Gemini Live (gerbang, bukan fitur)

**Uji penerimaan epic:** catatan spike di repo menjawab semua pertanyaan
di bawah dari dokumentasi/akun provider yang diakses saat itu (tanggal
akses tercatat), dengan satu sesi uji nyata terkecil memakai key
Juragan lewat jalur server (bukan key di script yang ter-commit), dan
biaya sesi uji itu tercatat. Bila spike membantah asumsi `08`/`09`
(format audio, transkripsi, usage, cutoff), dokumen dibetulkan dulu
sebelum V2 dimulai.

- **V0.1 Verifikasi fakta provider.** Model Live yang berlaku dan cara
  memilihnya, endpoint+auth sesi WebSocket, bentuk pesan setup
  (instruksi sistem, suara, bahasa), format audio masuk/keluar
  (konfirmasi PCM 16 kHz/24 kHz), event transkripsi masuk+keluar
  (parsial vs final), event interupsi/barge-in, field usage token dan
  kapan ia datang (per giliran/kumulatif/akhir), batas durasi sesi
  provider, perilaku injeksi teks tengah sesi, tarif token terkini.
  AC: tiap item tercatat sumber+tanggal; yang tidak terverifikasi
  ditandai belum terverifikasi, bukan ditebak; tidak ada key/nilai
  rahasia di catatan.
- **V0.2 Sesi uji terkecil dari server.** Script/harness sekali pakai di
  luar jalur produksi (tidak ter-commit bersama key) membuka sesi,
  mengirim audio contoh, menerima audio+transkrip+usage. AC: transkrip
  dua arah dan angka usage benar-benar terlihat dan dicatat; biaya
  sesi uji dihitung dari usage dan dibandingkan estimasi
  $0.013/menit; harness tidak menjadi endpoint produksi.
- **V0.3 Keputusan spike tercatat.** Wrap-up lewat injeksi teks aman
  atau UI-saja (`09` §6.4); ambang idle awal; tarif token yang masuk
  konfigurasi; nama model yang admin tetapkan menggantikan placeholder
  seed `gemini-live`. AC: keputusan tertulis di catatan spike dan
  dirujuk story V2/V3; seed placeholder tidak pernah dianggap model
  live.

## Epic V1 — Sesi, consent, token pendek (di atas mesin quota yang ada)

**Uji penerimaan epic:** learner ber-consent membuat sesi (reservasi
atomik + routing + pagar seperti sekarang, kini berbaris sesi dan token
sekali pakai), learner tanpa consent ditolak 403, reservasi yang tidak
pernah tersambung kembali penuh settle 0, dan tidak ada key/provider/
model di respons mobile.

- **V1.1 Migrasi sesi/consent/usage/transkrip.** Tabel `voice_sessions`,
  `voice_transcript_segments`, `provider_usage_events`, `consents`
  sesuai `09` §9; migrasi naik/turun dari kosong. AC: migrasi+seed dua
  kali idempoten; tabel lama quota/provider tidak berubah makna;
  tidak ada tabel rekaman audio.
- **V1.2 Consent perekaman.** Catat/baca consent (`recording`, versi
  kebijakan), gerbang buat sesi. AC: tanpa consent aktif → `403
  CONSENT_REQUIRED` tanpa reservasi/ledger tertinggal; consent tercatat
  append-only dengan waktu+versi; cabut consent menolak sesi baru.
- **V1.3 Buat sesi = reserve + routing saring adapter + token.**
  `POST /v1/voice/sessions` Idempotency-Key wajib; transaksi memakai
  mesin `quota.go` (satu aktif, min 60, maks 900, pagar ditahan di
  muka). Routing hanya provider enabled+beradapter+berkey+model+pagar
  >0. AC: respons berisi token sesi+URL stream+reservasi tanpa
  key/provider/model (test memindai); idempotency-key sama → sesi sama,
  bukan reservasi kedua; 20 buat sesi paralel satu learner → tepat 1
  aktif; quota <60 → 403 + `resetDate`; pagar penuh → 503 tanpa ledger
  reserve; konfigurasi belum lengkap (tanpa key/model/pagar) → 503
  yang bisa ditindak admin, bukan 500.
- **V1.4 Token sesi sekali pakai.** Hash tersimpan, terikat sesi+
  pengguna, umur sambung 60 detik `[ASSUMPTION]`, bukan query string.
  AC: token dipakai dua kali → sambungan kedua ditolak; token
  kedaluwarsa/sesi orang lain → ditolak; token tidak muncul di log.
- **V1.5 Tutup lubang settle klien.** Settle sesi live hanya internal
  server. AC: `POST /voice/reservations/{id}/settle` oleh learner untuk
  reservasi sesi live ditolak dan tidak mengubah ledger (test regresi
  `08` §7.1); jalur webhook HMAC lama tetap idempoten dan tidak bisa
  double-settle sesi yang sudah ditutup server.
- **V1.6 Reaper reservasi/sesi yatim.** Ticker berkala menutup
  `reserved` tak tersambung (settle 0, release penuh, estimasi biaya
  dilepas) dan `active` tanpa heartbeat melewati TTL (settle sampai
  heartbeat terakhir). AC: kedua kasus terbukti test dengan jam
  terkontrol, termasuk baris yatim simulasi restart; reaper balapan
  dengan end normal menghasilkan tepat satu settle.

## Epic V2 — Adapter Gemini Live + proxy WebSocket

**Uji penerimaan epic:** dengan fake adapter di CI dan Gemini nyata di
smoke, audio PCM 16 kHz dari klien uji diteruskan ke provider dan audio
24 kHz tutor kembali, transkrip dua arah mengalir sebagai frame
kontrol, interupsi membuang antrean putar, dan key provider tidak
pernah muncul di sisi mobile/log.

- **V2.1 Interface adapter + registry.** Interface kemampuan
  `realtime_conversation` + event ternormalisasi sesuai `09` §3;
  registry `provider_key`→adapter. AC: domain voice tidak mengimpor
  kekhasan Gemini; provider tanpa adapter tidak pernah terpilih routing
  (test dengan konfigurasi openai enabled+priority 1 → tetap tidak
  dipilih selama adapternya belum ada, sesi ditolak/dialihkan jujur).
- **V2.2 Adapter Gemini Live.** Buka sesi dengan key terdekripsi sesaat
  dari konfigurasi admin, setup persona §5 `09`, kirim audio, normalkan
  event audio/transkrip/interupsi/usage/error, tutup idempoten. AC:
  test kontrak adapter terhadap fake server provider (bentuk pesan
  hasil V0); key tidak ada di log/error; error provider menjadi event
  error terstruktur, bukan panic/gantung; model+suara dari konfigurasi
  admin, bukan konstanta kode.
- **V2.3 Proxy stream mobile↔Go.** Endpoint WSS stream: auth token
  V1.4, frame biner PCM dua arah, frame kontrol JSON (`09` §4.2),
  batas ukuran frame, backpressure antrean terbatas. AC: klien uji
  mengirim PCM dan menerima PCM tutor + caption transkrip; frame
  raksasa/kontrol tidak valid ditolak tanpa menjatuhkan proses; klien
  lambat membaca tidak menahan sesi tanpa batas (metrik frame dibuang);
  origin web diperiksa.
- **V2.4 Persona & pembuka tutor.** Template instruksi berversi disusun
  Go dari level+gaya koreksi; tutor membuka percakapan; versi template
  tercatat di sesi. AC: mobile mengirim system prompt/model ditolak
  validasi; tidak ada email/nama/riwayat/data pengguna lain dalam setup
  provider (test memeriksa payload setup fake adapter); sesi mencatat
  versi template yang dipakai.
- **V2.5 Barge-in & status bicara.** Event interupsi provider →
  frame `interrupted` ke mobile; status tutor bicara/mendengarkan
  mengalir. AC: pada fake adapter, interupsi tiba di klien dan antrean
  putar klien uji kosong sesudahnya; pada smoke nyata, menyela tutor
  menghentikan suaranya (dicatat hasil dengar, bukan diklaim dari test).

## Epic V3 — Heartbeat, wrap-up, cutoff, settle usage nyata

**Uji penerimaan epic:** sesi yang dibiarkan melewati reservasi diputus
server ≤2 detik sesudah batas dengan `wrap_up` sebelumnya, settle sama
dengan durasi aktif server ±2 detik dan tidak pernah melebihi
reservasi, biaya provider tercatat dari usage token, dan putus koneksi
di tengah jalan menutup sesi tanpa settle ganda.

- **V3.1 Jam sesi & heartbeat internal.** `started_at` saat aktif;
  heartbeat reservasi diperbarui server selama stream hidup; klaim
  waktu mobile diabaikan. AC: sesi yang tersambung tetapi mobile tidak
  mengirim heartbeat REST tetap hidup sampai batasnya; sesi gagal
  sebelum audio tutor pertama settle 0 release penuh.
- **V3.2 Wrap-up + cutoff server.** Sinyal `wrap_up` pada sisa ≤60
  detik; pada batas, server menutup kedua WebSocket dan menutup sesi
  `cutoff/quota_exhausted`. AC: klien uji yang diam total tetap terputus
  ≤2 detik sesudah batas dan tidak menerima audio sesudahnya; ledger
  settle = reservasi penuh, release 0; arahan wrap-up ke tutor hanya
  bila V0.3 membuktikannya aman.
- **V3.3 End normal, putus, idle.** End dari mobile, putus jaringan,
  dan idle melewati ambang (`09` §6) masing-masing menutup sesi dengan
  alasan benar dan settle sampai titik terakhir server. AC: tiga jalur
  terbukti fake adapter; end ganda + webhook susulan + reaper balapan =
  satu settle; sisa quota kembali dan sesi baru bisa dibuat sesudahnya.
- **V3.4 Biaya dari usage token.** Event usage disimpan idempoten
  (sesi+urutan), biaya dihitung tarif tersalin saat sesi berjalan,
  `provider_daily_spend` estimasi→aktual, usage hilang ditandai
  estimated. AC: sesi fake dengan usage diketahui menghasilkan biaya
  persis hitungan tarif; mengubah tarif admin di tengah sesi tidak
  mengubah biaya sesi itu; selisih estimasi vs aktual terbaca admin;
  pagar yang ditahan di muka tidak jebol oleh sesi konkuren (test
  konkurensi di sekitar pagar).
- **V3.5 Kill switch memutus sesi aktif.** Semua provider kemampuan
  nonaktif → sesi aktif diputus dari registry, settle titik potong,
  respons admin menyebut jumlah dipotong; satu provider nonaktif →
  sesi baru tidak memilihnya, sesi aktifnya selesai normal. AC: kedua
  perilaku terbukti dengan sesi fake aktif; mengaktifkan lagi memulihkan
  sesi baru tanpa deploy; semua teraudit tanpa rahasia.

## Epic V4 — Transkrip tersimpan & hasil sesi

**Uji penerimaan epic:** sesudah sesi berakhir, pemilik membaca hasil
(durasi, detik terpotong, sisa quota, alasan berakhir, transkrip final
berurutan), learner lain mendapat 404, dan tidak ada audio atau
ringkasan karangan di mana pun.

- **V4.1 Simpan segmen transkrip final.** Segmen dua arah dengan offset
  sesi; parsial hanya ke UI. AC: urutan+speaker+offset benar pada fake
  adapter; transkrip tidak masuk log; tidak ada file/baris audio
  tersimpan (test memeriksa skema+storage tidak disentuh jalur sesi).
- **V4.2 Hasil sesi milik sendiri.** `GET /v1/voice/sessions/{id}`
  subset jujur kontrak `04` §6.3 tanpa summary/feedback/XP karangan.
  AC: milik orang lain 404; sesi berjalan mengembalikan status aktif
  tanpa mengarang hasil; angka detik terpotong sama dengan ledger.
- **V4.3 Retensi default dinyatakan.** Transkrip terikat akun, admin
  tidak membacanya lewat endpoint irisan ini, default retensi
  `[ASSUMPTION]` `08` §4.5 tertulis di teks consent. AC: endpoint admin
  yang ada tidak mengembalikan transkrip (test memindai); teks consent
  menyebut transkrip disimpan dan audio tidak.

## Epic V5 — Mobile speaking minimal yang nyata

**Uji penerimaan epic:** di Expo web/Chromium dengan mikrofon nyata,
learner ber-consent berbicara dengan tutor Gemini, melihat caption dan
hitung mundur wrap-up, mengakhiri sesi, dan membaca hasil+transkrip;
semua kegagalan tampil jujur; badge Live palsu hilang.

- **V5.1 Jalur mulai sesi + consent UI.** Izin mikrofon, layar consent
  sebelum sesi pertama, buat sesi, status menyambung. AC: menolak izin/
  consent menampilkan keadaan jujur tanpa sesi dibuat; quota habis
  menampilkan reset date dari server; tidak ada angka quota karangan
  klien.
- **V5.2 Audio live + caption + status.** Tangkap PCM 16 kHz, putar
  24 kHz dengan jitter buffer, caption dua arah, status
  mendengarkan/tutor bicara, barge-in membuang antrean putar. AC:
  percakapan web nyata ≥3 menit tercatat di smoke V6; interupsi
  menghentikan suara tutor di klien; putus jaringan menampilkan sesi
  berakhir + sisa quota dari server, bukan spinner abadi.
- **V5.3 Wrap-up, akhiri, hasil.** Hitung mundur wrap-up dari frame
  server, tombol akhiri, layar hasil+transkrip dari API. AC: cutoff
  quota berpindah ke hasil dengan alasan quota habis; hasil sama dengan
  `GET` sesi; tidak ada summary/XP karangan tampil.
- **V5.4 Kejujuran label.** Badge "● Live" hanya saat sesi aktif nyata;
  tutor tidak tersedia = error berlabel + coba lagi. AC: API/provider
  mati tidak menampilkan tutor lokal, mode karangan, atau badge Live
  (memperbaiki temuan `07` §6.8); screenshot keadaan error+live
  dilampirkan bukti V6.

Catatan jujur Epic V5: bukti web/Chromium bukan bukti perangkat fisik.
Izin mikrofon OS, audio native iOS/Android, AEC speaker, interupsi
telepon, dan latar belakang belum terbukti dan tidak boleh diklaim dari
epic ini (`08` §6).

## Epic V6 — Admin, operasi, dan bukti akhir

**Uji penerimaan epic:** admin menetapkan key/model/pagar dan melihat
biaya nyata vs estimasi, batas konkuren dan rate limit menolak berlebih
dengan jujur, dan laporan bukti bernomor berikutnya mencatat smoke
Gemini nyata dengan angka latensi+biaya — atau menyatakan gagalnya
dengan angka yang sama jujurnya.

- **V6.1 Konfigurasi live yang bisa ditindak.** Admin melihat provider
  mana yang beradapter/siap live vs konfigurasi saja; sesi live menolak
  konfigurasi belum lengkap dengan sebab yang terbaca admin. AC:
  openai/azure/cartesia tampil sebagai belum beradapter untuk jalur
  live; key tetap ter-mask, audit tanpa rahasia (perilaku sekarang
  dipertahankan, test memindai).
- **V6.2 Batas operasi.** Rate limit buat sesi per akun+IP, batas sesi
  konkuren terkonfigurasi, alert log pagar 80/100% dan biaya sesi luar
  kewajaran. AC: melewati batas → 429/503 + `Retry-After` tanpa
  reservasi tertinggal; 50 sesi fake konkuren test beban selesai dan
  sumber daya kembali (goroutine/koneksi tidak bocor).
- **V6.3 Kontrak & dokumen diperbarui.** OpenAPI endpoint sesi/hasil,
  frame kontrol terdokumentasi, README env/operasi voice (termasuk
  runbook kill switch + cabut key, item `SECURITY_GATE.md`).
  AC: contract test mencakup route baru; runbook bisa dijalankan
  operator tanpa membaca kode.
- **V6.4 Smoke Gemini nyata + laporan bukti.** Sesi 5 dan 10 menit
  dengan key admin di lingkungan uji: latensi sambung→audio pertama,
  latensi giliran p50/p95, biaya token nyata per menit vs estimasi,
  kualitas transkrip/barge-in, cutoff, kill switch, ledger+spend
  sesudahnya. AC: laporan `docs/bmad/11-…` mencatat perintah, angka,
  dan gap apa adanya termasuk yang gagal; tidak ada klaim perangkat
  fisik/LiveKit/Azure/Cartesia di dalamnya.

---

## Verifikasi akhir irisan

Seluruh AC `08` §5 (A1–A12) dipetakan ke test/smoke di atas dan
hasilnya dicatat dengan bukti yang dijalankan: `gofmt`/`go vet`/
`go test ./...` dengan fake adapter, test beban 50 sesi fake, pindai
key/token/transkrip di log+respons+bundle, dan smoke Gemini nyata V6.4.
Item `SECURITY_GATE.md` yang masih terbuka untuk rilis publik
(verifikasi email, reset, ekspor/hapus akun, MFA admin, backup restore
drill, keputusan segmen #1 dan retensi #10) tetap dinyatakan terbuka —
irisan ini selesai sebagai beta tertutup speaking yang terbukti, bukan
izin rilis, bukan bukti perangkat fisik, dan bukan bukti LiveKit/
Azure/Cartesia/OpenAI.
