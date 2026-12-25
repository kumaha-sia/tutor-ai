# Per-fitur 12 — Progress & milestones (24 Des 2026, malam WIB)

Stack VM (API 18190, web 18191, PG 55450), Chromium 390×844 +
1440×900, light + dark. Tidak deploy, tidak push, screenshot
untracked. Angka dicocokkan Home ↔ Progress ↔ Learn ↔ server
(`/me/progress`, `/me/milestones`, `/me/history`).

## Yang ditelusuri

User fresh (10 XP onboarding, streak 1, radar kosong jujur,
milestones 0) dan user kaya aktivitas (7 lesson termasuk
writing, 10 kata tersimpan): XP/goal/streak/minutesToday/sessions/
saved words/average score/milestones earned konsisten antar
layar dan server (150 XP, 38 menit hari ini, grafik mingguan bar
Thu = hari ini 38, bulanan bucket terakhir 38), toggle
Weekly/Monthly, skill radar + daftar skill + skill detail
(termasuk skill sampah), achievements preview, milestones
(hero next, earned, coming up; words-10 + five-lessons earned,
unsave di bawah ambang milestone tetap), history + semua filter,
refresh, offline reload (snapshot terakhir + banner jujur,
online lagi pulih), API skill sampah 404.

Catatan koreksi dari PF10: `usage.resetDate` 2027-01-01 bukan
bug — itu jendela kuota voice bulanan dan UI Usage sudah
menyebutnya "Voice quota resets …"; reset harian text/writing
disebut di error quota (2026-12-25). Tidak diubah.

## Temuan & perbaikan (0 tinggi, 4 sedang, 4 rendah)

### PF12-S1 (sedang) Filter History "Writing" mati, writing tanpa bukti
Completion lesson writing dicatat sebagai activity generik
"lesson"/"Lesson completed", jadi filter Writing selalu kosong
dan skill writing selamanya "No scored evidence yet" meski
lesson selesai. Perbaikan: activity kind `writing` dengan judul
lesson; bukti skill menghitung praktik tak-skor secara jujur
("Practised 1 time — no scored evidence yet", tanpa skor
karangan). Terbukti filter Writing menampilkan lesson-nya.

### PF12-S2 (sedang) Achievements preview menyembunyikan yang earned
Preview mengambil 4 milestone pertama urutan katalog (500 XP,
1.000 XP, Five lessons, Seven-day streak) — Word collector yang
earned tidak tampil, baris terlihat kebanyakan terkunci.
Perbaikan: earned dulu, lalu yang paling dekat target.

### PF12-S3 (sedang) Penurunan speaking disembunyikan
Growth negatif tampil "No growth measured yet" dan kartu
motivasi tetap generik. Perbaikan: badge "-x% vs last week" dan
copy jujur "Speaking time dipped this week — a short session
today helps." (tetap tanpa shame).

### PF12-S4 (sedang) Tren skill tidak kronologis
Skor assessment ditempel sesudah skor activity tanpa peduli
tanggal, dan rata-rata progress hanya memakai activity jendela
grafik. Perbaikan: gabung activity (semua) + assessment urut
waktu di progress dan skill detail.

### PF12-R1..R4 (rendah)
- R1 "Based on 1 scored activities" dan "Up 0 points". Kini
  plural benar dan "Steady across your last N scored activities".
- R2 Radar hanya 5 dari 7 skill (Reading/Writing hilang). Kini
  7 sumbu + badge lengkap.
- R3 Bucket bulanan "Week 4" melipat hari 29–31 diam-diam. Kini
  label rentang hari 1–7/8–14/15–21/22–end + caption jujur.
- R4 Hero milestone terduplikasi sebagai kartu pertama Coming
  up; durasi history floor vs progress round. Kini hero tidak
  diulang dan pembulatan menit sama (terdekat).

## Design (screenshot dilihat sendiri)

390 light: kartu Speaking Time + badge growth, radar 7 sumbu
violet-pink dengan badge skor, Achievements, kartu statistik
soft, kartu gradien motivasi, stat streak/lessons/milestones,
grafik batang mingguan/bulanan, daftar skill. Milestones hero
gradien sunset + Leri 3D trofi, badge earned, progress bar
coming up. 1440 dark terbaca, overflow 0. Playful premium,
tidak flat/sempit; keadaan fresh jujur tanpa angka karangan.

## Bukti

- Screenshot (untracked): `12-progress-390-light`,
  `12-progress-bottom-390-light`, `12-milestones-390-light`,
  `12-history-390-light`, `12-progress-fresh-390-light`,
  `12-progress-1440-dark`, `12-milestones-1440-dark`,
  `12fix-progress-390-light`, `12fix-history-writing-390-light`,
  `12fix-milestones-390-light`,
  `12fix-progress-offline2-390-light`, `12fix-progress-1440-dark`.
- Verifikasi ulang: server 150 XP/38 menit = Home = Progress;
  bar hari ini (Thu) 38; achievements earned tampil pertama;
  filter Writing berisi; milestone hero tidak duplikat (500 XP
  muncul sekali); skill writing bukti praktik jujur; offline
  reload snapshot + banner, online pulih; nol pageerror.
- Tes regresi: Go `pf12_test.go` (activity writing, bukti,
  label bulan, XP/menit) — `go test ./...` hijau. Mobile
  `tests/pf12Progress.test.ts` 4 tes; `tsc` hijau; `npm test`
  penuh hijau 23 suite.

## Sisa jujur

- Skor skill adalah rata-rata aktivitas ter-skor (estimasi,
  dilabeli bukan sertifikasi); writing belum punya skor karena
  feedback AI tidak memberi nilai — bukti praktik saja.
- Streak mulai 1 pada hari onboarding selesai (activity day
  pertama), sebelum lesson pertama.
- Speaking growth membandingkan detik voice+conversation minggu
  ini vs minggu lalu; tanpa data minggu lalu growth 0 dan
  dilabeli belum terukur.
