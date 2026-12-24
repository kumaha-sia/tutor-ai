# 35 — Perbaikan QA putaran 3 LERIVO (24 Des 2026, malam WIB)

Peran: Dev BMad. Acuan doc 34 (1 sedang + 3 rendah). **Tidak deploy
InstaBox, tidak push** — commit lokal saja. Bukti stack VM segar
doc 29 §Stack dari `~/workspace/tools/qa29-run` (DB segar, pgdata
lama diarsipkan): PostgreSQL 55450, API 18190, web API-mode 18191,
demo 18192. Screenshot `apps/mobile/docs/screenshots/qa34-fix/`
(13 capture, biner lokal untracked seperti qa29/qa32/qa34), skrip
`~/workspace/tools/qa29-run/qa34fix/verify.mjs` + `verify2.mjs`.

## Hasil per temuan

### Q34-S1 SEDANG — jawaban assessment/lesson pulih lintas konteks — SELESAI

Akar: server sudah menyimpan jawaban assessment dan
`POST /assessments/attempts` sudah mengembalikan `answers`, tetapi
klien mengabaikannya dan hanya memulihkan draft lokal; center tidak
tahu ada attempt berjalan. Jawaban lesson bahkan hanya ada di draft
lokal (server hanya menyimpan step).

Perbaikan:

- **Server assessment**: `GET /assessments/types` kini membawa
  `activeAttempt {attemptId, answeredCount, questionCount,
  deadlineAt}` per tipe untuk attempt aktif milik user. Attempt yang
  lewat deadline+grace tidak diiklankan sebagai resumable (start
  menutupnya jujur seperti sebelumnya).
- **Klien assessment**: center menampilkan banner "Assessment in
  progress — X of Y answered on the server. Tap to resume" + badge
  `Resume · X/Y answered`, dan untuk placement deadline aslinya
  ("Deadline 24 Dec 2026, 20:06; pausing does not stop it").
  Instruksi menghitung resumable dari server (bukan hanya draft
  lokal), tombolnya "Resume assessment (N answered)" termasuk
  attempt berjalan 0 terjawab. Start/Resume menggabungkan jawaban
  server di bawah draft lokal attempt yang sama (jawaban lokal yang
  autosave-nya gagal lebih baru), jawaban attempt lain tidak pernah
  bocor, dan membuka soal incomplete pertama (matching parsial
  belum lengkap) atau soal terakhir bila semua terjawab. Deep-link
  langsung ke layar soal dari konteks baru juga memulihkan attempt
  aktif dari server — tetapi hanya bila types menyatakan ada attempt
  aktif, jadi deep-link tidak pernah menciptakan attempt/deadline
  baru tanpa instruksi.
- **Server lesson** (migrasi `0014_qa34_lesson_draft_answers`):
  `lesson_progress.draft_answers` jsonb. Endpoint baru
  `PUT /v1/me/lessons/{id}/answers/{qid}` (autosave, validasi soal
  milik lesson + indeks opsi, lesson terkunci/Pro 403) dan
  `DELETE /v1/me/lessons/{id}/answers` (buang draft untuk retry
  segar). `GET /lessons/{slug}` membawa `draftAnswers` milik user
  (tanpa kunci jawaban; lesson terkunci kosong), start lesson juga
  mengembalikan `answers`. Complete (lulus/gagal, MCQ/non-MCQ)
  membersihkan draft+step karena jawaban sudah terungkap di hasil.
  Ekspor privasi ikut memuat `draft_answers`. OpenAPI diperbarui.
- **Klien lesson**: menjawab meng-autosave ke server (gagal =
  banner "Answer not saved to the server yet… kept on this device"),
  overview menampilkan Resume + "In progress · step N · X answered"
  + centang soal terjawab dari server, player menggabungkan jawaban
  server saat lesson termuat sehingga pilihan terpilih kembali di
  konteks baru, dan "Try the lesson again" membuang draft server.

Bukti (konteks browser benar-benar baru, tanpa draft lokal, login
ulang): center Resume 1/10 placement + deadline; instruksi
skill-check "Resume assessment (6 answered)"; resume membuka
Question 6 of 6 "6 of 6 answered"; deep-link soal langsung pulih
6/6; overview lesson "Resume lesson · step 3 · 2 answered"; player
step 3, Previous×2 jawaban "Good morning!" terpilih. Screenshot
02–07, 12, 13.

### Q34-R1 RENDAH — copy demo pause menyesatkan — SELESAI

Demo sekarang berperilaku seperti aslinya, bukan hanya copy-nya:
attempt demo timed berjalan dengan deadline nyata
(`deadlineAtMs`), pause tidak menghentikannya, attempt demo
kedaluwarsa di layar pause dinyatakan expired, dan resume draft
demo mempertahankan jawaban/posisi/deadline asal (sebelumnya start
demo mengosongkan jawaban walau banner resumable tampil). Copy satu
sumber di `format.ts`: `ASSESSMENT_TIMED_RULE` ("…deadline keeps
running while paused. Pausing does not stop the timer.") untuk demo
dan API; pause demo jujur "answers are kept on this device… in the
real app they autosave to the server. Pausing does not stop the
deadline."; pause tanpa sesi tidak lagi mengklaim "This assessment
is untimed" melainkan "No assessment in progress." Bukti demo:
instruksi placement + pause "11:57 left — pausing does not stop the
deadline" (screenshot 10, 11).

### Q34-R2 RENDAH — pill "Scroll for more" menutupi CTA — SELESAI

Pill tengah diganti cakram chevron 38px di tepi kanan
(`scrollHintPlacement`: right 14, di atas footer/nav, opacity
0,92), tetap `pointerEvents none` + label aksesibilitas "Scroll for
more content", tetap hilang di dasar scroll. Label CTA di tengah
fold tidak pernah tertutup lagi. Bukti Home: hint di x=338/390,
"Start Mission"/"Shadowing" terbaca penuh (screenshot 01, juga
terlihat di 02/07/09 tanpa menimpa label).

### Q34-R3 RENDAH — error hapus akun + janji email support — SELESAI

- `deleteAccountData` mengembalikan `{ok, error}`; kedua pintu
  hapus (dialog Privacy, form Sign out/delete) menampilkan error
  menempel di field password: "Account not deleted: Email or
  password is incorrect… Check your password and try again." —
  terlihat di viewport (y=476/844), tanpa duplikasi toast. Tombol
  menunjukkan loading selama proses.
- Copy support tidak lagi menjanjikan balasan email: API "Your
  message is stored for the support team to review. Email replies
  are not available yet, so we cannot promise a reply by email.";
  demo "noted in this preview only — nothing is sent and no email
  reply will follow." Screenshot 08, 09.

## Tes regresi

- Go `qa34_test.go` (2 tes): types `activeAttempt` skill-check
  2 terjawab + placement ber-deadline, resume start mengembalikan
  attempt sama + answers; draft lesson autosave→GET/start pulih,
  soal asing/indeks rusak 422, lesson terkunci 403, clear dan
  complete membersihkan draft.
- TS `tests/qa34Fix.test.ts` (8 tes, `npm run test:qa34` ikut
  `npm test`): merge jawaban server/lokal, indeks resume
  (matching parsial, semua terjawab, clamp), pemetaan draft lesson,
  copy R1/R3, penempatan hint R2, error hapus inline, dan cek
  sumber center/Resume.
- Suite: `go test ./...` (TEST_DATABASE_URL stack VM) hijau
  (httpapi 20,1 dtk, platform, voiceprovider);
  `npx tsc --noEmit` hijau; `npm test` hijau 79 tes (71 lama + 8
  qa34). Verifikasi browser 21/21 + 2/2 deep-link/placement, nol
  pageerror.

## Batas jujur

Belum terbukti: perangkat fisik/iOS, deadline placement kedaluwarsa
nyata 12 menit di UI (jalur expired server + pause terbukti dari
putaran sebelumnya; activeAttempt kedaluwarsa disaring server),
email/pembayaran/Azure/push/social tetap belum terhubung (copy di
sekitarnya kini jujur). Stack VM dibersihkan sesudah verifikasi:
API 18190, web 18191, demo 18192, PostgreSQL 55450 berhenti, port
bersih terverifikasi. Commit lokal, tidak push, tidak deploy.
