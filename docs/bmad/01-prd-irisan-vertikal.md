# PRD: LERIVO — Irisan Vertikal Pertama (Backend)

BMad Method · Peran: Analyst + PM · 23 Des 2026 · Status: siap dibangun
setelah persetujuan Juragan atas dokumen ini.
Sumber: `docs/BASE_KNOWLEDGE.md`, `docs/AUDIT_DOKUMEN.md`,
`docs/KEPUTUSAN_TERBUKA.md`, `docs/RISET_PROVIDER_VOICE.md`,
`docs/SCOPE_CONTRACT.md`, `docs/SECURITY_GATE.md`.
Dokumen turunan: `02-epics-stories.md` (epic & story dari PRD ini).
`docs/implementation-pack/` read-only dan tidak diubah oleh dokumen ini.

## 1. Masalah dan tujuan irisan ini

LERIVO punya UI mobile lengkap dengan data contoh dan dokumen arsitektur
yang koheren, tetapi belum punya backend sama sekali: tidak ada akun,
tidak ada state belajar kanonis, tidak ada quota, tidak ada konfigurasi
provider. Audit dokumen menyimpulkan fondasi engineering kuat, tetapi
definisi produk (segmen, MVP cutline, konten, ekonomi voice) belum
diputuskan. Irisan pertama ini **bukan** rilis produk dan bukan MVP
penjualan. Tujuannya satu: membuktikan rantai inti backend ujung ke ujung
dengan data nyata —

> daftar → onboarding → lihat katalog → kerjakan assessment → skor +
> progress/XP/streak tercatat → entitlement menentukan quota voice →
> reservasi sesi voice memotong quota secara atomik → admin mengkonfigurasi
> provider per kemampuan dengan pagar biaya

— di atas Go modular monolith pemilik state kanonis, tanpa satu pun
placeholder, stub, atau mock yang disajikan sebagai fitur. Yang belum
dibangun dinyatakan eksplisit di §7, bukan disembunyikan.

Irisan ini sengaja **tidak** menunggu semua keputusan terbuka selesai,
tetapi juga tidak menebaknya: setiap titik yang menyentuh keputusan
terbuka ditandai `[NEEDS CLARIFICATION]` atau `[ASSUMPTION]` sesuai
`docs/KEPUTUSAN_TERBUKA.md`, dan desainnya dibuat agar keputusan final
bisa masuk tanpa bongkar besar (mis. angka quota dan harga adalah data
plan di database, bukan konstanta kode).

## 2. Pengguna irisan ini

- **Learner** — pengguna mobile yang mendaftar, onboarding, belajar dari
  katalog seed, mengerjakan assessment, melihat progress. Segmen persis
  (usia, bahasa ibu, negara) masih `[NEEDS CLARIFICATION]` #1; irisan ini
  tidak boleh dirilis ke pengguna nyata sebelum keputusan itu diambil,
  terutama bila ada kemungkinan pengguna di bawah umur (produk merekam
  suara dan membangun learner memory — lihat `docs/SECURITY_GATE.md`).
- **Admin** — Juragan/operator: mengkonfigurasi provider per kemampuan,
  pagar biaya, memberi/mencabut entitlement secara manual, melihat audit
  log. Satu peran admin saja di irisan ini; RBAC berjenjang di luar scope.

## 3. Invariant (keputusan terkunci, tidak boleh dilanggar)

1. **Go modular monolith pemilik state kanonis** (auth, profil, katalog,
   attempt, progress, entitlement, quota ledger, konfigurasi provider).
   Mobile untrusted: semua otorisasi, scoring, dan quota di server.
2. **Provider di balik adapter, dikonfigurasi per kemampuan** (realtime,
   pronunciation, TTS) di admin; mobile tidak tahu provider. Kombinasi
   terkunci: Gemini Live utama + OpenAI Realtime mini cadangan, transport
   LiveKit, Azure Pronunciation, Cartesia TTS (`RISET_PROVIDER_VOICE.md`).
3. **Kredensial provider permanen tidak pernah ke mobile** dan tidak
   pernah muncul utuh di respons API/log; mobile hanya menerima token
   sesi berumur pendek (di irisan berikutnya, saat sesi live dibangun).
4. **Usage ledger append-only**; saldo quota adalah turunan ledger +
   reservasi aktif, bukan kolom yang diedit bebas.
5. **Konten published berversi dan immutable**; answer key tidak pernah
   ada di payload mobile.
6. **Deny-by-default**: endpoint tanpa token valid ditolak; akses lintas
   pengguna ditolak; endpoint admin menolak learner.
7. **Tidak ada placeholder/stub/mock sebagai fitur.** Fitur yang belum
   ada tidak punya endpoint/UI palsu; ia tercatat di §7 sebagai di luar
   scope beserta pemicunya.
8. **Ekonomi volume**: harga usulan $4.99/bln atau $39.99/thn, quota
   longgar ±300 menit/bln, free tier kecil ±10 menit voice — angka final
   setelah spike mengukur biaya nyata; di irisan ini angka itu hidup
   sebagai data plan yang bisa diubah admin, bukan janji produk.

## 4. Scope persis irisan pertama

### 4.1 Auth — register, login, refresh

- Register email + kata sandi; login; refresh token **berotasi** dengan
  deteksi reuse (token lama dipakai lagi → seluruh keluarga sesi dicabut);
  logout mencabut sesi di server.
- Kata sandi di-hash dengan algoritma hashing kata sandi modern
  (Argon2id atau bcrypt; pilihan dicatat di ADR slice), tidak pernah
  tersimpan/log dalam bentuk asli.
- Access token berumur pendek, refresh token berumur lebih panjang;
  TTL persis adalah keputusan implementasi slice yang dicatat, bukan
  ditebak diam-diam. `[ASSUMPTION]` access 15 menit, refresh 30 hari.
- Rate limit per IP dan per akun pada register/login/refresh.
- Error stabil `code/message/details/request_id`; login gagal tidak
  membocorkan apakah email terdaftar.
- Di luar irisan ini (tetapi gerbang deploy di `SECURITY_GATE.md`):
  verifikasi email, reset kata sandi, login sosial, MFA. Irisan ini
  tidak boleh dianggap siap pengguna nyata tanpa ketiganya yang relevan.

### 4.2 Profil learner + onboarding

- Profil dibuat otomatis saat register; onboarding mengisi: nama
  panggilan, tujuan belajar, level awal **pengakuan sendiri** (bukan
  placement test), target menit harian, timezone (IANA), bahasa UI
  pilihan pengguna `[ASSUMPTION]` disimpan sebagai preferensi, keputusan
  bahasa UI produk #7 tetap terbuka.
- Status onboarding (`belum_mulai/sedang/selesai`) tersimpan di server;
  learner bisa mengubah jawaban onboarding sesudahnya (partial update).
- Timezone learner adalah dasar perhitungan streak dan batas harian;
  tanpa timezone valid onboarding tidak bisa dinyatakan selesai.

### 4.3 Katalog kursus/lesson — seed kecil yang nyata

- Model: course → module → lesson → exercise, konten published berversi
  dan immutable; perubahan konten = versi baru, attempt lama tetap
  menunjuk versi yang dikerjakan.
- Seed nyata minimal `[ASSUMPTION]`: 1 course level A1, 2 module,
  6 lesson, tiap lesson 5 exercise pilihan ganda (total 30 soal) dengan
  answer key hanya di server. Seed ditulis sebagai data berversi di repo
  dan dimuat lewat migrasi/seed command yang idempoten (dijalankan dua
  kali tidak menggandakan).
- **Kejujuran konten**: seed ini membuktikan pipa katalog→attempt→skor,
  bukan kurikulum final. Scope CEFR, jumlah lesson, penulis/validator,
  dan lisensi materi tetap `[NEEDS CLARIFICATION]` #3; seed tidak boleh
  dipasarkan sebagai kurikulum LERIVO.
- API katalog: daftar course, detail course/module/lesson, isi lesson
  tanpa answer key; cursor pagination sesuai standar kontrak.

### 4.4 Satu jenis assessment — attempt + skor

- Jenis tunggal irisan ini: **pilihan ganda** (multiple choice) dari
  exercise lesson, dinilai deterministik di server. Dipilih karena
  membuktikan lifecycle attempt→skor→progress tanpa bergantung pada
  provider AI/voice yang belum di-spike; pronunciation dan feedback AI
  adalah irisan berikutnya.
- Lifecycle attempt: `mulai → dikirim (submitted) → dinilai (scored)`;
  satu attempt aktif per lesson per learner; submit idempoten
  (idempotency key) — submit ulang dengan key sama mengembalikan hasil
  yang sama, tidak menilai dua kali dan tidak memberi XP dua kali.
- Skor: persen benar (0–100) + rincian per soal benar/salah **tanpa**
  membocorkan answer key soal yang belum dikerjakan; ambang lulus
  `[ASSUMPTION]` ≥70% menandai lesson selesai.
- Attempt tersimpan permanen (soal versi berapa, jawaban, skor, waktu)
  sebagai bahan mastery/analytics nanti; mastery engine sendiri di luar
  scope irisan ini.

### 4.5 Progress, XP, streak

- Progress per lesson (`belum_mulai/sedang/selesai`, skor terbaik,
  jumlah attempt) dan ringkasan dashboard learner (lesson selesai,
  total XP, streak saat ini, target harian tercapai/tidak).
- XP deterministik dan idempoten `[ASSUMPTION]`: lesson selesai pertama
  kali +20 XP, attempt lulus berikutnya +5 XP, onboarding selesai +10 XP.
  XP hanya dari event server (attempt dinilai, onboarding selesai),
  tidak pernah dari klaim mobile; `active_minutes` tidak diterima dari
  klien (temuan audit #16).
- Streak dihitung dari hari kalender timezone learner yang punya
  aktivitas belajar yang dinilai server (attempt scored); hari tanpa
  aktivitas memutus streak; perhitungan terbukti dengan test di batas
  tengah malam dua timezone berbeda.
- Achievement/challenge/leaderboard di luar scope.

### 4.6 Entitlement / subscription

- Model plan sebagai data: `free` dan `premium` `[ASSUMPTION]` dengan
  quota voice per periode (free 600 detik, premium 18.000 detik ≈
  300 menit) dan akses katalog (irisan ini: semua lesson seed terbuka
  untuk kedua plan; pembatasan konten per plan menyusul saat konten
  nyata ada — dinyatakan, bukan dipalsukan).
- Register otomatis memberi entitlement `free` aktif. Admin dapat
  memberi/mencabut `premium` manual dengan alasan tercatat di audit log
  (jalur operator/beta); masa berlaku entitlement eksplisit
  (`mulai/berakhir`), kedaluwarsa menurunkan ke `free` secara otomatis.
- Pemeriksaan entitlement adalah fungsi server tunggal yang dipakai
  quota voice; mobile hanya menampilkan status dari server.
- **Pembayaran di luar scope**: tidak ada verifikasi receipt App
  Store/Google Play, tidak ada payment provider, tidak ada harga yang
  dihitung mobile. Itu menunggu keputusan payment + kebijakan store;
  grant manual admin bukan pengganti pembayaran dan tidak boleh
  disajikan sebagai fitur beli.

### 4.7 Quota voice — ledger + reservasi sesi

Ini inti risiko ekonomi produk (audit kritis #3/#4) dan harus benar
sebelum sesi voice live apa pun dibangun.

- **Ledger append-only**: setiap perubahan quota adalah entri
  (`grant`, `reserve`, `settle`, `release`, `expire`, `adjust`) dengan
  learner, jumlah detik, referensi (reservasi/plan/admin), waktu, dan
  idempotency key. Entri tidak diedit/dihapus; koreksi = entri `adjust`
  baru. Saldo tersedia = total grant periode − settle − reservasi aktif.
- **Reservasi sesi**: sebelum sesi voice dimulai, server mereservasi
  detik secara atomik: `min(saldo tersedia, batas sesi maksimum)`
  `[ASSUMPTION]` batas sesi 15 menit (900 detik). Saldo tidak cukup →
  reservasi ditolak dengan error stabil, tidak ada reservasi parsial
  diam-diam di bawah minimum `[ASSUMPTION]` minimum 60 detik.
- **Satu reservasi aktif per learner**; reservasi kedua saat yang
  pertama aktif ditolak (bukan antre diam-diam).
- **Heartbeat + cutoff**: reservasi punya TTL; heartbeat berkala
  memperpanjang selama sesi hidup dan saldo masih menaungi; saat quota
  habis atau heartbeat berhenti melewati TTL, reservasi ditutup
  (cutoff) dan sisa yang tidak terpakai dikembalikan lewat `release`.
  Mekanisme persis heartbeat/cutoff adalah `[NEEDS CLARIFICATION]` #5
  pada level produk; irisan ini mengunci mekanisme teknis di atas
  sebagai `[ASSUMPTION]` yang terbukti test, agar sesi tak berakhir
  tidak pernah berarti tagihan provider berjalan tanpa batas.
- **Settle dari usage nyata**: saat sesi berakhir, usage aktual (detik)
  di-settle terhadap reservasi; kelebihan pakai di luar reservasi tidak
  bisa terjadi karena cutoff; selisih reservasi−aktual di-release.
  Sumber usage di irisan ini adalah laporan usage yang masuk lewat
  jalur webhook adapter terverifikasi tanda tangan (kontraknya dibangun
  dan diuji sekarang); **sesi voice live ke provider belum dibangun**
  (lihat §7) sehingga belum ada usage provider sungguhan — ini dinyatakan
  terang, bukan disimulasikan seolah-olah live.
- **Konkurensi terbukti**: N permintaan reservasi paralel untuk learner
  yang sama tidak pernah membuat total reservasi+settle melebihi grant.
- Periode quota mengikuti periode entitlement; reset periode = grant
  baru, bukan menghapus ledger lama.

### 4.8 Konfigurasi provider per kemampuan + pagar biaya (admin)

- Tiga kemampuan terpisah: `realtime`, `pronunciation`, `tts`. Untuk
  tiap kemampuan admin mengatur: provider aktif, urutan fallback,
  model/voice identifier, biaya tercatat per menit (sen/menit, integer),
  dan status aktif/nonaktif. Routing/fallback dan **paksa pindah dari
  admin tanpa deploy** adalah perilaku konfigurasi ini; eksekusi
  panggilan provider live menyusul irisan voice.
- **API key terenkripsi saat disimpan** (kunci enkripsi dari secret
  manager/environment, bukan di database/repo), hanya ditampilkan
  ter-mask (mis. 4 karakter terakhir), tidak pernah dikembalikan utuh,
  tidak pernah masuk log. Mengganti key adalah aksi admin teraudit.
- **Pagar biaya per provider**: batas belanja harian (integer minor
  units) per provider; pemakaian biaya tercatat dari settle usage ×
  biaya per menit konfigurasi; saat batas tercapai perilaku terkunci:
  beralih ke provider fallback termurah yang masih di bawah batasnya,
  atau menolak reservasi sesi baru dengan error stabil bila tidak ada —
  tidak pernah diam-diam melewati batas. Ambang peringatan `[ASSUMPTION]`
  80% batas harian memunculkan status peringatan di admin + log alert.
- Kill switch per kemampuan: admin menonaktifkan kemampuan → reservasi
  baru untuk kemampuan itu ditolak; sesi/reservasi aktif ditutup lewat
  mekanisme cutoff yang sama.
- Semua aksi admin (ubah konfigurasi, ganti key, grant entitlement,
  kill switch) masuk **audit log append-only** (siapa, apa, sebelum→
  sesudah tanpa rahasia, kapan).
- Admin pertama dibuat lewat bootstrap environment saat deploy pertama
  (bukan register publik); tidak ada endpoint membuat admin dari learner.

### 4.9 Platform & kontrak (penopang irisan, bukan fitur produk)

- Go modular monolith: modul `identity, learner, curriculum, learning,
  assessment, progress, subscription, voice, content_admin, platform`
  sesuai `BASE_KNOWLEDGE.md`; cross-domain lewat exported application
  interface, dilarang import repository domain lain.
- PostgreSQL authoritative, migrasi berversi; Redis hanya bila terbukti
  perlu di irisan ini `[ASSUMPTION]` belum dipakai — rate limit dan TTL
  reservasi cukup di PostgreSQL pada skala irisan ini; menambah Redis
  menunggu bukti kebutuhan.
- Python/FastAPI **tidak dibangun** di irisan ini (`[ASSUMPTION]` #11:
  belum ada workload AI yang membuktikannya perlu; assessment irisan ini
  deterministik di Go).
- REST `/v1`, OpenAPI sebagai kontrak yang diuji (contract test),
  error stabil, cursor pagination, UTC ISO-8601, uang integer minor
  units, idempotency pada submit attempt, reservasi, settle, grant.
- Health check, log terstruktur tanpa rahasia/PII berlebih, konfigurasi
  production menolak nilai dev/placeholder (gagal start).
- Queue/outbox: hanya bila ada kebutuhan async nyata di irisan ini
  (kedaluwarsa entitlement/reservasi bisa job terjadwal sederhana);
  transactional outbox penuh menunggu event lintas domain pertama yang
  nyata, dicatat sebagai keputusan slice, bukan dibangun seremonial.

## 5. Kebutuhan non-fungsional terukur

- API non-AI P95 ≤500 ms pada beban uji irisan (target dokumen; diukur,
  bukan diklaim — hasil ukur dicatat saat verifikasi slice).
- Semua AC di `02-epics-stories.md` lulus test otomatis yang benar-benar
  dijalankan; tidak ada klaim lulus tanpa bukti (aturan repo).
- Akses lintas pengguna, token kedaluwarsa/dicabut, dan bypass quota
  dari klien terbukti ditolak dengan test keamanan dasar
  (`SECURITY_GATE.md` bagian verifikasi akhir, subset irisan ini).
- Seed + migrasi dari database kosong menghasilkan katalog yang sama
  persis (deterministik) di dua kali jalan.

## 6. Di luar scope irisan ini (eksplisit)

| Di luar scope | Kenapa / pemicu masuk |
|---|---|
| Sesi voice realtime live (Gemini Live/LiveKit), token ephemeral ke mobile, transkrip | Menunggu spike provider (latensi, barge-in, webhook usage, biaya nyata) — audit kritis #4/#5; irisan ini membangun ledger/reservasi/konfigurasi yang menjadi prasyaratnya |
| Pronunciation assessment (Azure), TTS materi (Cartesia) sebagai panggilan live | Konfigurasinya dibangun sekarang; eksekusi setelah jalur realtime terbukti |
| Placement test, learning engine adaptif, mastery, spaced repetition, rekomendasi | Butuh konten + data attempt nyata dulu; attempt irisan ini adalah bahan bakunya |
| Assessment writing/grammar/vocabulary/speaking + feedback AI | Satu jenis dulu (pilihan ganda deterministik); AI feedback menunggu keputusan orchestration #6 + eval |
| Pembayaran (store receipt, payment provider), harga final | Keputusan payment/store belum diambil; grant manual admin untuk beta/operator saja |
| Verifikasi email, reset kata sandi, login sosial, MFA | Gerbang sebelum pengguna nyata (`SECURITY_GATE.md`), bukan prasyarat membuktikan rantai inti |
| Admin web UI | Irisan ini API admin + audit; UI admin menunggu keputusan stack admin web. Konfigurasi provider dibuktikan lewat API terautentikasi, bukan layar palsu |
| Wiring mobile ke API (mengganti data contoh) | UI sudah lengkap dengan data layer bertipe; wiring adalah irisan tersendiri setelah kontrak `/v1` stabil |
| Konten kurikulum nyata, authoring/review/publish UI | Keputusan konten #3; seed kecil hanya membuktikan pipa |
| Push notification, email transaksional, ekspor/hapus akun, analitik produk | Belum ada pemilik/keputusan (audit #9); hapus akun + retensi adalah gerbang deploy |
| Python AI service, microservices, K8s, Kafka | Anti-prematur; hanya dengan bukti + ADR |
| Web learner | Di luar scope produk (`SCOPE_CONTRACT.md`) |

## 7. Risiko dan gap jujur

1. **Segmen/usia belum diputuskan (#1)** — risiko terbesar. Irisan ini
   aman dibangun (tidak merekam suara, tidak ada learner memory), tetapi
   **tidak aman dirilis** ke segmen yang belum diputuskan. Bila ternyata
   ada pengguna di bawah umur, consent/retensi harus dirancang ulang
   sebelum voice apa pun.
2. **Ekonomi voice belum terukur** — biaya/menit Gemini Live ±$0.013
   adalah estimasi riset 23 Des 2026, belum spike. Angka quota plan
   (600/18.000 detik) dan batas sesi 900 detik adalah `[ASSUMPTION]`;
   pagar biaya harian adalah remnya, tetapi margin nyata baru diketahui
   setelah spike. Harga provider berubah cepat; verifikasi ulang sebelum
   komitmen.
3. **Mekanisme heartbeat/cutoff provider belum terbukti** — Gemini
   kontrol server/webhook-nya belum terverifikasi penuh
   (`RISET_PROVIDER_VOICE.md`). Desain reservasi irisan ini mengasumsikan
   server bisa memutus sesi; bila spike membuktikan tidak bisa, desain
   cutoff (mis. token sesi berumur = sisa reservasi) harus berubah —
   ledger/reservasi tetap berlaku.
4. **Konten seed bukan kurikulum** — 30 soal A1 tidak membuktikan
   kualitas belajar apa pun; risiko mengira pipa selesai = produk
   selesai. Produksi konten tetap pekerjaan terbesar yang belum
   direncanakan (#3).
5. **Grant premium manual tanpa pembayaran** — cukup untuk beta
   tertutup, tetapi membuka risiko penyalahgunaan bila endpoint admin
   bocor; mitigasi: deny-by-default, audit log, rate limit, bootstrap
   admin hanya dari environment.
6. **Tanpa verifikasi email/reset**, akun irisan ini belum layak
   pengguna nyata; jangan membuka registrasi publik dari irisan ini.
7. **Satu jenis assessment deterministik** belum menyentuh janji
   speaking-centred produk; nilai irisan ini adalah fondasi state yang
   benar, bukan diferensiasi. Jangan memasarkan irisan ini sebagai
   tutor speaking.
8. **Keputusan teknis slice** (router/DI Go, sqlc/pgx, TTL token,
   algoritma hash) adalah `[ASSUMPTION]` #12 — dicatat sebagai ADR slice
   saat dibangun, mengikuti preferensi dokumen (sqlc), bukan dikunci
   diam-diam di PRD ini.

## 8. Definisi selesai irisan

Irisan selesai bila seluruh epic di `02-epics-stories.md` lulus uji
penerimaannya dengan bukti test yang dijalankan, dan skenario ujung ke
ujung berikut terbukti pada database bersih: register learner → onboarding
selesai (+XP) → katalog seed terbaca tanpa answer key → attempt pilihan
ganda dinilai, lesson selesai, XP + streak tercatat → entitlement free
memberi quota 600 detik → reservasi 600 detik berhasil, reservasi kedua
ditolak, heartbeat memperpanjang, settle 420 detik mengembalikan 180
detik ke saldo, ledger menunjukkan seluruh entri berurutan → admin
mengubah provider realtime + pagar biaya, perubahan teraudit, key tidak
pernah tampil utuh → pagar biaya tercapai menolak/mengalihkan reservasi
baru sesuai aturan. Di luar itu, §6 tetap dinyatakan belum ada.
