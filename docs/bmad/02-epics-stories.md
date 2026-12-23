# Epics & Stories: LERIVO — Irisan Vertikal Pertama (Backend)

BMad Method · Peran: Analyst + PM · 23 Des 2026 · Status: siap dibangun
setelah persetujuan Juragan atas `01-prd-irisan-vertikal.md`.
Sumber: PRD irisan vertikal §4–§8. Setiap epic harus lulus uji
penerimaannya sebelum epic berikutnya yang bergantung padanya dimulai.
Story: tujuan, cakupan, acceptance criteria (AC) terukur. Tidak ada
story yang boleh selesai dengan placeholder/stub/mock sebagai fitur;
yang belum dibangun ada di PRD §6, bukan disamarkan di sini.

Urutan bangun mengikuti dependensi: E0 platform → E1 auth → E2 profil/
onboarding → E3 katalog seed → E4 assessment+progress → E5 entitlement/
quota ledger+reservasi → E6 konfigurasi provider admin+pagar biaya.
E5 dan E6 bisa paralel setelah E1; E4 butuh E2+E3.

---

## Epic 0 — Platform Go modular monolith minimal

**Uji penerimaan epic:** dari repo bersih, satu perintah menaikkan API +
PostgreSQL, migrasi jalan dari database kosong, `GET /v1/health`
mengembalikan sehat, dan konfigurasi production dengan nilai
dev/placeholder membuat proses gagal start (bukan jalan diam-diam).

- **0.1 Kerangka layanan.** Go modular monolith (modul sesuai PRD §4.9),
  REST `/v1`, error stabil `code/message/details/request_id`, log
  terstruktur tanpa rahasia. AC: request tanpa token ke endpoint
  terproteksi ditolak 401 dengan error stabil; tidak ada rahasia di repo
  atau log (diperiksa dengan pencarian pola + test).
- **0.2 Migrasi + seed idempoten.** Migrasi berversi naik/turun; seed
  command idempoten. AC: migrasi+seed dijalankan dua kali dari kosong
  menghasilkan jumlah baris katalog/plan yang sama persis.
- **0.3 Kontrak OpenAPI + contract test.** OpenAPI `/v1` adalah kontrak;
  test memvalidasi respons endpoint irisan ini terhadap skema. AC:
  contract test gagal bila respons menyimpang dari OpenAPI (dibuktikan
  dengan satu mutasi sengaja saat pengembangan, lalu dikembalikan).
- **0.4 Keputusan teknis slice tercatat.** ADR singkat: router/DI, akses
  SQL (preferensi dokumen: sqlc), algoritma hash kata sandi, TTL token,
  tanpa Redis/Python di irisan ini beserta alasannya. AC: ADR ada di repo
  sebelum story fitur pertama digabung; tidak ada dependensi baru tanpa
  alasan + alternatif tercatat (`SCOPE_CONTRACT.md`).

## Epic 1 — Auth register/login/refresh

**Uji penerimaan epic:** pengguna mendaftar, login, memakai access token,
me-refresh (token lama tidak bisa dipakai lagi), memakai token lama
sekali lagi memicu pencabutan seluruh keluarga sesi, logout membuat
refresh berikutnya ditolak.

- **1.1 Register.** Email + kata sandi, validasi format + kekuatan
  minimal, email unik case-insensitive. AC: register sukses 201 +
  profil learner + entitlement `free` tercipta dalam satu transaksi;
  email duplikat 409 error stabil; kata sandi tidak ada di database/log
  dalam bentuk asli (test memeriksa hash, bukan plaintext).
- **1.2 Login + access token.** AC: kredensial benar memberi access
  token berumur pendek `[ASSUMPTION]` 15 menit; kredensial salah 401
  dengan pesan yang sama untuk email tak terdaftar maupun kata sandi
  salah; rate limit per IP + per akun terbukti menolak percobaan
  berlebih dengan 429.
- **1.3 Refresh berotasi + deteksi reuse.** AC: refresh sukses
  menerbitkan pasangan token baru dan membatalkan refresh lama; memakai
  refresh lama sesudah rotasi mencabut seluruh keluarga sesi (refresh
  terbaru pun ditolak sesudahnya) dan mencatat event keamanan di log.
- **1.4 Logout + pencabutan server.** AC: sesudah logout, refresh token
  sesi itu ditolak; sesi perangkat lain pengguna yang sama tidak ikut
  tercabut (kecuali lewat deteksi reuse 1.3).
- **1.5 Otorisasi deny-by-default + peran admin.** Peran `learner` dan
  `admin`; admin pertama hanya dari bootstrap environment. AC: learner
  mengakses endpoint admin ditolak 403; learner mengakses data learner
  lain ditolak 403/404 tanpa membocorkan keberadaan data; tidak ada
  endpoint publik yang bisa membuat admin.

## Epic 2 — Profil learner + onboarding

**Uji penerimaan epic:** learner baru menyelesaikan onboarding (nama,
tujuan, level pengakuan sendiri, target harian, timezone), statusnya
`sedang` di tengah jalan dan `selesai` di akhir, XP onboarding tercatat
sekali, dan profil bisa diubah sebagian sesudahnya.

- **2.1 Profil otomatis + baca/ubah sebagian.** AC: `GET` profil sendiri
  200; `PATCH` satu field tidak mengosongkan field lain (partial
  semantics terbukti test — temuan audit #16); profil orang lain tidak
  bisa dibaca/diubah.
- **2.2 Onboarding bertahap.** Jawaban tersimpan per langkah, bisa
  dilanjutkan. AC: status berpindah `belum_mulai → sedang → selesai`
  hanya bila semua field wajib valid; timezone bukan IANA valid ditolak
  422; menyelesaikan onboarding dua kali tidak memberi XP dua kali.
- **2.3 XP onboarding.** +10 XP `[ASSUMPTION]` sebagai event server
  idempoten. AC: total XP learner bertambah tepat 10, satu kali, dan
  terlihat di ringkasan progress (Epic 4).

## Epic 3 — Katalog kursus/lesson seed nyata

**Uji penerimaan epic:** katalog seed (1 course A1, 2 module, 6 lesson,
30 exercise pilihan ganda) terbaca lewat API tanpa satu pun answer key
di payload, dan memuat ulang seed tidak menggandakan atau mengubah
versi published.

- **3.1 Model katalog berversi immutable.** Course/module/lesson/
  exercise dengan versi konten; attempt menunjuk versi yang dikerjakan.
  AC: mengubah isi lesson terbit menciptakan versi baru; versi lama
  tetap bisa dibaca oleh attempt lama; tidak ada update in-place pada
  konten published (test menolak).
- **3.2 Seed kecil nyata.** Data seed berversi di repo `[ASSUMPTION]`
  1/2/6/30 seperti di atas, soal berbahasa Inggris benar secara bahasa
  untuk level A1, answer key hanya kolom server. AC: seed dua kali =
  katalog identik; hitungan course/module/lesson/exercise persis
  1/2/6/30; dokumen seed menyatakan ini bukan kurikulum final (#3).
- **3.3 API katalog tanpa answer key.** Daftar course, detail
  course/module/lesson, cursor pagination. AC: test memindai seluruh
  payload katalog dan gagal bila field answer key/jawaban benar muncul
  di mana pun; pagination cursor stabil (tidak ada item dobel/hilang
  antar halaman pada data seed).

## Epic 4 — Assessment pilihan ganda + progress/XP/streak

**Uji penerimaan epic:** learner mengerjakan lesson, submit dinilai di
server (skor persen + benar/salah per soal), lesson ≥70% menjadi
selesai, XP bertambah tepat sesuai aturan dan hanya sekali per event,
streak hari ini tercatat menurut timezone learner, submit ulang dengan
idempotency key yang sama mengembalikan hasil identik tanpa XP ganda.

- **4.1 Mulai attempt.** Satu attempt aktif per lesson per learner,
  menunjuk versi konten. AC: mulai attempt kedua saat yang pertama
  aktif mengembalikan attempt aktif yang sama (bukan membuat baru);
  soal yang dikirim tanpa answer key.
- **4.2 Submit + penilaian deterministik.** AC: skor = persen benar
  persis dari answer key server (test dengan pola jawaban diketahui:
  5/5=100, 3/5=60); jawaban untuk soal di luar attempt ditolak 422;
  submit idempoten — key sama, hasil sama, satu baris attempt scored.
- **4.3 Progress per lesson + ringkasan.** Status lesson, skor terbaik,
  jumlah attempt; ringkasan: lesson selesai, total XP, streak, target
  harian. AC: skor terbaik tidak turun oleh attempt berikutnya yang
  lebih rendah; status `selesai` hanya pada skor ≥70% `[ASSUMPTION]`.
- **4.4 XP event server idempoten.** Lesson selesai pertama +20,
  attempt lulus berikutnya +5 `[ASSUMPTION]`. AC: mengulang submit/
  attempt yang sama tidak menambah XP; tidak ada endpoint menerima XP
  atau `active_minutes` dari klien (test menolak field tersebut).
- **4.5 Streak timezone learner.** Hari aktivitas = hari kalender
  timezone learner dengan attempt scored. AC: test batas tengah malam
  lulus untuk dua timezone (mis. Asia/Jakarta dan America/New_York)
  dengan timestamp UTC yang sama menghasilkan hari streak yang benar
  masing-masing; hari kosong memutus streak; streak tidak bisa
  dimanipulasi dari klien.

## Epic 5 — Entitlement + quota voice ledger & reservasi

**Uji penerimaan epic:** learner free punya quota 600 detik; reservasi
600 detik berhasil, reservasi kedua ditolak, heartbeat memperpanjang,
settle 420 detik mengembalikan 180 detik, ledger append-only menunjukkan
grant→reserve→settle→release berurutan, dan 20 permintaan reservasi
paralel tidak pernah melebihi grant. Admin memberi premium (18.000
detik) dan mencabutnya, keduanya teraudit; premium kedaluwarsa turun ke
free otomatis.

- **5.1 Plan sebagai data + entitlement free otomatis.** Plan `free`
  600 detik/periode, `premium` 18.000 detik/periode `[ASSUMPTION]`,
  diubah lewat data bukan kode. AC: register memberi entitlement free
  aktif dengan periode eksplisit; mengubah angka plan di data mengubah
  grant periode berikutnya tanpa deploy kode.
- **5.2 Grant/cabut premium manual oleh admin.** Dengan alasan, masa
  berlaku, audit log. AC: learner tidak bisa memberi dirinya premium
  (403); grant tanpa alasan ditolak 422; kedaluwarsa entitlement
  menurunkan ke free pada pemeriksaan berikutnya tanpa intervensi manual.
- **5.3 Ledger append-only.** Entri `grant/reserve/settle/release/
  expire/adjust` dengan idempotency key; saldo turunan ledger +
  reservasi aktif. AC: tidak ada jalur API/kode yang mengedit atau
  menghapus entri (test + peninjauan); koreksi hanya lewat `adjust`
  baru; saldo hasil hitung ulang dari ledger sama dengan saldo API.
- **5.4 Reservasi atomik + satu aktif per learner.** Reservasi
  `min(saldo, 900 detik)` `[ASSUMPTION]`, minimum 60 detik. AC: saldo
  <60 detik ditolak error stabil tanpa reservasi parsial; reservasi
  kedua saat aktif ditolak 409; 20 reservasi paralel untuk learner sama
  menghasilkan tepat satu aktif dan total tidak melebihi grant.
- **5.5 Heartbeat, TTL, cutoff.** AC: heartbeat dalam TTL memperpanjang
  reservasi; tanpa heartbeat melewati TTL reservasi ditutup otomatis
  dan sisa detik kembali ke saldo lewat `release`; heartbeat sesudah
  cutoff ditolak; quota habis di tengah sesi menutup reservasi (cutoff)
  dan tidak ada settle melebihi yang direservasi.
- **5.6 Settle usage + webhook terverifikasi.** Usage aktual di-settle
  terhadap reservasi, selisih di-release; laporan usage masuk lewat
  webhook adapter dengan verifikasi tanda tangan + idempotency. AC:
  webhook tanda tangan salah ditolak 401 dan tidak mengubah ledger;
  webhook yang sama dikirim dua kali settle tepat sekali; settle
  melebihi reservasi ditolak/dipotong pada batas reservasi dengan
  catatan audit, tidak membuat saldo negatif.
- **5.7 Reset periode.** Periode baru = grant baru. AC: ledger periode
  lama utuh terbaca; saldo periode baru tidak mewarisi utang/kelebihan
  periode lama kecuali keputusan produk kelak menyatakan lain.

Catatan jujur Epic 5: belum ada sesi voice live, jadi belum ada usage
provider sungguhan yang masuk webhook. Yang dibuktikan epic ini adalah
mesin quota-nya; mengklaim voice sudah berjalan dari epic ini adalah
pelanggaran standar repo.

## Epic 6 — Konfigurasi provider per kemampuan + pagar biaya (admin)

**Uji penerimaan epic:** admin mengatur provider aktif + fallback +
biaya per menit + batas belanja harian untuk `realtime`,
`pronunciation`, dan `tts` secara terpisah; API key tersimpan terenkripsi
dan hanya tampil ter-mask; memaksa pindah provider berlaku tanpa deploy;
pagar biaya yang tercapai mengalihkan ke fallback termurah di bawah
batas atau menolak reservasi baru; kill switch menolak reservasi
kemampuan itu; semua perubahan ada di audit log tanpa rahasia.

- **6.1 Konfigurasi per kemampuan.** Provider aktif, urutan fallback,
  model/voice, biaya sen/menit integer, status aktif. AC: mengubah
  konfigurasi `tts` tidak mengubah `realtime`; konfigurasi tidak valid
  (provider tak dikenal, biaya negatif) ditolak 422; baca konfigurasi
  oleh learner ditolak 403.
- **6.2 API key terenkripsi + ter-mask.** AC: key yang disimpan tidak
  pernah dikembalikan utuh oleh endpoint mana pun (test memindai respons
  + log); tampilan hanya mask 4 karakter terakhir; nilai di database
  bukan plaintext (test memeriksa ciphertext ≠ key); ganti key teraudit
  tanpa mencatat key lama/baru.
- **6.3 Routing/fallback + paksa pindah tanpa deploy.** Keputusan
  provider untuk reservasi baru mengikuti konfigurasi saat itu juga.
  AC: sesudah admin memaksa pindah provider aktif, reservasi berikutnya
  tercatat memakai provider baru tanpa restart layanan (test membuktikan
  pada proses yang sama).
- **6.4 Pagar biaya harian.** Belanja hari ini per provider = Σ settle
  detik × biaya per menit; batas harian integer minor units. AC: saat
  batas provider aktif tercapai, reservasi baru beralih ke fallback
  termurah yang masih di bawah batasnya; bila semua di atas batas,
  reservasi ditolak error stabil dan tidak ada entri ledger reserve;
  status peringatan muncul pada ≥80% batas `[ASSUMPTION]`; batas tidak
  pernah dilewati diam-diam (test konkurensi reservasi di sekitar batas).
- **6.5 Kill switch per kemampuan.** AC: kemampuan nonaktif menolak
  reservasi baru dengan error stabil; reservasi aktif kemampuan itu
  ditutup lewat cutoff Epic 5 dan sisanya di-release; mengaktifkan lagi
  memulihkan reservasi tanpa deploy.
- **6.6 Audit log admin append-only.** Semua aksi admin Epic 5–6. AC:
  tiap perubahan konfigurasi/grant/kill switch punya entri siapa-apa-
  kapan dengan sebelum→sesudah; tidak ada rahasia di audit log (test
  memindai); entri audit tidak bisa diedit/dihapus lewat API.

Catatan jujur Epic 6: yang dibangun adalah konfigurasi, routing
keputusan, dan pagar biayanya. Panggilan live ke Gemini Live/OpenAI/
Azure/Cartesia, token ephemeral ke mobile, dan transkrip adalah irisan
voice berikutnya sesudah spike — bukan bagian epic ini dan tidak boleh
disajikan seolah sudah ada.

---

## Verifikasi akhir irisan

Skenario ujung ke ujung PRD §8 dijalankan sebagai test otomatis pada
database bersih dan hasilnya dicatat (perintah + keluaran), bersama:
contract test OpenAPI, test keamanan dasar (lintas pengguna, token
dicabut, bypass quota, answer key bocor, key provider bocor), dan
pengukuran P95 API non-AI terhadap target ≤500 ms. Item
`SECURITY_GATE.md` yang belum terpenuhi (verifikasi email, reset kata
sandi, consent/retensi voice, ekspor/hapus akun, backup restore drill,
dll.) tetap dinyatakan terbuka — irisan ini selesai sebagai fondasi,
bukan sebagai izin rilis ke pengguna nyata.
