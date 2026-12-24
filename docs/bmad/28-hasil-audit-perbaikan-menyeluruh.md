# 28 — Hasil audit + perbaikan menyeluruh LERIVO (24 Des 2026, sore)

Verifikasi gabungan tiga batch perbaikan atas audit 25 (design),
26 (fungsional), 27 (kode). Peran: BMad QA+release. Dokumen ini
mencatat yang **terbukti** sesudah perbaikan, bukan klaim batch.

## Hitungan temuan tiga audit

| Audit | Kritis/Critical | Tinggi/Mayor/High | Sedang/Medium | Rendah/Minor/Low | Total |
|---|---|---|---|---|---|
| 25 design (64 layar + sistem) | 9 | 43 | — | 22 | 74 |
| 26 fungsional web | 2 | 5 | 12 | 10 | 29 |
| 27 kode backend+mobile | 3 | 12 | 20 | 13 | 48 |
| **Total** | **14** | **60** | **32** | **45** | **151** |

## Bukti verifikasi gabungan (lokal, 24 Des 2026)

- Backend: `gofmt -l` bersih, `go vet ./...` bersih,
  `go test ./... -count=1` dengan `TEST_DATABASE_URL` PostgreSQL
  lokal: **58 PASS, 0 SKIP, 0 FAIL** (httpapi 14,9 dtk) — kelas
  "hijau karena skip" audit 27 H-9 tertutup di lokal; workflow CI
  baru `.github/workflows/api.yml` menjalankan suite yang sama
  dengan service PostgreSQL (belum terbukti jalan di GitHub;
  file workflow-nya sendiri lokal saja — snapshot konektor
  ditolak 403 untuk `.github/workflows`, perlu push git biasa
  dari mesin Juragan agar CI benar-benar terpasang).
- Mobile: `tsc --noEmit` strict bersih; unit **38/38**
  (voice 11, startup 5, errors 9, hash 4, client-fixes 9 baru).
- API probe lokal (backend hasil perbaikan + PostgreSQL lokal,
  akun baru): register 201, katalog 200, lesson terkunci
  `l-a1-food` → `POST start` **403 LESSON_LOCKED** dan
  `POST complete` **403** (audit 26 K1 tertutup di server, bukan
  kosmetik); 4× submit lesson pertama dengan klaim
  `durationSeconds=86400` → `minutesToday=5` (tercap durasi
  lesson), `sessionsThisWeek=1`, history **1 baris** (audit 26 K2
  + 27 H-12 tertutup).
- Web alur utama (export web lokal menunjuk backend lokal,
  Chromium CDP 390×844, 26 screenshot
  `apps/mobile/docs/screenshots/qa28-verify/`, dilihat sungguhan):
  welcome → sign-in → forgot → register → home → path → lesson
  gagal 0% dengan penjelasan per soal → tutor setup → progress →
  assessment center → profil → plans → privacy → help/legal.
  Home: Quick Practice utuh tidak terpotong nav (25 C1), grafik
  mingguan memuat hari ini "incl. today" (26 S6). Tutor setup:
  bagian Style terlihat di atas footer (25 D2). Plans: tanpa copy
  demo, jujur "Checkout is not available yet" (25 S9/F1).
  Screenshot design batch (`fix-design-25/`, 54 file) diverifikasi
  sampel kritis: C7 dark "New word" terbaca + aksi Practise
  terlihat (25 terburuk #1).
- Regresi kecil ditemukan & diperbaiki di verifikasi ini: sesudah
  submit gagal, footer player masih menawarkan "Finish lesson"
  dengan jawaban sama (sisi UI audit 26 K2). Sekarang footer
  menjadi "Try the lesson again" selama hasil gagal tampil
  (`homeLearn.tsx`); `tsc` bersih sesudahnya. Bukti visual ulang
  tidak bersih karena run kedua memulihkan jawaban tersimpan
  (yang sekaligus membuktikan resume jawaban audit 26 S1) —
  dinyatakan apa adanya.

## Yang diperbaiki terbukti (per audit)

- **25 design**: potongan footer/nav di layar kritis (C1, C4, D2,
  E5, G1), pill putih dark tak terbaca (C7), toast menimpa CTA
  (D7), layar placeholder social sign-in (B6), copy demo/dev
  bocor (S9), label/eyebrow berlebihan dikurangi (S5), desktop
  1440 tidak lagi kolom polos (S3), kontras/target sentuh
  (27 M-15) — bukti screenshot `fix-design-25/` + `qa28-verify/`.
  Pose Leri masih terbatas (lihat sisa).
- **26 fungsional**: K1 kunci lesson ditegakkan server 403 +
  status kunci di UI; K2 anti-farming menit/sesi/history +
  footer tidak menawarkan Finish ulang; T1/T2 state
  assessment/onboarding/lesson persisten melewati refresh
  (draft lokal ter-scope user); S2 banner ekspor tidak hilang
  saat 429; S3 state bubble tutor; S4 deep-link palsu
  LessonComplete/SkillDetail/mode divalidasi; S6 grafik mingguan
  memuat hari ini; S9 tanggal/sapaan/bahasa konsisten
  (unit client-fixes). T3/T4/T5 **belum** — lihat sisa.
- **27 kode**: pagar biaya voice byte-rate (C-1), retry/output
  text tutor terhitung budget + `maxOutputTokens` + cost=0
  ditolak (C-2, migrasi 0010 constraint), hapus akun verifikasi
  password dulu (C-3), reservasi generik/quota paralel/reaper
  reservasi text/bypass Pro scenario/assessment
  transcript+deadline+cooldown/rate-limit proxy
  (`TRUSTED_PROXIES`)/outbox claim/ekspor purge+isi lengkap/
  voice connect revalidasi/farming XP-menit (H-1…H-12),
  pagination cursor, consent policy version, level onboarding
  tidak menimpa placement, validasi preferensi (M-1/M-3/M-4/M-5)
  — masing-masing ada tes regresi bernama di
  `audit_fixes_test.go` (19 tes) yang lolos dengan PostgreSQL
  nyata, bukan skip.

## Deploy InstaBox: BELUM terlaksana (blocker jujur)

Token SSH InstaBox yang diberikan Juragan di percakapan utama
**tidak sampai ke konteks agent QA ini**, jadi deploy tidak bisa
dijalankan dari sini dan tidak dicari dari sumber lain.
Artefak deploy sudah disiapkan & terverifikasi lokal di
`~/workspace/tools/qa28-run/deploy/` (biner lokal, di luar repo):
`bin/lerivo-api`, `bin/lerivo-seed`, `bin/lerivo-adminctl`
(static linux/amd64 dari working tree hasil perbaikan) dan
`web/` (export web 5,7 MB, `EXPO_PUBLIC_API_URL` menunjuk API
publik, bundle `AppEntry-bc9c8a652a4c6a966294179db3f6ab33.js`;
export pertama sempat memakai cache bundle lokal dan ditangkap
sebelum deploy — export ulang `--clear` terverifikasi memuat URL
publik).

Langkah deploy yang tersisa (satu sesi SSH): salin biner ke
`/data/workspace/lerivo/bin/` + web ke `/data/workspace/lerivo/web`,
jalankan seed/migrasi (migrasi **0010** ikut runner), isi
`TRUSTED_PROXIES` di `.env` mesin sesuai proxy InstaBox (alamat
proxy yang terlihat sebagai `RemoteAddr` di log/`X-Forwarded-For`
— jangan `0.0.0.0/0`), restart `lerivo-api` + `lerivo-web`,
pastikan port 18080/18081 tetap terpublish, lalu verifikasi luar.

Verifikasi luar saat dokumen ini ditulis (build **lama** masih
live): health `{"status":"ok"}`, web 200, register 201 — tetapi
probe yang sama membuktikan build lama masih rentan: lesson
terkunci bisa di-start/complete 200 dan 4× submit menggelembungkan
`minutesToday` ke 5765. Jadi perbaikan di atas **belum** dirasakan
pengguna web sampai deploy dijalankan.

## Sisa jujur (belum beres, bukan placeholder)

- **Key Gemini belum masuk** di InstaBox: voice, tutor teks,
  writing feedback tetap 503 jujur (26 T3). Jalur:
  `/data/workspace/lerivo/set-gemini-key.sh` di mesin.
- **Email produksi belum ada** (26 T4): verifikasi/reset tanpa
  jalur pengguna selain operator; outbox sudah anti dobel-kirim
  tapi SMTP belum dikonfigurasi.
- **Pembayaran/checkout belum ada**: plans jujur menampilkan
  checkout belum tersedia; IAP/store billing belum dibangun.
- **Konten starter** (26 T5): 1 kursus A1, 6 lesson MCQ,
  pronunciation ketik, Word of the Day belum personal per level;
  kurikulum A1–B1 belum ditulis.
- **Pose Leri terbatas** (±6 cutout berulang, foto café masih di
  beberapa konteks, 25 S7); animasi hidup belum dinilai dari
  rekaman (25 S10).
- Social sign-in, push notification, Azure pronunciation,
  Cartesia TTS, OpenAI Realtime fallback, LiveKit: belum
  terhubung (terlabel jujur di UI, bukan fitur).
- iOS: modul audio native belum ada; APK v6 belum dibangun dari
  hasil perbaikan ini (biner lokal).
- Legal masih draft; bundle web masih satu chunk ±1,1 MB dan
  kode demo ikut ter-bundle tergerbang flag (27 M-14);
  refresh token web di `localStorage`.
- CI GitHub baru ditambah, belum terbukti hijau di GitHub;
  InstaBox gratis pause idle — rumah pengujian, bukan produksi.
- Screenshot PNG/APK/biner tetap lokal; snapshot konektor hanya
  teks, jadi remote tidak memuat bukti visual/biner.
