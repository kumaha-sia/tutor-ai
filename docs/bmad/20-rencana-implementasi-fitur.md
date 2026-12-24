# 20 — Rencana Implementasi Fitur LERIVO (BMad PM/Architect)

Tanggal: 24 Desember 2026. Pasangan audit
`19-audit-fitur-penuh.md`. Dokumen ini adalah rencana, bukan
implementasi: tidak ada kode aplikasi yang diubah. Setiap story
dikerjakan **backend dulu, lalu frontend**, dan selesai hanya bila
acceptance criteria (AC) terbukti dengan tes + layar nyata, bukan
klaim. Standar Juragan berlaku: tidak ada placeholder/stub/mock
disajikan sebagai fitur; yang belum bisa dibangun dinyatakan jujur
di UI dan dicatat sebagai gerbang pihak ketiga (§10).

## 1. Prinsip & keputusan arsitektur (ADR ringkas)

| # | Keputusan | Alasan |
|---|---|---|
| ADR-1 | Kontrak 04 tetap kanonis; bentuk subset backend dinaikkan ke kontrak, bukan klien ditambal terus. Normalisasi subset di klien dihapus bertahap per area sesudah backend selaras | Utang bentuk adalah sumber status Parsial terbanyak (audit 19 §5) |
| ADR-2 | Email lewat **outbox + sender interface**; sender pertama SMTP stdlib Go (`net/smtp`, tanpa dependensi baru), aktif hanya bila env SMTP lengkap. Tanpa SMTP: verifikasi tidak menggerbangi aplikasi dan reset berjalan lewat kode manual operator (`adminctl`), UI menyatakan jujur | Lingkungan hari ini: InstaBox tanpa domain/SMTP/SPF/DKIM; tidak boleh pura-pura email terkirim |
| ADR-3 | Kode verifikasi/reset 6 digit, di-hash di DB, kedaluwarsa, batas percobaan, sekali pakai. Reset mewajibkan **email + kode** (klien diubah; route B5 sudah membawa email) | Kode 6 digit tanpa email tidak bisa di-lookup aman; pola yang sama dengan B3 |
| ADR-4 | Tutor teks + writing feedback memakai kemampuan provider baru **`text_generation`** (provider `gemini_text`) di `provider_configs` yang sama: key terenkripsi write-only via admin API yang sudah ada, pagar biaya harian yang sama, model dari konfigurasi. Bukan hardcode key/model di kode | Keputusan terkunci: provider per kemampuan dikonfigurasi admin; key Gemini yang sama dimasukkan sekali lagi untuk kemampuan ini lewat jalur resmi |
| ADR-5 | Biaya teks: `cost_per_minute_micro_usd` dibaca sebagai **estimasi biaya per request** untuk kemampuan teks (dinyatakan di admin JSON sebagai `costPerRequestMicroUsd` alias); token usage asli dari respons provider dicatat di `ai_usage_events` untuk rekonsiliasi | Skema pagar biaya yang ada dipakai ulang tanpa migrasi kolom biaya baru; biaya tetap estimasi berlabel sampai tarif token dikonfigurasi |
| ADR-6 | Assessment mandiri dinilai deterministik di server (MCQ/fill-in/matching); jawaban terbuka dinilai rubrik transparan (panjang + linking words, aturan yang sama dengan demo) dan **dilabeli rubrik**, bukan skor AI | Tidak ada provider penilaian teks yang terbukti; kejujuran skor |
| ADR-7 | Cancel langganan tanpa pembayaran asli: entitlement `manual_grant` ditandai `cancelled_at`, akses lanjut sampai `ends_at`, tidak ada perpanjangan. Sumber store masa depan mengembalikan `manageUrl` dan status final dari webhook | Hari ini tidak ada store/gateway; cancel harus nyata untuk grant yang ada tanpa pura-pura membatalkan di store |
| ADR-8 | Ekspor data dibangun worker in-process menjadi JSON, diunduh lewat tautan bertanda tangan sekali pakai dari aplikasi (bukan email). Hapus akun = hard delete cascade segera sesudah password + konfirmasi | Tidak ada email/storage eksternal; skala saat ini memungkinkan penghapusan segera yang terverifikasi |
| ADR-9 | Milestone/FAQ/legal/frasa pronunciation adalah **konten server berversi** (tabel + seed), bukan hardcode klien. Teks legal seed berstatus draft berversi sampai Juragan menyetujui teks produksi | Konten bisa diganti tanpa rilis aplikasi; legal tidak boleh dikarang sebagai final |
| ADR-10 | XP/history/notifikasi hanya ditulis server dari peristiwa nyata (lesson, assessment, percakapan teks selesai, voice selesai, milestone, ekspor siap). Klien tidak lagi mengklaim XP lokal | Menghapus kelas temuan menyesatkan audit 19 §6 |

## 2. Urutan gelombang

| Gelombang | Isi | Bergantung pada |
|---|---|---|
| 0 | Kejujuran cepat + perbaikan rusak (G6, merge preferences, sukses palsu, copy basi, journey demo) | — |
| 1 | Katalog statis server: milestones, FAQs, legal, pronunciation phrases | — |
| 2 | Pemulihan akun: email outbox/SMTP/adminctl, verify/forgot/reset/change-password/reauth | Keputusan Juragan soal mailbox/domain untuk pengiriman produksi (jalur manual jalan tanpa itu) |
| 3 | Tutor teks Gemini + writing feedback (`text_generation`) | Key Gemini dimasukkan admin untuk kemampuan baru |
| 4 | Assessment mandiri (types/attempts/answers/submit/results/review) | Seed soal starter; kurikulum final tetap keputusan #3 |
| 5 | Subscription: plans tahunan + bentuk penuh + cancel/uncancel | — (checkout tetap gerbang §10) |
| 6 | Ekspor data + hapus akun | Gelombang 2 untuk reauth (atau password langsung) |
| 7 | Penyelarasan kontrak penuh: profil/onboarding/progress/lesson start-step-complete/bookmarks/drafts/notifikasi produsen/support | Gelombang 3–4 untuk XP/history/skill evidence |
| 8 | Gerbang pihak ketiga: IAP, push, Azure, Cartesia, social, OpenAI fallback | Akun/kredensial Juragan (§10) |

Definisi selesai global per story: migrasi maju+mundur, tes Go
(handler + otorisasi milik pengguna lain = 404 + idempotency bila
relevan), `gofmt/vet` bersih, mobile `tsc` strict + tes unit hijau,
bukti layar mode API (screenshot) untuk layar yang berubah, OpenAPI
diperbarui, deploy InstaBox + verifikasi dari luar, APK baru bernama
versi naik bila mobile berubah (konvensi doc 18). State lokal vs
remote dinyatakan di laporan.

---

## 3. Gelombang 0 — Kejujuran cepat

### Story 0.1 Backend: perbaiki kontrak kecil yang rusak
- `PATCH /me` menerima `{name?, locale?}`, menyimpan `locale`
  (kolom baru `users.locale`, default `id-ID`), mengembalikan
  `UserProfile` penuh termasuk `emailVerified` (dari gelombang 2;
  sementara `false` + `verificationRequired:false`), `avatarInitials`,
  `estimatedLevel` (kolom baru `learner_profiles.estimated_level`,
  diisi dari `self_level` saat onboarding, default `Pre-A1`).
- `PATCH /me/preferences`: merge **deep** per bagian
  (`learning/accessibility/notifications/privacy` digabung per kunci,
  bukan diganti utuh) + validasi bentuk/enum dasar; kunci tak dikenal
  ditolak 400 `VALIDATION_ERROR` dengan `details.fields`.
- `PUT /me/saved-vocabulary/{id}` id tak dikenal → 404, bukan 200
  palsu. Bookmark/draft/report memvalidasi target lesson/konten ada.
- Validasi auth/profil mengembalikan 400 + `details.fields`;
  kebijakan password diselaraskan satu aturan: minimal 10 karakter
  (mobile diubah mengikuti, atau backend turun ke 8+huruf+angka —
  pilih satu, catat di kontrak 04). Rekomendasi: pertahankan ≥10 di
  backend, perbaiki copy + validasi mobile.

AC: G6 simpan nama+locale berhasil dan bertahan sesudah restart;
patch preferences dua kunci learning berurutan tidak saling menghapus;
saved-vocabulary id fiktif 404; tes regresi untuk ketiganya.

### Story 0.2 Frontend: hapus klaim menyesatkan
- C2: katalog kosong/gagal di mode API menampilkan empty/error state,
  bukan journey demo.
- D3 End: tanpa toast XP/saved sampai gelombang 3; C6/C11: hasil
  skor <70 atau tanpa jawaban menampilkan state "belum lulus, coba
  lagi", bukan LessonComplete.
- C7 header dari data kata (bukan "Lesson 12 · At the Café · 3/6");
  tombol listen/record dinyatakan belum ada audio sampai gelombang 8.
- Hapus badge "Coming Soon" (C1/G1) atau ganti milestone nyata
  gelombang 1; F7 assessments 0/0 tidak tampil "Used up".
- Perbarui copy basi voice (A9, D1, G11, SpeakingBlock), caption G8,
  toast D10 "Reconnected" hanya sesudah cek health nyata.
- Tema dari bootstrap diterapkan ke `ThemeProvider` saat start.

AC: tidak ada angka/label demo tersisa di mode API pada layar di
atas; screenshot mode API sebagai bukti.

## 4. Gelombang 1 — Katalog statis server

Migrasi `0005_catalog_static.sql`: `milestones(slug,title,description,
icon,target,metric,sort_order,status)`, `user_milestones(user_id,
milestone_slug,achieved_at)`, `faqs(slug,category,question,answer,
sort_order,status)`, `legal_documents(doc,version,title,body,
updated_at)`, `pronunciation_phrases(slug,phrase,focus,level,
sort_order,status)`. Seed dari seed demo mobile (7 milestone, 7 FAQ
dengan jawaban disesuaikan fakta, 4 frasa) dan legal draft
`version:"0.1-draft"` berlabel jelas belum final.

### Story 1.1 Milestones
- BE: `GET /milestones` (definisi) + `GET /me/milestones`
  (definisi + `value` dihitung server dari XP/lesson/streak/
  percakapan/kata tersimpan + `achievedAt`). Evaluasi pemberian
  milestone dijalankan saat peristiwa relevan dan saat GET;
  pemberian menulis notifikasi inbox (produsen pertama, lihat 7.4).
- FE: G4 memakai `/me/milestones`; badge C1/G1 dari milestone nyata.
- AC: pengguna baru melihat 7 milestone dengan nilai 0/jujur;
  mencapai 500 XP memberi `achievedAt` sekali + notifikasi;
  tidak ada milestone ganda.

### Story 1.2 FAQs + Legal
- BE: `GET /faqs` publik, `GET /legal/{doc}` publik
  (`terms|privacy`, selain itu 404), bentuk persis yang sudah
  diharapkan klien `{version,title,body,updatedAt}`.
- FE: G12/LegalDoc tanpa perubahan bentuk; tampilkan label draft
  bila `version` mengandung `draft`.
- AC: FAQ tampil + pencarian lokal bekerja; legal tampil dari
  server; doc tak dikenal 404 envelope.

### Story 1.3 Pronunciation phrases
- BE: `GET /pronunciation/phrases` → `{items:[{id,phrase,focus}]}`.
- FE: D9 tampil di mode API; penilaian ketikan tetap dilabeli
  word-match lokal, bukan skor pronunciation; `SamplePlayer`
  diganti pembaca transkrip berlabel sampai TTS gelombang 8.
- AC: D9 tidak lagi error; tidak ada klaim skor fonem.

## 5. Gelombang 2 — Pemulihan akun & email jujur

### 5.1 Keputusan pengiriman (inti story ini)

Lingkungan hari ini tidak punya jalur email: InstaBox tanpa domain,
tanpa SMTP, tanpa SPF/DKIM, mesin pause saat idle. Rencana jujurnya
tiga lapis, semuanya nyata:

1. **Outbox selalu ada.** Setiap email yang harus dikirim ditulis ke
   `email_outbox` (penerima, template, payload terenkripsi AES-GCM
   dengan master key yang ada, status, percobaan, jadwal retry).
   Worker in-process (pola `StartBackground` voice) mengirim dan
   menandai `sent/failed`; payload dihapus sesudah terkirim.
2. **Sender SMTP hanya bila terkonfigurasi.** Env
   `EMAIL_DELIVERY=smtp` + `SMTP_HOST/SMTP_PORT/SMTP_USERNAME/
   SMTP_PASSWORD/SMTP_FROM` (STARTTLS, stdlib). Bila tidak lengkap,
   sender adalah `none`: outbox menumpuk berstatus `queued` dan
   **tidak ada copy UI yang mengklaim email terkirim**.
3. **Jalur manual operator untuk hari ini.** `adminctl
   issue-reset-code <email>` dan `issue-verify-code <email>`
   mencetak kode sekali pakai satu kali di terminal mesin (teraudit
   di `audit_log` tanpa kode), untuk Juragan sampaikan ke pengguna
   lewat kanal lain. Ini jalur pemulihan yang benar-benar bekerja
   di InstaBox sebelum ada mailbox/domain.

Perilaku per keadaan:

| Keadaan | Register | Forgot password |
|---|---|---|
| `EMAIL_DELIVERY=none` (hari ini) | Akun dibuat, `emailVerified:false`, `verificationRequired:false`, aplikasi tidak digerbangi, UI tidak mengklaim kode terkirim | `503 EMAIL_NOT_CONFIGURED` (tidak membocorkan keberadaan akun); UI jujur + arahan hubungi operator; operator memakai `adminctl` |
| SMTP terkonfigurasi | Kode verifikasi dikirim via outbox; `verificationRequired:true`; fitur sensitif mensyaratkan terverifikasi sesuai kontrak (`403 EMAIL_NOT_VERIFIED`) | Selalu `202` generik; kode dikirim hanya bila akun ada |
| SMTP baru diaktifkan kemudian | Pengguna lama belum terverifikasi melihat prompt verifikasi + resend | Normal |

Yang dibutuhkan Juragan untuk produksi: domain + mailbox/provider
SMTP (mis. mailbox domain sendiri atau provider transaksional),
SPF/DKIM/DMARC, dan alamat `From`. Sampai itu ada, reset manual
operator adalah batas jujurnya — dinyatakan di UI, bukan ditambal.

### Story 2.1 Skema + kode sekali pakai
- Migrasi `0006_auth_recovery.sql`: `users.email_verified_at`,
  `auth_codes(id,user_id,kind[verify|reset],code_hash,expires_at,
  attempts,used_at,created_at)`, `email_outbox(...)`.
- Kode 6 digit dari CSPRNG, disimpan sebagai hash bersalt
  (HMAC-SHA256 dengan master key), verify berlaku 15 menit, reset
  30 menit, maks 5 percobaan salah lalu kode hangus, resend
  cooldown 60 detik + maks 5/hari/akun, kode baru menghanguskan
  kode lama sejenis.
- AC: kode salah/kedaluwarsa/terpakai ditolak generik; brute force
  berhenti di batas percobaan; kode tidak pernah muncul di log/DB
  plaintext (kecuali payload outbox terenkripsi yang dihapus
  sesudah kirim, dan cetakan adminctl sekali).

### Story 2.2 Endpoint auth pemulihan
- `POST /auth/verify-email {code}` (Bearer) →
  `{emailVerified:true}`; `POST /auth/verify-email/resend` → 202
  atau 503 bila pengiriman tidak terkonfigurasi.
- `POST /auth/forgot-password {email}` → 202 generik (SMTP) atau
  503 `EMAIL_NOT_CONFIGURED` (tanpa SMTP); rate limit per IP+email.
- `POST /auth/reset-password {email, code, newPassword}` → 204;
  semua sesi + refresh token pengguna dicabut; klien diubah
  mengirim email (route B5 sudah membawanya).
- `POST /auth/change-password {currentPassword,newPassword}`
  (Bearer) → sesi lain dicabut, sesi saat ini lanjut; UI ditambah
  di B7 (menghidupkan dead code klien).
- `POST /auth/reauth {password}` → `{reauthToken, expiresAt}`
  (token hash disimpan, berlaku 10 menit, sekali pakai) untuk B7
  confirm identity dan gerbang ekspor/hapus/cancel bila dipilih.
- Respons sesi/`GET /me` selalu membawa `emailVerified` +
  `verificationRequired` nyata; klien menghapus asumsi
  "absen = terverifikasi".
- AC: alur penuh terbukti dengan sender fake di tes (outbox →
  kode → verify/reset); reset mencabut sesi lama (refresh lama
  401); forgot tidak membedakan email terdaftar/tidak pada mode
  SMTP; mode `none` tidak pernah mengklaim terkirim.

### Story 2.3 Frontend auth pemulihan
- B3 hanya dimasuki bila `verificationRequired`; B4 menangani 503
  jujur; B5 mengirim email+kode; B7 tambah change-password +
  reauth nyata.
- AC: screenshot ketiga keadaan (tanpa SMTP, SMTP fake, kode salah).

Di luar gelombang ini: social sign-in dan change-email menunggu
kredensial provider + SMTP (gelombang 8); UI tetap jujur.

## 6. Gelombang 3 — Tutor teks Gemini & writing feedback

### 6.1 Keputusan provider

- Kemampuan baru `text_generation`, provider `gemini_text`, di
  `provider_configs` yang sama. Seed: priority 1, model teks Gemini
  dari konfigurasi (nilai seed diverifikasi terhadap dokumentasi
  Gemini saat implementasi, bukan ditebak di dokumen ini), pagar
  biaya harian konservatif, `on_budget_exceeded=reject`.
- Key: admin memasukkan key Gemini yang sama lewat
  `PUT /admin/providers/text_generation/gemini_text/api-key`
  (terenkripsi, write-only — jalur yang sudah terbukti untuk voice).
  Dev override `GEMINI_API_KEY` diperluas ke `gemini_text` di luar
  produksi, pola yang sama dengan `gemini_live`.
- Adapter `internal/textprovider`: satu interface
  `Generate(ctx, cfg, system, messages) → {text, usage}`, implementasi
  Gemini `generateContent` REST dengan timeout, retry terbatas untuk
  429/5xx provider, error disanitasi (key tidak pernah di log/error).
  Output terstruktur JSON diminta dari model dan divalidasi server;
  JSON rusak → satu retry perbaikan, lalu `502 PROVIDER_ERROR` jujur.
- Pagar biaya: sebelum panggilan, cek `provider_daily_spend` +
  reservasi estimasi per request (ADR-5); sesudah panggilan catat
  token usage asli ke `ai_usage_events(user_id,capability,
  provider_key,model,input_tokens,output_tokens,est_cost_micro_usd,
  created_at)`. Budget habis → `503 PROVIDER_BUDGET_EXHAUSTED`,
  UI menyatakan tutor teks jeda hari ini, lesson tetap jalan.
- Batas pengguna: rate limit 20 pesan/menit/akun; kuota harian
  pesan teks + writing feedback per plan (konstanta awal: free
  30 pesan + 10 writing/hari, premium 300 + 100; dipindah ke kolom
  `plans` bila terbukti perlu). Kuota ini **bukan** menit voice;
  `SubscriptionState.usage` ditambah field teks dan F7/D1 berhenti
  menduplikasi angka voice.
- Consent: `consents.kind` diperluas `ai_processing`; panggilan
  pertama tanpa consent → `403 CONSENT_REQUIRED` dengan
  `details.kind`; FE meminta consent sekali dengan copy jelas
  (teks dikirim ke provider AI). Toggle G11 terhubung ke consent
  ini, bukan lagi preference lepas.

### Story 3.1 Percakapan teks
- Migrasi `0007_text_tutor.sql`: `text_conversations(id,user_id,
  mode_slug,scenario_slug,setup jsonb,status,started_at,ended_at,
  summary)`, `text_messages(id,conversation_id,speaker,text,
  correction,explanation,created_at)`, `ai_usage_events(...)`.
- `POST /conversations {setup}` (Idempotency-Key wajib): validasi
  mode/skenario ada, `proOnly` ditegakkan server (`403
  PRO_REQUIRED`), setup (difficulty/style/voice/accent/correction/
  duration) disimpan dan benar-benar dipakai; respons `Conversation`
  dengan pesan pembuka skenario.
- `POST /conversations/{id}/messages {text}`: konteks = system
  instruction server (persona Leri, konteks/peran/objektif skenario,
  level, gaya koreksi) + N pesan terakhir; respons
  `{learnerMessage, tutorReply:{text,correction?,explanation?}}`
  persis tipe klien; kedua pesan tersimpan sebelum respons.
- `GET /conversations` menggabungkan percakapan teks + voice
  (judul skenario nyata, mode/scenario terisi; voice session juga
  mulai menyimpan setup skenario — lihat 7.3);
  `GET /conversations/{id}` detail + messages;
  `POST /conversations/{id}/end` → summary deterministik dari
  transkrip (jumlah giliran + koreksi), XP +20 sekali bila ≥3 pesan
  learner, history `conversation`, milestone dievaluasi.
- FE D3: setup utuh dikirim, saran balasan dari hints skenario
  (bukan hardcode), Regenerate meminta balasan baru tanpa
  menduplikasi pesan learner (endpoint/flag regenerate), End
  menampilkan XP/summary dari respons server; SpeakingBlock lesson
  memakai jalur yang sama dengan skenario lesson.
- AC: percakapan penuh dengan fake provider di tes + satu sesi
  nyata Gemini sesudah key admin; proOnly ditolak server untuk
  free; budget habis 503 jujur; percakapan pengguna lain 404;
  XP/history hanya sekali walau end diulang (idempoten).

### Story 3.2 Writing feedback
- `POST /writing/feedback {text,prompt,lessonId?}` (Idempotency-Key):
  validasi panjang (10–500 kata), `wordCount` dihitung server,
  respons `WritingFeedback` terstruktur; tidak mengubah draft,
  tidak memberi XP; tercatat di `ai_usage_events` + kuota harian.
- FE C11: feedback tampil apa adanya; error provider/budget jujur
  dan draft tetap utuh.
- AC: feedback nyata Gemini untuk satu draft; teks terlalu pendek
  422 dengan pesan jelas; JSON model rusak tidak sampai ke UI
  sebagai feedback palsu.

## 7. Gelombang 4 — Assessment mandiri

### Story 4.1 Skema, seed, dan tipe
- Migrasi `0008_assessments.sql`: `assessment_types(slug,title,
  description,duration_minutes,skills,affects_path,timed,
  retake_cooldown_hours,sort_order,status)`,
  `assessment_questions(slug,version,type_slugs,kind,skill,prompt,
  passage,transcript,options,correct_index,accepted_answers,pairs,
  explanation,points,sort_order,status)`,
  `assessment_attempts(id,user_id,type_slug,status,started_at,
  deadline_at,submitted_at,score_percent,estimated_level,
  skill_scores,answers jsonb,idempotency_key,xp_awarded)`,
  `assessment_answers(attempt_id,question_slug,value,updated_at)`.
- Seed 4 tipe + 10 soal starter dari seed demo, dilabeli konten
  starter (bukan kurikulum final, keputusan #3). Answer key tidak
  pernah keluar sebelum submit; matching dikirim left/right terpisah
  (acak deterministik per attempt).
- `GET /assessments/types` → tipe + `availableAt` per pengguna
  (cooldown placement 14 hari, periodic-review 30 hari, lain tanpa
  cooldown).
- AC: E1/E2 tampil dari server; cooldown tampil sebagai tanggal,
  bukan error generik.

### Story 4.2 Attempt, autosave, submit, hasil, review
- `POST /assessments/attempts {typeId}` + Idempotency-Key: cek
  cooldown (`409 RETAKE_NOT_ALLOWED` + `details.availableAt`),
  bekukan set soal, deadline server untuk tipe timed, respons
  `{attemptId,typeId,questions,timelimitSeconds}` tanpa answer key.
  Satu attempt aktif per tipe; mulai lagi mengembalikan yang aktif.
- `PUT /assessments/attempts/{id}/answers/{qid} {value}` autosave;
  `POST …/submit` menilai deterministik + rubrik terbuka berlabel,
  menghitung `skillScores/strengths/priorities` dari skor per skill,
  memperbarui `estimated_level` untuk placement/periodic-review,
  XP +30 sekali, history `assessment`, kuota assessment tercatat.
  Submit sesudah deadline: dinilai apa adanya dengan penanda
  `submittedLate`, bukan ditolak diam-diam.
- `GET /assessments/results` hanya hasil assessment mandiri
  (hasil lesson-check turunan dihentikan; riwayat lesson tetap di
  history — perubahan dinyatakan di laporan rilis),
  `GET /assessments/results/{id}`, `GET …/review` (answer key hanya
  di sini, hanya milik sendiri, hanya sesudah submit).
- FE E3: timer dari deadline server, habis waktu auto-submit;
  E4 pause tidak menghentikan deadline dan copy menyatakan itu;
  Abandon memanggil endpoint abandon/expire; E5 memuat hasil by id;
  pintu placement ditambah di Home/onboarding selesai.
- AC: placement penuh ujung-ke-ujung mengubah `estimatedLevel` di
  C1/G5; retake dalam cooldown 409 dengan `availableAt`; review
  pengguna lain 404; soal tidak membawa answer key (tes payload).

## 8. Gelombang 5 — Subscription & cancel tanpa pembayaran asli

### Story 5.1 Plans + bentuk subscription penuh
- `plans` ditambah `tagline,benefits,limits,recommended` (jsonb/
  boolean) dan plan `premium-annual` $39.99/tahun 18.000 dtk/bulan
  sesuai strategi terkunci; `ensureEntitlement` mengenali semua
  slug premium. Benefits hanya menjanjikan yang ditegakkan
  (menit voice, mode Pro, kuota teks/assessment).
- `GET /me/subscription` mengembalikan `SubscriptionState` penuh:
  status `free|active|cancelled`, `renewalDate`, `billingSource`
  label manusia (`Free`, `Manual grant`, nanti `App Store`/
  `Google Play`), usage voice + teks + assessment dari ledger/
  hitungan nyata, `invoices: []` sampai ada pembayaran.
- AC: F1/F2/F5/F7 tanpa label sintesis klien; angka usage berbeda
  per fitur dan bergerak oleh pemakaian nyata.

### Story 5.2 Cancel / uncancel
- Migrasi: `entitlements.cancelled_at`, `cancel_reason`,
  `source` diperluas untuk store masa depan.
- `POST /me/subscription/cancel {reason?}` + Idempotency-Key:
  free → 422 `UNPROCESSABLE` "tidak ada langganan berbayar";
  manual grant → tandai cancelled, akses sampai `ends_at`,
  respons `{status:"cancelled",accessUntil,manageUrl:null}`;
  sumber store (masa depan) → `{status:"pending_store",
  manageUrl}` dan status final dari webhook. Alasan tersimpan.
  Notifikasi inbox + audit log.
- `POST /me/subscription/uncancel` untuk manual grant yang belum
  berakhir. Sesudah `ends_at`, entitlement free bulan berjalan
  mengambil alih seperti sekarang.
- FE F6 mengirim alasan, menampilkan `accessUntil` dari server;
  F5 menampilkan tombol uncancel saat cancelled; F3/F4 tetap jujur
  checkout belum tersedia dan label "(demo)" hilang di mode API.
- AC: grant premium → cancel → status cancelled, voice tetap jalan
  sampai `ends_at`, sesudah itu free; cancel dua kali idempoten;
  cancel saat free 422 jujur. Tidak ada klaim membatalkan di store.

Checkout/restore/verify IAP adalah gelombang 8 (§10), bukan story
ini; tidak ada pembayaran pura-pura di antaranya.

## 9. Gelombang 6 — Ekspor data & hapus akun

### Story 6.1 Ekspor data
- Migrasi `0009_privacy.sql`: `export_requests(id,user_id,status,
  bundle jsonb,download_token_hash,expires_at,created_at,
  completed_at)`.
- `POST /me/data-export {password}` (atau reauth token) → 202
  `{requestId,status}`; maks 1 permintaan aktif + 1/hari.
  Worker membangun bundle JSON: profil, onboarding, preferences,
  consents, progress, history, attempt lesson+assessment,
  percakapan teks+transkrip voice, saved vocabulary, bookmarks,
  writing drafts, subscription+quota ledger, notifikasi, metadata
  sesi. **Tidak termasuk**: password hash, token apa pun, API key
  provider, data pengguna lain.
- `GET /me/data-export/{id}` status; selesai → notifikasi inbox;
  `GET /me/data-export/{id}/download?token=…` tautan sekali pakai
  kedaluwarsa 7 hari, `Content-Disposition` JSON.
- FE G11: dialog password → status polling → tombol unduh/bagikan
  tautan; tidak mengklaim email terkirim.
- AC: bundle berisi data pengguna uji dan tidak berisi secret
  (tes grep); tautan kedaluwarsa/terpakai 410; ekspor pengguna lain
  404.

### Story 6.2 Hapus akun
- `DELETE /me {password,confirm:true}`: verifikasi password,
  tutup sesi voice aktif (settle/release quota), hard delete
  pengguna dalam satu transaksi (semua tabel pengguna cascade;
  audit tombstone tanpa PII: actor null, target hash id),
  respons 204. Idempoten secara hasil: login sesudahnya gagal
  generik, refresh token mati.
- FE G11/G13: tawarkan ekspor dulu, konfirmasi ketik DELETE +
  password yang sudah ada, sesudah sukses token lokal dibersihkan
  dan keluar ke Welcome.
- AC: sesudah hapus, tidak ada baris tersisa di tabel pengguna
  (tes hitung per tabel), email yang sama bisa daftar ulang sebagai
  akun baru kosong; password salah 401 dan tidak menghapus apa pun.
- Batas jujur: bila kelak ada langganan store, hapus akun tidak
  membatalkan langganan store — UI wajib menyatakan itu dan
  mengarahkan ke manageUrl sebelum hapus (gelombang 8).

## 10. Gelombang 7 — Penyelarasan kontrak penuh

### Story 7.1 Profil & onboarding bentuk kontrak
- `learner_profiles.answers jsonb` menyimpan `OnboardingAnswers`
  utuh (goals[], experience, interests, pilihan notifikasi/mikrofon);
  `GET/PUT /me/onboarding` bentuk kontrak 04, retry subset klien
  dihapus; timezone diambil dari device, bukan hardcode.
- AC: onboarding selesai → restart → semua jawaban kembali persis;
  goal count G5 benar.

### Story 7.2 Lesson start/step/complete + bookmarks/drafts GET
- `POST /me/lessons/{id}/start`, `PUT …/step`, `POST …/complete`
  nyata di atas mesin attempt yang ada; `lesson_progress` ditambah
  `current_step,started_at`; complete untuk lesson non-MCQ
  (writing/speaking) memberi XP selesai sekali dengan aturan jelas,
  skor hanya dari soal yang dinilai. `GET /me/bookmarks`,
  `GET /me/writing-drafts/{id}` masuk bootstrap.
- Metadata katalog dinaikkan: course `outcome,level_from,level_to,
  topics,skills,icon,pro_only,prerequisites`; lesson `kind,skill,
  duration_minutes,xp_reward,vocabulary_ids` + tabel
  `lesson_blocks` untuk blok explanation/dialogue/vocabulary/audio/
  reading/writing/speaking. Seed A1 diisi metadata jujur; blok
  non-MCQ menunggu konten (keputusan #3) dan UI menyatakan lesson
  MCQ apa adanya sampai blok ada. `pro_only` ditegakkan server.
- AC: step/bookmark/draft bertahan antar-restart dan device;
  lesson Pro ditolak 403 untuk free; tidak ada lagi default
  "Grammar · 5 min · 20 XP" dari klien.

### Story 7.3 Progress terukur + history + voice setup
- Tabel `learning_activity_events(user_id,kind,ref,duration_seconds,
  score,skill,created_at)` ditulis lesson/assessment/teks/voice.
  `GET /me/progress` bentuk `ProgressState` penuh dihitung server:
  menit hari ini/mingguan/bulanan, speaking minutes + growth,
  sessions minggu ini, words learned (definisi dinyatakan: kata
  tersimpan), avg score, `xpGoal` dari ambang level/milestone
  berikutnya, `skills[]` dari bukti (skor lesson per skill +
  assessment + voice) dengan trend mingguan dan evidence/nextStep
  berbasis data. `gems` dihapus dari UI diganti milestone earned.
- History dari activity events (durasi/judul/skor nyata, filter
  type); voice session menyimpan setup skenario/mode sehingga
  conversations dan prompt voice memakai skenario yang dipilih;
  voice selesai menulis XP/history dengan aturan dinyatakan
  (mis. +10 XP per sesi ≥60 detik, sekali per sesi).
- AC: menyelesaikan lesson menggerakkan daily goal dan grafik
  mingguan; skill berubah hanya oleh bukti; tidak ada angka 0
  permanen yang menyamar sebagai pengukuran.

### Story 7.4 Notifikasi produsen + support
- Produsen inbox: selamat datang, milestone, ekspor siap,
  perubahan subscription, pengingat harian in-app (dibuat malas saat
  bootstrap bila preference on, goal belum tercapai, belum ada hari
  ini; zona waktu pengguna). Push tetap gelombang 8.
- `POST /support/messages {message}` + tabel `support_messages`,
  admin list; FE G12 status terkirim nyata.
- AC: inbox tidak lagi selalu kosong; pesan support tersimpan dan
  terlihat admin; preference off menghentikan pengingat.

## 11. Gelombang 8 — Gerbang pihak ketiga (jangan dijanjikan sebelum ada)

| Fitur | Yang dibutuhkan Juragan / pihak ketiga | Batas jujur sampai itu ada |
|---|---|---|
| Checkout IAP + verify/restore + webhook store | Akun Apple Developer + Google Play Console, produk langganan, kredensial verifikasi server | F3/F4 menyatakan checkout belum tersedia; plan hanya via admin grant; cancel manual gelombang 5 |
| Email produksi | Domain + mailbox/provider SMTP + SPF/DKIM/DMARC | Jalur manual adminctl gelombang 2; UI tidak mengklaim terkirim |
| Push notification | `expo-notifications` (dependensi baru), kredensial FCM/APNs, izin OS, device-token endpoint | Preference + inbox in-app saja; copy menyatakan push belum terhubung |
| Pronunciation Azure | Akun Azure Speech + key di `provider_configs`, rekaman audio pendek dari mobile | D9 frasa + word-match ketikan berlabel; tanpa skor fonem |
| TTS materi Cartesia | Akun/key Cartesia, pipeline cache audio lesson | Tanpa audio model; transkrip teks berlabel |
| Social sign-in | Client ID Google/Apple + konfigurasi redirect | B6 menyatakan belum dikonfigurasi |
| OpenAI Realtime fallback / LiveKit | Key OpenAI; keputusan transport LiveKit vs proxy WS yang sudah terbukti | Gemini saja; baris konfigurasi lain tidak dipilih routing |
| Konten kurikulum penuh | Keputusan #1 segmen/usia, #2 MVP, #3 scope CEFR + penulis/validator + lisensi audio | Seed A1 starter berlabel; lesson non-MCQ menunggu blok konten |
| Produksi 24 jam | Host/domain/TLS/backup DB di luar InstaBox gratis | InstaBox adalah rumah pengujian (doc 16) |

Setiap item gelombang 8 menjadi story sendiri hanya sesudah
kredensial/keputusannya ada; tidak ada UI yang menyajikan mock-nya
sebagai fitur sebelum itu.

## 12. Risiko & keputusan yang masih dibutuhkan Juragan

1. Mailbox/domain untuk email produksi, atau terima jalur manual
   operator untuk beta awal (gelombang 2 jalan dua-duanya).
2. Key Gemini dimasukkan admin untuk `realtime_conversation`
   (voice, doc 16) dan `text_generation` (gelombang 3).
3. Segmen/usia pengguna (#1) dan retensi transkrip (#10) sebelum
   pengguna nyata, terutama bila ada di bawah umur.
4. Scope konten (#3): level CEFR awal, jumlah lesson/assessment,
   siapa menulis/memvalidasi; seed starter tidak boleh dijual
   sebagai kurikulum.
5. Bahasa UI (#7): i18n penuh Indonesia/Inggris adalah pekerjaan
   tersendiri sesudah gelombang 0–7.
6. Harga final sesudah biaya nyata voice+teks terukur; angka
   $4.99/$39.99 adalah strategi terkunci, bukan janji margin.
