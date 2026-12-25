# Per-fitur 07 — Assessment/placement (24 Des 2026, malam WIB)

Stack VM (API 18190, web 18191, PG 55450; sempat mati karena restart
service, dihidupkan lagi). Chromium 390×844 + 1440×900, light + dark.
Tidak deploy, tidak push.

## Yang ditelusuri

Center (4 tipe, badge timed/cooldown/resume, past results),
instructions, placement 10 soal semua jenis (MCQ, fill-in, matching,
listening, reading, spoken/writing typed) dijawab benar semua,
Next terblokir saat belum jawab, Previous, refresh tengah (jawaban +
index + deadline pulih), pause/resume, abandon + dialog, submit
confirm + klik ganda, result, review all/mistakes, cooldown 14 hari
(center + instructions), skill-check penuh, lesson-quiz abandon lalu
start lagi, deep-link question tanpa attempt, typeId sampah,
resultId sampah, jawab saat offline (banner saving problem, jawaban
lokal utuh), browser back ke center dengan banner resume, 1440 tanpa
overflow, dark center/cooldown. API: start/resume attempt sama,
typeId sampah 400, qid sampah 404, nilai 10k 400, submit parsial,
submit ganda 409, start sesudah submit 409 cooldown, abandon ganda
404, akses user lain 404, deadline lewat (DB digeser): save/submit
410, attempt abandoned tanpa skor/cooldown, start baru langsung bisa;
submit dalam grace 30 dtk: scored + submittedLate.

## Temuan & perbaikan (0 kritis, 3 tinggi, 2 sedang, 5 rendah)

### PF07-T1 (tinggi) Matching benar selalu dinilai 0
Klien mengirim jawaban matching pipe-joined urutan kiri
(`right1|right2|right3`); server hanya mem-parse JSON /
`left=right;…`, jadi matching sempurna = 0/15. Placement semua benar
= 86/100, skill-check semua benar = 61/100, vocabulary ikut jatuh.
Perbaikan: `scoreAssessmentAnswer` mem-parse format pipe (format lama
tetap diterima). Sesudah: matching 15/15, placement 100/100.

### PF07-T2 (tinggi) Review menampilkan opsi yang salah
Opsi dikirim teracak (displayed), jawaban tersimpan + correctIndex
kanonis; review mengirim indeks kanonis melawan opsi displayed,
sehingga "Your answer: going / Expected: going" padahal yang dipilih
dan benar adalah "goes" (semua MCQ begitu). Perbaikan server: review
memetakan yourAnswer + correctIndex ke indeks displayed. Sesudah:
Your/Expected = teks yang benar-benar dipilih/diharapkan.

### PF07-T3 (tinggi) Listening mustahil dijawab, copy berbohong
Soal listening API tidak punya audio (`audioAvailable:false`) dan
transkrip ditahan server (audit H-5), padahal instruksi menjanjikan
"Listening questions show a transcript" dan demo menampilkannya.
Hasilnya tebakan murni yang tetap menggerakkan level placement.
Perbaikan: transkrip ikut payload attempt, UI SamplePlayer
menampilkannya jujur ("Read along — lesson audio is not available
yet, so nothing plays here", bisa hide/show). Tes lama H-5 diperbarui
ke kontrak baru ini dengan alasan tertulis. Skor listening kini
mengukur membaca transkrip — dinyatakan apa adanya, bukan audio.

### PF07-S1 (sedang) Farming XP assessment tanpa batas
Tipe retake-anytime membayar 30 XP per submit, termasuk submit
kosong (3× skill-check kosong = 90 XP). Perbaikan: XP sekali per
tipe per hari (ref ledger `type:tanggal`), attempt tanpa jawaban
0 XP; layar hasil menjelaskan XP 0 dengan jujur.

### PF07-S2 (sedang) ID sampah → 500 di semua endpoint assessment
`resultId=bogus-id` (dan save/submit/abandon/review) meledak jadi
500 INTERNAL (Postgres 22P02), UI menampilkan "Something went wrong
on our side. Try again" tanpa jalan keluar. Perbaikan global di
`fail()`: 22P02 → 404 Not found (kelas yang sama untuk fitur lain).

### PF07-R1..R5 (rendah)
- R1 Metadata skills tidak cocok soal: placement menyembunyikan
  speaking/writing, periodic-review menyembunyikan vocabulary.
  Migrasi 0015 + seed demo diselaraskan.
- R2 Prioritas hasil = semua skill <55 urutan terbaik-dulu (6 item).
  Kini terburuk-dulu, maks 3; strengths maks 3.
- R3 Save MCQ nilai kosong → 400 "Invalid option index" (klien
  mengirim ulang semua jawaban saat submit). Kini kosong = hapus
  jawaban; fill-in di-trim saat simpan (" Schedule " tidak lagi
  tampil berantakan di review).
- R4 Matching: satu arti bisa dipilih di semua baris. Kini memilih
  arti yang sudah dipakai baris lain memindahkannya.
- R5 Ikon center semua clipboard sama. Kini per tipe
  (compass/checkmark/book/refresh).

## Design (screenshot dilihat sendiri)

Center hero pastel + Leri 3D membaca, kartu tipe bergantian
surface/peach, badge jelas; dark terbaca penuh. Instructions hero +
Format/Rules rapi. Soal: progress gradien, Leri kecil, kartu opsi
besar; matching chip terpilih gradien violet-coral (teks chip panjang
agak mepet tepi, masih terbaca). Pause kartu Leri + circular
progress. Result hero sunset confetti + skill bar; review kartu
per soal dengan badge Correct/Rubric/Review + banner Why. Konsisten
playful premium, tidak flat/sempit; layar soal 3 opsi menyisakan
ruang bawah wajar (footer tetap), listening kini terisi kartu
transkrip.

## Bukti

- Screenshot (untracked): `07-center-390-light`, `-1440-light`,
  `07-instructions-390-light`, `07-question1-390-light`,
  `07-matching-390-light`, `-answered`, `07-listening-390-light`,
  `07-spoken-390-light`, `07-after-refresh-390-light`,
  `07-pause-390-light`, `07-abandon-dialog-390-light`,
  `07-offline-answer-390-light`, `07-deeplink-empty-390-light`,
  `07-bogus-type-390-light`, `07-bogus-result-390-light`,
  `07-submit-confirm-390-light`, `07-result-390-light`,
  `07-review-390-light`, `-mistakes`, `07-skill-result-390-light`,
  dan sesudah perbaikan `07fix-center-390-light/-dark`,
  `07fix-instructions`, `07fix-listening`, `07fix-matching`,
  `07fix-result`, `07fix-review`, `07fix-cooldown-390-dark`.
- Verifikasi ulang UI: placement semua benar 100/100 Level B2,
  semua skill 100/100, review Your/Expected tepat, mistakes-only
  "No mistakes", cooldown "Retake from 7 Jan 2027", nol pageerror.
- Tes regresi: Go `pf07_test.go` 2 tes (matching pipe 15/15, review
  displayed, XP cap + kosong 0, transkrip listening, UUID sampah
  404) + ekspektasi H-5 lama diperbarui; `go test ./...` hijau
  (TEST_DATABASE_URL DB `lerivo_test`). Mobile
  `tests/pf07Assessment.test.ts` 4 tes; `tsc` hijau; `npm test`
  penuh hijau 18 suite.

## Sisa jujur

- Konten starter: 10 soal yang sama dipakai 4 tipe (placement =
  periodic-review persis), belum kurikulum A1–B1; level maksimum
  yang bisa dicapai B2 (≥90) karena soal memang segitu.
- Listening = membaca transkrip sampai audio asli ada; spoken =
  diketik + rubrik panjang/linking-words, berlabel jujur, bukan
  penilaian AI/pengucapan.
- XP harian memakai tanggal UTC, bukan timezone learner.
- Perangkat fisik/iOS tidak diuji.
