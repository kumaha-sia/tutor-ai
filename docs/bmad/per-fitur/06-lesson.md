# Per-fitur 06 — Lesson (24 Des 2026, malam WIB)

Stack VM sama (API 18190 di-rebuild setelah perbaikan server, web
18191 re-export). Chromium 390×844 + 1440×900, light + dark.
Tidak deploy, tidak push.

## Yang ditelusuri
Overview: bookmark on/off + toast, vocab preview → detail, Start.
Player grammar (Saying hello, 5 soal): Next terblokir saat belum
jawab + hint, Previous, jawab → "Answer recorded" (kunci di
server), ganti jawaban, refresh tengah lesson (step + jawaban
pulih, banner restored), back → overview "Resume · step 2 · 1
answered", resume di step sama. Semua salah → Finish → "Not
passed yet — 0%", penjelasan + jawaban benar, XP 0, tidak
completed; Try again membersihkan jawaban lokal+server (refresh
tidak memulihkan). Semua benar, klik ganda Finish → layar selesai
sekali, Next lesson membuka lesson berikut, Home konsisten
(XP 20, misi Introducing yourself, streak 1, 4%). Review ulang
lulus → +5 XP sekali/hari (total 25), menit tetap cap 5.
Deep-link: overview/player terkunci jujur tanpa isi, salah-mode
(listening/writing untuk lesson grammar) → penjelasan + jalan
keluar, lessonId sampah → error jujur, klaim LessonComplete
999 XP untuk lesson belum selesai → ditolak; untuk yang selesai
→ di-clamp. Report content, bookmark di player, jawab saat
offline → banner saving problem + jawaban tersimpan lokal, online
lagi lanjut. Lesson speaking berikutnya terbuka sesudah prasyarat.
1440 tanpa overflow, dark player/complete terbaca.

## Temuan & perbaikan (0 kritis, 1 tinggi, 1 sedang, 3 rendah)

### PF06-T1 (tinggi) Lulus sesudah gagal di hari sama: "+0 XP", history/skill basi
Attempt gagal menghabiskan cap menit harian lesson (5 menit);
attempt lulus berikutnya credited=0 dan server melewatkan event
aktivitas (`record=false`), sehingga history hanya berisi
kegagalan (score 0, XP 0), skill grammar tetap 0/trend [0], dan
layar selesai menampilkan "+0 XP EARNED" padahal total XP 20.
Perbaikan server: first completion selalu mencatat event aktivitas
di completeLesson (MCQ + non-MCQ) dan submitAttempt, menit tetap
ter-cap (anti-farming utuh: tes lama 1 baris untuk 21 submit
lulus tetap hijau). Perbaikan klien: XP layar selesai dari attempt
terbaik di history sebagai cap, klaim server ditampilkan apa
adanya ter-clamp — lulus pertama +20, review +5, klaim 999
ter-clamp 20, klaim 0 tetap 0. Terbukti UI+API: history
[[100,20,0],[0,0,5]], skill grammar score 50 trend [0,100]
evidence 2, menit 5, streak 1.

### PF06-S1 (sedang) Player terkunci/salah-mode memicu error toast
Player memanggil startLesson saat mount sebelum guard, server
menolak lesson terkunci → toast "Lesson progress could not be
saved". Kini start hanya bila lesson termuat, mode cocok, tidak
terkunci, dan punya blocks.

### PF06-R1 (rendah) Banner grammar menjanjikan konten yang tidak ada
"Pattern first, then examples, the common mistake…" padahal
lesson seed hanya 5 soal. Copy kini jujur: penjelasan tiba saat
selesai. Hero player diringkas (112→92) dan judul hero soal =
objective lesson, tidak lagi duplikat "Question 1" hero+kartu.

### PF06-R2 (rendah) Layar selesai kosong di tengah
Ditambah kartu UP NEXT (lesson berikut asli, bisa diketuk).

### PF06-R3 (rendah, catatan perilaku) Menit/streak dari attempt gagal
Attempt gagal mengkredit 5 menit + streak hari itu (waktu belajar
nyata, cap harian). Dipertahankan sebagai perilaku jujur, dicatat
di sini agar tidak dikira XP/completion ikut terbawa — XP 0 dan
tidak completed terbukti.

## Design (screenshot dilihat sendiri)
Overview hero sunset + Leri 3D + badge XP/status, daftar isi,
vocab preview. Player: progress bar gradien, hero pastel Leri,
kartu soal opsi besar radius penuh, footer Previous/Next,
banner jawaban. Gagal: kartu penjelasan per soal, tanpa perayaan
palsu. Selesai: confetti hero, kartu deep XP/total/streak, insight,
Up Next. Konsisten violet-coral light/dark, tidak flat/sempit.

## Bukti
- Screenshot (untracked): `06-overview-390-light`, `-1440-light`,
  `06-player-q1-390-light`, `-q1-fix`, `-after-refresh`,
  `-last-wrong`, `-failed`, `-offline-answer`, `-390-dark`,
  `06-locked-overview`, `06-locked-player`, `06-speaking-player`,
  `06-complete-390-light`, `-light-fix`, `-repeat-fix`, `-390-dark`,
  `06-complete-bogus-claim`, `06-next-overview`, `06-home-after-lesson`.
- Tes regresi: Go `pf06_test.go` (gagal→lulus: history pass,
  menit cap, evidence ≥2) — `go test ./...` hijau dengan
  TEST_DATABASE_URL ke DB tes terpisah `lerivo_test` di PG VM;
  mobile `tests/pf06Lesson.test.ts` 3 tes + ekspektasi lama
  clientFixes diperbarui (klaim 0 tetap 0). `tsc` hijau,
  `npm test` penuh hijau 17 suite.

## Sisa jujur
- Konten seed: semua lesson = 5 soal MCQ; lesson "speaking" pun
  soal pilihan, belum ada blok explanation/dialogue/speaking/
  writing/listening/reading asli di katalog server, jadi player
  writing/listening/reading + SpeakingBlock belum terbukti dengan
  konten nyata (guard salah-mode terbukti). Ini pekerjaan
  kurikulum A1–B1, bukan stub UI.
- Durasi lesson dikreditkan dari durasi nominal (cap), bukan
  stopwatch nyata.
- Perangkat fisik/iOS tidak diuji.
