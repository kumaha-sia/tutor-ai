# Per-fitur 10 — Writing (24 Des 2026, malam WIB)

Stack VM (API 18190, web 18191, PG 55450). Dua kondisi provider:
(1) belum terkonfigurasi — kondisi nyata produksi, key Gemini belum
masuk admin (feedback 503 jujur, quota tidak berkurang); (2) fake
Gemini lokal VM (127.0.0.1:18098, diperluas mengenali system prompt
writing → summary/strengths/suggestions) + key palsu dev saja.
Chromium 390×844 + 1440×900, light + dark. Tidak deploy, tidak push,
screenshot untracked.

## Yang ditelusuri

Katalog/path (mencari lesson writing), overview, editor kosong,
tulis <10 kata (submit nonaktif + gate feedback), autosave
(saving→saved, draft server sama persis), refresh (draft pulih),
feedback tanpa consent (banner + tombol agree inline → retry
otomatis sukses), feedback tampil (summary/strengths/suggestions,
toast penunjuk scroll), edit sesudah feedback (original utuh
ditampilkan), >500 kata (gate klien, quota tidak terbakar),
quota habis 10/10 (API 403 QUOTA_EXHAUSTED + banner UI jujur),
offline saat mengetik (hint "not saved" + Retry save → online
sukses, kalimat offline sampai server), submit di dalam jendela
debounce (flush dulu, draft final server benar), klik ganda
submit (satu completion, +20 XP sekali), back, deep-link lesson
sampah (error state) dan lesson non-writing (empty state jujur +
tombol ke lesson-nya), API: draft non-writing/sampah/locked,
draft >20000 char, feedback 9/501 kata, prompt sampah, complete
tanpa draft / draft pendek / repeat.

## Temuan & perbaikan (1 tinggi, 4 sedang, 4 rendah)

### PF10-T1 (tinggi) Writing tidak terjangkau di katalog nyata
Tidak ada satu pun lesson `kind='writing'` di seed/katalog server
(6 lesson grammar/speaking/vocabulary); editor hanya hidup di demo
seed. Perbaikan: lesson nyata `l-a1-write-day` "Write about your
day" (A1, writing, 8 min, 20 XP, urutan 7 sesudah Food) + blok
writing berisi prompt 40–60 kata, lewat migrasi
`0016_pf10_writing_lesson.sql` (DB lama) dan seed (instalasi
baru), keduanya idempoten; skill/deskripsi course diperbarui
hanya dari nilai seed yang dikenal. Terbukti: path menampilkan
lesson, overview → Start → editor, prompt dari server.

### PF10-S1 (sedang) Complete writing tanpa tulisan apa pun
Server menerima complete lesson non-MCQ tanpa memeriksa draft —
XP bisa diambil tanpa menulis (UI memang menggerbang 10 kata,
API tidak). Perbaikan: complete lesson `kind='writing'` yang
belum selesai wajib draft tersimpan ≥10 kata (422 bila tidak);
repeat completion tetap idempoten. Klien flush autosave sebelum
submit supaya submit di jendela debounce tidak dinilai dari draft
basi. Terbukti API 422/422/200 dan UI submit-cepat draft final
benar di server.

### PF10-S2 (sedang) Autosave berbohong dan bisa menimpa
Hint langsung "Draft autosaved" begitu mengetik, kegagalan simpan
diam (selain flag offline), mengetik sebelum draft selesai dimuat
ditimpa hasil load, draft kosong dari server tidak menghapus
draft lokal basi (bangkit lagi), dan simpan lambat bisa mendarat
sesudah simpan baru. Perbaikan: status per lesson
saving/saved/error yang jujur di hint + tombol Retry save, editor
terkunci sampai draft termuat, load selalu menerapkan kebenaran
server (termasuk kosong), simpan dirantai per lesson (urutan
terjaga), status hanya dari simpan terakhir.

### PF10-S3 (sedang) Feedback menerima prompt klien untuk lesson apa pun
`lessonId` hanya dicek ada; prompt sepenuhnya dari klien dan
lesson grammar pun bisa minta feedback writing. Perbaikan:
feedback ber-lesson hanya untuk lesson writing (422 selain itu)
dan prompt diambil dari blok writing server, prompt klien
diabaikan. Gate klien 10–500 kata sebelum request (sebelumnya
>500 baru ditolak server), consent inline di editor (agree →
retry otomatis, pola tutor teks), tombol feedback/submit saling
mengunci, state feedback/error direset saat ganti lesson.

### PF10-S4 (sedang) Submit sukses dilaporkan gagal
Complete non-MCQ tidak mengirim `passed` (skor nil) sehingga
klien membaca gagal: banner "server did not mark this lesson
complete" padahal lesson selesai dan +20 XP masuk. Perbaikan:
`passed = score==nil || score>=70` selalu dikirim. Terbukti UI
mendarat di LessonComplete +20, total 150 konsisten server.

### PF10-R1..R4 (rendah)
- R1 Overview lesson tanpa vocabulary tetap menampilkan header
  "Vocabulary preview" kosong. Kini section hanya tampil bila ada
  vocabulary.
- R2 Baris blok overview menampilkan kind mentah "writing". Kini
  "Draft, feedback, revise in the editor" (speaking sejenis).
- R3 Label prompt hardcode "70–100 words" bertentangan prompt
  lesson. Kini "Your prompt", rentang kata dari prompt server.
- R4 Copy provider salah konteks untuk writing ("Invalid tutor
  response; please send again", "text tutor is not available").
  Kini netral AI text; key duplikat daftar feedback diperbaiki;
  toast "Feedback ready — scroll down" karena kartu di bawah fold.

## Design (screenshot dilihat sendiri)

390 light: prompt kartu soft violet-peach, editor putih besar
(min-height 260) dengan hint status jujur, CTA gradien
violet-coral + feedback sekunder, bottom nav pill orb Speak.
Overview hero gradien sunset + Leri 3D membaca, badge XP.
1440 dark: sidebar, panel tengah, kartu/editor gelap terbaca,
overflow 0. Playful premium, tidak flat/sempit; sesudah R1 tidak
ada section kosong.

## Bukti

- Screenshot (untracked): `10-learn-no-writing-390-light`,
  `10fix-writing-overview-390-light`, `10fix-editor-empty-390-light`,
  `10fix-editor-draft-390-light`, `10fix-consent-390-light`,
  `10fix-feedback-390-light`, `10fix-offline-save-390-light`,
  `10fix-quota-390-light`, `10fix-overview-390-light`,
  `10fix-complete2-390-light`, `10fix-editor-1440-dark`,
  `10fix-bogus-1440-dark`.
- Verifikasi ulang: katalog 7 lesson incl. writing terkunci →
  terbuka sesudah Food; complete tanpa draft 422, draft 5 kata
  422, draft nyata 200 passed +20, repeat +0; feedback
  non-writing 422, tanpa consent 403 → agree inline → feedback
  tampil, quota 1/10 lalu habis 403 + banner; provider mati 503
  quota 0; offline hint error + retry sukses; refresh draft
  pulih; nol pageerror.
- Tes regresi: Go `pf10_test.go` (katalog writing, gate draft,
  feedback non-writing, passed/XP sekali) — `go test ./...`
  hijau; hitungan seed lama 6→7 lesson diperbarui. Mobile
  `tests/pf10Writing.test.ts` 4 tes; `tsc` hijau; `npm test`
  penuh hijau termasuk pf10.

## Sisa jujur

- Provider produksi belum terkonfigurasi (key Gemini belum masuk
  admin): feedback nyata belum bisa jalan di produksi; yang
  terbukti penolakan jujur + jalur penuh melawan fake lokal.
- Konten masih starter A1: satu lesson writing; kurikulum final
  A1–B1 tetap pekerjaan konten tersendiri.
- `usage.resetDate` subscription menunjukkan 2027-01-01 padahal
  error quota menyebut reset 2026-12-25 — dicatat untuk fitur 12
  (progress/quota), belum diperbaiki di sini.
