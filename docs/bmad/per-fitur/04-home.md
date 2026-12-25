# Per-fitur 04 — Home (24 Des 2026, malam WIB)

Stack VM sama (API 18190, web API-mode 18191 re-export setelah
perbaikan, PostgreSQL 55450). Chromium headless 390×844 + 1440×900,
light default + dark (via preferences API). User uji baru via API
register; sesi browser dari refresh token asli. Tidak deploy, tidak
push.

## Yang ditelusuri
Semua kontrol diklik: notifikasi (+badge 1 dari server), Start
Mission, See all, AI Chat, Word of Day (→ VocabularyDetail kata
server), Shadowing, tombol daily goal, Learning path, kartu
Recommended, Your progress, View all achievements — semua mendarat
di layar benar. Data Home cocok server: XP 0/500, streak 0, minggu
0/7, skills 0/100, misi = lesson pertama belum selesai, next
milestone 0/5. Refresh signed-in tetap Home. Back dari overview
kembali Home; klik ganda Start Mission = satu navigasi, satu back
kembali. Offline (API di-abort) → banner "Connection problem" +
kartu offline jujur; reconnect. Deep-link sampah signed-in dan
signed-out. Nama sangat panjang + emoji. 1440 tanpa overflow
(1440/1440), rail desktop rapi. Dark terbaca baik.

Catatan harness: menyuntik ulang refresh token lama tiap reload
memicu reuse-detection server (sesi dicabut) — artefak tes, bukan
bug produk; harness diperbaiki (inject hanya bila kosong).

## Temuan & perbaikan (0 kritis, 0 tinggi, 1 sedang, 4 rendah)

### PF04-S1 (sedang) Banner Retry tidak memulihkan Home
Offline lalu reconnect: menekan Retry di banner "Connection
problem" membersihkan banner tetapi misi tetap hilang dan kartu
"You are offline" tetap tampil; hanya Retry di kartu yang
memuat ulang lessons. Perbaikan: Home refetch lessons/vocab/
milestones saat `state.offline` berubah true→false. Terbukti:
setelah banner Retry misi kembali, kartu offline hilang.

### PF04-R1 (rendah, bersama) Hash sampah signed-in → Welcome
`#/ngawur` saat signed-in melempar ke Welcome (terlihat seperti
signed out, sesi sebenarnya utuh). `normalizeHash(hash, signedIn)`
kini mengarah ke `#/main/home/Home` bila signed-in; App popstate
memakainya. Signed-out tetap Welcome.

### PF04-R2 (rendah) Label level terpotong tengah kata
"LEVEL Not placed yet (provisional) · XP" membungkus jadi
"place d" di kartu setengah lebar 390 (light+dark). Eyebrow kini
"LEVEL · XP" (atau "LEVEL B1 · XP" bila sudah placed), label
provisional pindah jadi caption di bawah ring.

### PF04-R3 (rendah) Centang hijau saat 0/7 hari
Kartu THIS WEEK menampilkan badge centang mint walau belum ada
hari mencapai goal. Centang kini hanya bila goal hari ini
tercapai; selain itu ikon jam netral violet.

### PF04-R4 (rendah) "Continue lesson" untuk user baru
Tombol daily goal berkata Continue padahal belum pernah mulai.
Kini "Start lesson" sampai lesson benar-benar in-progress,
"Browse lessons" bila tidak ada lesson berikutnya.

### PF04-R5 (rendah) Nama panjang membungkus 3 baris
Nama depan sangat panjang+emoji membungkus tengah kata dan
mendorong layout. Sapaan kini 1 baris ellipsis.

## Design (screenshot dilihat sendiri)
Playful premium violet-coral konsisten: hero misi gradien + Leri
3D, kartu XP/minggu, Quick Practice 3 kartu pastel, daily goal,
recommended, skills, achievements. Tidak flat, tidak sempit,
tidak ada kartu kosong/kontrol palsu; angka semua dari server.
Dark navy-violet-coral terbaca. 1440: rail kiri + kolom konten
lebar, tidak overflow.

## Bukti
- Screenshot (untracked) `apps/mobile/docs/screenshots/per-fitur/`:
  `04-home-390-light`, `-light-bottom`, `-light-fix`, `-offline`,
  `-recovered`, `-longname`, `-longname-fix`, `-390-dark`,
  `-1440-light`.
- API: progress user baru xp 0, xpGoal 500, streak 0, weekly 7×0,
  skills 7×0; notifikasi welcome 1 unread cocok badge.
- Tes regresi: mobile `tests/pf04Home.test.ts` 5 tes.
  `tsc --noEmit` hijau, `npm test` penuh hijau (termasuk pf04).
  Backend tidak disentuh.

## Sisa jujur
- Konsistensi XP/streak/minutes setelah lesson selesai diverifikasi
  di fitur 06 (lesson), bukan di sini.
- Perangkat fisik/iOS tidak diuji; greeting mengikuti jam lokal.
