# 19 — Audit Fitur Penuh LERIVO (BMad Analyst/PM/Architect)

Tanggal: 24 Desember 2026. Metode: baca seluruh `apps/mobile/src`
(64 layar A1–G13 di `navigation/routes.ts` `SCREEN_CATALOG` + `LegalDoc`
ekstra, data layer, `AppContext`), seluruh rute backend
`services/api/internal/httpapi/server.go` (57 `HandleFunc`, termasuk
`/healthz` duplikat health), handler, migrasi 0001–0004, seed, dan
dokumen `docs/bmad/01–18`, `docs/KEPUTUSAN_TERBUKA.md`,
`docs/RISET_PROVIDER_VOICE.md`. Panggilan API mobile di-grep dari
`data/api.ts`, `data/httpRepository.ts`, `data/voiceLive.ts`, dan dua
panggilan langsung di layar (`/pronunciation/phrases`, `/legal/{doc}`),
lalu dicocokkan satu-satu dengan rute backend. Tidak ada kode aplikasi
yang diubah dalam audit ini; rencana perbaikannya di
`20-rencana-implementasi-fitur.md`.

## Definisi status

| Status | Arti |
|---|---|
| **Nyata** | Jalan ujung-ke-ujung di mode API terhadap backend + DB, state milik server |
| **Parsial** | Sebagian nyata; sebagian field/fitur masih default klien, hilang, atau belum ditegakkan server |
| **404** | Mobile memanggil endpoint yang tidak ada; layar gagal jujur (error state) atau fitur mati |
| **Demo saja** | Hanya jalan di `EXPO_PUBLIC_DEMO_MODE=1` (seed lokal); mode API menyatakan belum tersedia |
| **Lokal** | Memang tidak butuh backend (navigasi, tema sesaat, dsb.) |
| **Menyesatkan** | Di mode API menampilkan klaim yang tidak benar (XP palsu, label demo, angka hardcode disajikan sebagai data) |

Catatan gerbang: mode API adalah default; mock hanya bila
`EXPO_PUBLIC_DEMO_MODE` eksplisit (`data/index.ts`, `data/config.ts`).
Tidak ada fallback diam-diam ke seed saat API mati — itu sudah benar.
Pengecualian yang ditemukan dicatat sebagai temuan.

## Ringkasan eksekutif

- **Yang sudah nyata dan kuat:** register/login/refresh/logout dengan
  rotasi + deteksi reuse refresh token, sesi/device + revoke, katalog
  kursus/lesson seed A1 (1 kursus, 6 lesson, 30 soal MCQ) dengan
  penilaian server, XP/streak dasar, entitlement free/premium +
  quota ledger + reservasi atomik, konfigurasi provider per kemampuan
  (admin, key terenkripsi write-only, pagar biaya harian, kill
  switch), sesi voice live Gemini (consent → reservasi → token stream
  sekali pakai → WebSocket PCM → settle server → transkrip tersimpan;
  web + modul audio native Android, iOS jujur belum), bootstrap
  preferences/saved-vocabulary/notifications/history/results/
  conversations/sessions (doc 18), bookmarks, writing drafts, reports,
  vocabulary katalog (8 kata).
- **24 method-path yang dipanggil mobile masih 404** (daftar §4),
  termasuk dua yang belum tercatat di doc 18:
  `GET /pronunciation/phrases` (D9 mati total di mode API) dan
  `GET /legal/{doc}` (Terms/Privacy mati di mode API).
- **Kelas masalah terbesar kedua bukan 404, melainkan bentuk subset:**
  backend menjawab 200 tetapi dengan bentuk yang lebih miskin dari
  kontrak 04, dan klien menambalnya dengan default yang terlihat
  seperti data: `estimatedLevel` selalu `Pre-A1`, progress
  menit/skill/gems/xpGoal selalu 0, lesson selalu
  "Grammar · 5 min · 20 XP", usage tutor = usage voice (angka yang
  sama diduplikasi), assessments 0/0 tampil "Used up".
- **Beberapa klaim menyesatkan di mode API** (§6): toast "+20 XP"
  sesudah percakapan teks padahal XP tidak ditulis server, lesson
  selesai tanpa jawaban benar tetap "Brilliant work", journey demo
  (kursus fiktif `c-everyday` dll.) muncul di Learning Path mode API
  bila katalog kosong/gagal, header vocabulary hardcode
  "Lesson 12 · At the Café · 3/6", badge "Coming Soon" permanen,
  copy basi "voice belum terhubung" di A9/D1/G11 padahal voice live
  sudah ada.
- **Satu layar rusak total oleh mismatch kontrak:** G6 Edit Profile
  selalu gagal simpan di mode API karena mobile mengirim field
  `locale` yang ditolak backend (`DisallowUnknownFields`), dan
  kalaupun lolos, bentuk respons `PATCH /me` bukan `UserProfile`.
- **Konten adalah batas nyata, bukan kode:** kurikulum backend baru
  seed pembukti pipa (keputusan terbuka #3 belum diambil); lesson
  backend hanya MCQ — tidak ada blok explanation/dialogue/audio/
  reading/writing/speaking, transkrip, artikel, atau writing prompt,
  sehingga C8–C11 tidak punya konten server untuk dimainkan.

## 1. Inventaris per layar (64 + LegalDoc)

Kolom endpoint memakai path relatif terhadap `/v1`.

### A. Splash & onboarding

| ID | Layar | Status | Bukti / endpoint dibutuhkan |
|---|---|---|---|
| A1 | Splash | Nyata | Restore sesi via `POST /auth/refresh` + bootstrap; timeout + retry jujur (doc 17) |
| A2 | Welcome | Lokal | Navigasi; banner status API/demo jujur. Klaim "CEFR A2–B2" belum didukung konten (seed A1) |
| A3 | OnboardingGoal | Parsial | Multi-goal dipilih, tetapi submit onboarding hanya menyimpan goal pertama (`PUT /me/onboarding` bentuk subset); sisanya hilang |
| A4 | OnboardingExperience | Parsial | Dipetakan ke `selfLevel` CEFR; tidak pernah kembali sebagai `estimatedLevel` (selalu Pre-A1) |
| A5 | OnboardingDaily | Nyata | `dailyTargetMinutes` tersimpan; juga disalin ke preferences saat sign-in |
| A6 | OnboardingInterests | Parsial | Interests tidak punya kolom/field server; hilang sesudah bootstrap. Janji "dipakai di contoh/roleplay" belum ditegakkan di mana pun |
| A7 | OnboardingPlan | Parsial | Level dari peta lokal; kartu "FIRST LESSON: Introducing yourself…" hardcode, bukan lesson server |
| A8 | OnboardingNotifications | Parsial | Hanya mencatat preference; tidak meminta izin OS, tidak ada push (banner jujur). `reminderTime` tersimpan di preferences |
| A9 | OnboardingMicrophone | Parsial | Pilihan mic/text-only tidak tersimpan server; copy basi "Voice sessions are not connected yet" padahal voice live ada (doc 08–15) |

Onboarding keseluruhan: draft lokal dikirim sekali saat
`completeSignIn` bila server belum selesai; bentuk kontrak 04
(`goals[]/experience/interests/…`) ditolak 400 oleh backend dan klien
retry bentuk subset (`data/api.ts` `submitOnboarding`). Timezone
hardcode `Asia/Jakarta`, `uiLanguage: 'id'` tanpa ditanyakan.
`GET /me/onboarding` mengembalikan bentuk subset sehingga sesudah
restart: goals = [goal tunggal], experience kosong, interests kosong,
pilihan notifikasi/mikrofon `null`.

### B. Authentication

| ID | Layar | Status | Bukti / endpoint dibutuhkan |
|---|---|---|---|
| B1 | SignIn | Nyata | `POST /auth/login`; lockout hanya dari `details.retryAfterSeconds` yang tidak pernah dikirim server (429 + header `Retry-After` tidak dibaca klien) |
| B2 | CreateAccount | Nyata | `POST /auth/register`; kebijakan password tidak selaras: mobile ≥8 + huruf+angka, backend ≥10 karakter apa pun → password 8–9 lolos UI lalu 422 generik. Marketing consent masuk preferences, bukan consent tercatat |
| B3 | VerifyEmail | 404 | `POST /auth/verify-email` + `/resend` tidak ada. Layar praktis tak terjangkau karena backend tidak pernah mengirim `emailVerified` dan klien menganggap absen = terverifikasi; "Change email" jujur belum ada endpoint |
| B4 | ForgotPassword | 404 | `POST /auth/forgot-password` tidak ada; copy anti-enumerasi sudah benar bentuknya |
| B5 | ResetPassword | 404 | `POST /auth/reset-password` tidak ada. Klien mengirim `{token: <kode 6 digit>, newPassword}` **tanpa email** — desain backend harus memperhitungkan ini (lihat doc 20) |
| B6 | SocialSignIn | Demo saja / belum | Tombol Google/Apple jujur "not configured"; `POST /auth/social` kontrak 04 tidak ada di backend maupun klien |
| B7 | SessionSecurity | Parsial | `GET /auth/sessions` + `DELETE /auth/sessions/{id}` nyata (sesi saat ini ditolak 422); "Confirm identity" (re-auth) jujur belum ada endpoint; tidak ada UI change-password walau `authApi.changePassword` ada (dead code, endpoint-nya 404) |

### C. Home & learning

| ID | Layar | Status | Bukti / endpoint dibutuhkan |
|---|---|---|---|
| C1 | Home | Parsial | Lesson/vocab/notifikasi nyata; `xpGoal=0` (ring 0%), `minutesToday`/mingguan/skill/wordsLearned selalu 0 dari server, level Pre-A1, "Word of the Day" = kata tersimpan pertama/pertama katalog (bukan rotasi harian), badge "Coming Soon" hardcode |
| C2 | LearningPath | Parsial + menyesatkan | Node dari `GET /courses` (maks 4, node ke-2 selalu "current", pill "Next level" hardcode). **Bila katalog kosong/gagal di mode API, journey demo fiktif ditampilkan** (`journey = DEMO_MODE \|\| apiJourney.length===0 ? demoJourney : apiJourney`) dan tap-nya menuju course id demo yang 404. Locking urutan/proOnly hanya logika klien; `GET /me/path` kontrak 04 tidak ada |
| C3 | CourseCatalog | Parsial | Search lokal atas katalog nyata; filter skill/topik selalu kosong (backend tidak mengirim `skills/topics`), filter level hanya A2/B1/B2 padahal kursus seed A1, "Saved" bergantung bookmark yang tidak persisten antar-restart (tidak ada `GET /me/bookmarks`) |
| C4 | CourseDetail | Parsial | `GET /courses/{slug}` + lessons nyata; `outcome/prerequisites/icon/proOnly` default klien; gating Pro hanya UI, backend tidak menegakkan `403 PRO_REQUIRED` |
| C5 | LessonOverview | Parsial | Lesson nyata; vocabulary terkait selalu kosong (`vocabularyIds` tidak dikirim); durasi/XP/skill default klien; bookmark nyata (`PUT/DELETE /me/bookmarks/{id}`) tetapi tidak terbaca kembali sesudah restart |
| C6 | LessonContent | Parsial | Blok = exercises MCQ saja dari server; `POST /me/lessons/{id}/start` dan `PUT …/step` 404 dan **ditelan diam-diam** (step tidak persisten antar-device/restart); complete lewat fallback `POST /lessons/{slug}/attempts` → `POST /attempts/{id}/submit` (nyata, dinilai server). Finish tanpa jawaban / skor <70 tetap masuk C12 "Brilliant work" |
| C7 | VocabularyDetail | Parsial + menyesatkan | Data kata + simpan kata nyata; header hardcode "Lesson 12 · At the Café · 3/6" untuk semua kata; tombol Listen/Record tidak memutar/merekam apa pun ("Demo sample" juga di mode API); `SamplePlayer` tanpa audio |
| C8 | GrammarLesson | Parsial | Player yang sama dengan C6 (semua lesson backend `kind` default `grammar`, jadi semua lesson masuk sini); tidak ada blok grammar/explanation dari server |
| C9 | ListeningLesson | Parsial / mock audio | Tidak ada transkrip/audio lesson dari server; `SamplePlayer` hanya timer + transkrip teks berlabel demo. TTS materi (Cartesia) belum ada adapter |
| C10 | ReadingLesson | Parsial | Tidak ada artikel dari server (`article` tidak pernah dikirim); yang tampil hanya soal MCQ |
| C11 | WritingLesson | 404 + parsial | Draft autosave nyata (`PUT /me/writing-drafts/{id}`, tanpa GET untuk memuat kembali); `POST /writing/feedback` 404; prompt jatuh ke `objective` lesson; Submit = completeLesson tanpa jawaban → attempt skor 0, XP 0, tetap layar "Lesson complete" |
| C12 | LessonComplete | Parsial | XP/streak dari server sesudah bootstrap ulang; insight hardcode per skill; "next lesson" = lesson belum selesai pertama, bukan urutan path server |

### D. AI Tutor & voice

| ID | Layar | Status | Bukti / endpoint dibutuhkan |
|---|---|---|---|
| D1 | TutorHome | Parsial | Modes nyata (`GET /tutor/modes`, 6 mode seed); proOnly hanya gating UI; "tutor minutes" = quota voice yang sama; recent conversations dari voice sessions (judul generik "Voice conversation", mode/scenario kosong karena setup tidak disimpan), tap membuka Roleplay bukan transkrip; footer basi "native audio module not built yet"; badge "● Live" walau provider belum tentu terkonfigurasi |
| D2 | ConversationSetup | Parsial | Scenarios nyata; pilihan voice/accent/style/difficulty sebagian tidak sampai ke mana pun: voice session hanya menerima difficulty+correction+durasi, tutor teks mengabaikan setup (hardcode guided/American/5 menit di `httpRepository`) |
| D3 | TextConversation | 404 | `POST /conversations` + `POST /conversations/{id}/messages` tidak ada; saran balasan hardcode; Regenerate mengirim ulang pesan learner sebagai pesan baru; End menampilkan toast "+20 XP" dan "saved" padahal di mode API XP/history tidak ditulis server dan percakapan hanya lokal |
| D4 | VoiceReady | Nyata* | Consent (`GET/POST /me/consents`), quota, dukungan platform jujur (iOS belum). *Butuh API key Gemini di `provider_configs` (doc 16: belum dimasukkan di InstaBox → 503 jujur) |
| D5 | VoiceActive | Nyata* | `POST /voice/sessions` + WebSocket stream PCM, transkrip live, barge-in, cutoff server. Skenario/mode tidak masuk prompt (persona generik `lerivo-tutor-v1`, tutor tidak menyapa duluan — gap doc 11); belum terbukti di HP fisik (doc 15) |
| D6 | VoiceProcessing | Nyata | Polling `GET /voice/sessions/{id}` |
| D7 | VoiceResults | Parsial | Durasi/transkrip/quota server nyata; tidak ada skor pronunciation, feedback, summary, atau XP (jujur dinyatakan); `GET /voice/sessions/{id}/result` kontrak 04 tidak ada, klien memakai GET sesi |
| D8 | Roleplay | Parsial | Detail skenario nyata; mulai voice/text mewarisi gap D3/D5 (skenario tidak masuk prompt voice, teks 404); setup selalu default B1/balanced, mengabaikan preferences |
| D9 | Pronunciation | 404 | `GET /pronunciation/phrases` tidak ada → layar error total di mode API. Kalaupun frasa ada: penilaian hanya word-match ketikan lokal berlabel jujur, `SamplePlayer` tanpa audio model, tidak ada `POST /pronunciation/attempts` (Azure) |
| D10 | TutorError | Lokal / parsial | Katalog error statis; recovery "Reconnect" menampilkan toast "Reconnected" tanpa memeriksa koneksi; kasus lain selalu ke setup free-talk |

SpeakingBlock di dalam lesson (C6) juga memanggil `tutorReply` →
404 yang sama dengan D3, dengan banner basi "No microphone capture in
this build".

### E. Assessment

| ID | Layar | Status | Bukti / endpoint dibutuhkan |
|---|---|---|---|
| E1 | AssessmentCenter | 404 | `GET /assessments/types` tidak ada → daftar tipe error; past results tampil dari bootstrap tetapi isinya hasil lesson-check turunan (lihat E5) |
| E2 | AssessmentInstructions | 404 | Bergantung types + `POST /assessments/attempts` |
| E3 | AssessmentQuestion | 404 | `POST /assessments/attempts`, `PUT …/answers/{qid}`, `POST …/submit` tidak ada. Timer lokal: habis waktu tidak auto-submit; listening = `SamplePlayer` tanpa audio; spoken = ketikan |
| E4 | AssessmentPause | Lokal / 404 | Sesi hanya di memori modul; timer berhenti saat pause walau copy bilang deadline server; Abandon tidak memberi tahu server |
| E5 | AssessmentResult | Parsial | Hanya membaca state bootstrap; `GET /assessments/results/{id}` ada di klien tetapi dead code + 404. Hasil turunan lesson: `typeId:"lesson-check"` (di luar enum mobile), `skillScores`/`strengths`/`priorities`/`answers` kosong, `estimatedLevel` = level lesson — layar menampilkan "0 questions", breakdown kosong |
| E6 | AnswerReview | 404 | `GET /assessments/results/{id}/review` tidak ada |

Yang nyata di domain ini: attempt per-lesson MCQ (`POST
/lessons/{slug}/attempts`, `POST /attempts/{id}/submit`) dengan skor
server, ambang lulus 70%, XP 20/5, idempotency replay; dan
`GET /assessments/results` turunan attempt lesson tersebut. Placement/
skill-check/lesson-quiz/periodic-review mandiri (4 tipe di seed demo,
10 soal contoh) belum ada di backend sama sekali: tidak ada tabel
tipe/soal assessment, cooldown, quota assessment, atau pembaruan
`estimatedLevel`.

### F. Subscription

| ID | Layar | Status | Bukti / endpoint dibutuhkan |
|---|---|---|---|
| F1 | PlanOverview | Parsial | `GET /plans` nyata tetapi hanya free + premium $4.99/bulan (tanpa tahunan $39.99 sesuai strategi terkunci); tagline/benefits/recommended disintesis klien; badge "300 Voice Min / All Courses / Deep Insights / Pro Badge" hardcode dan sebagian tidak ditegakkan |
| F2 | PlanComparison | Parsial | Tabel hanya satu baris "Tutor minutes" (limits disintesis dari `voiceSecondsPerPeriod`) |
| F3 | Checkout | Belum (jujur) | Mode API: tombol disabled + banner jujur; pilihan metode tetap berlabel "(demo)". Tidak ada `POST /me/subscription/verify`, IAP, atau pembayaran apa pun |
| F4 | PaymentProcessing | Demo saja | Simulasi demo berlabel; mode API hanya bisa sampai state cancelled/success-jujur-tidak-ada-charge |
| F5 | SubscriptionManage | Parsial | Entitlement/quota nyata; `billingSource` menampilkan nilai mentah server (`auto`/`manual_grant`); invoices selalu kosong; Restore jujur belum bisa (tidak ada endpoint restore); status `cancelled` tidak pernah dihasilkan server |
| F6 | Cancellation | 404 | `POST /me/subscription/cancel` tidak ada; alasan batal dikumpulkan UI tetapi tidak dikirim ke mana pun. Satu-satunya jalan mengubah plan hari ini: admin grant/revoke |
| F7 | UsageQuota | Parsial + menyesatkan | Baris tutor dan voice adalah angka quota yang sama diduplikasi; assessments 0/0 tampil badge merah "Used up"; `GET /me/quota/ledger` ada di backend tetapi tidak dipakai mobile |

### G. Progress & profile

| ID | Layar | Status | Bukti / endpoint dibutuhkan |
|---|---|---|---|
| G1 | ProgressOverview | Parsial | XP/streak/lessons-done nyata; speaking time/growth/seri mingguan-bulanan/sessions/words/avgScore/gems/skills selalu 0; "All time" diam-diam menampilkan seri bulanan; badge "Coming Soon" |
| G2 | SkillDetail | Parsial | Semua skill 0, trend kosong, evidence/nextStep generik klien; `GET /me/skills/{skill}` kontrak 04 tidak ada |
| G3 | LearningHistory | Parsial | `GET /me/history` turunan `xp_ledger` (onboarding + lesson saja; voice/assessment/writing/conversation tidak pernah menulis XP/history); `durationMinutes` selalu 0, judul generik, `lessonId` berisi ref ledger (attempt id untuk lesson) sehingga tap-to-review jarang cocok |
| G4 | Milestones | 404 | `GET /milestones` tidak ada (7 milestone hanya di seed demo); metrik dihitung klien dari state |
| G5 | ProfileOverview | Parsial | Data nyata kecuali level Pre-A1 dan goal count dari onboarding subset |
| G6 | EditProfile | **Rusak** | Simpan selalu 400 di mode API: mobile mengirim `{name, locale}`, backend menolak field `locale` tak dikenal; respons backend `{profile,…}` juga bukan `UserProfile` yang diharapkan klien (nama akan kosong bila lolos). Email jujur tidak bisa diganti |
| G7 | LearningPreferences | Parsial | Tersimpan di `user_preferences` jsonb, tetapi merge server hanya top-level: patch `{learning:{dailyGoalMinutes}}` lalu `{learning:{topics}}` **menghapus** kunci learning sebelumnya di server. Topics/accent/difficulty tidak memengaruhi path/tutor mana pun |
| G8 | Appearance | Parsial | Tema berubah sesaat + preference tersimpan, tetapi preference tema dari bootstrap tidak diterapkan ke `ThemeProvider` saat restart (selalu mulai `system`); caption basi soal demo |
| G9 | LanguageAccessibility | Parsial | textScale/reducedMotion/captions berfungsi lokal + tersimpan; appLanguage id hanya 11 string (navigasi/heading), sisanya Inggris; subtitles/audioSpeed tidak punya media untuk dipengaruhi; learning language terkunci English |
| G10 | Notifications | Parsial | Inbox + mark-read nyata, tetapi **tidak ada produsen notifikasi** di backend (tabel tidak pernah di-INSERT) → inbox selalu kosong di mode API; preferences tersimpan; push tidak ada (tidak ada device-token, izin OS, atau `expo-notifications`) |
| G11 | PrivacyData | 404 + parsial | `POST /me/data-export` dan `DELETE /me` 404; consent AI/analytics/marketing hanya preference jsonb, tidak ditegakkan (AI consent off tidak memblokir tutor/voice; recording consent voice adalah jalur terpisah yang nyata); pilihan retensi audio menjanjikan replay 30 hari/until-deleted padahal audio tidak pernah disimpan dan transkrip tidak bisa dihapus per sesi; copy basi voice |
| G12 | HelpSupport | 404 + belum | `GET /faqs` 404 → FAQ error; kirim pesan support tidak ada endpoint (jujur sesudah klik, pesan hilang); report content nyata (`POST /reports`) |
| G13 | SignOutDelete | Parsial | Sign out nyata; delete account 404 (`DELETE /me`) |
| — | LegalDoc (ekstra) | 404 | `GET /legal/terms|privacy` tidak ada; teks legal produksi belum ditulis |

## 2. Data layer & state mobile

- **Tiga kanal** (doc 05): repository katalog (`httpRepository`),
  `AppContext` state + `data/api.ts`, dan `voiceLive.ts`. Mock hanya
  demo eksplisit; HTTP tidak pernah fallback ke seed. Bagus.
- **Normalisasi subset** (`normaliseUser/Progress/Subscription/
  Onboarding`, `normaliseCourse/Lesson/Plan`) adalah penambal utang
  kontrak: field yang tidak dikirim server diisi 0/default yang
  tampil seperti data. Ini sumber sebagian besar status Parsial.
- **Bootstrap**: 4 panggilan inti (me/onboarding/progress/
  subscription) + 7 sekunder dengan warning. Bookmarks dan writing
  drafts tidak ikut bootstrap (tidak ada GET) → hilang antar-restart.
  Conversations bootstrap menimpa hanya bila non-kosong, sehingga
  percakapan teks lokal (D3) bisa bertahan sesaat lalu hilang.
- **Preferences**: antrean patch 600 ms; kegagalan toast; tetapi merge
  top-level server menghapus sub-kunci (G7) dan tidak ada validasi
  enum/bentuk di server (jsonb bebas).
- **Token**: access di memori, refresh di SecureStore (web:
  localStorage, dinyatakan jujur di kode); refresh sekali bersama,
  retry 401 sekali; handler sesi kedaluwarsa membersihkan state.
- **Idempotency**: klien mengirim key di register/onboarding/lesson
  complete/assessment/cancel/conversation/writing/voice; backend
  hanya menghormatinya di submit attempt lesson, reservasi, dan voice
  session. Register/onboarding mengabaikannya.
- **Error**: envelope `{error:{code,message,details,requestId}}`
  konsisten, termasuk 404/405 rute tak dikenal. Tetapi validasi
  backend memakai 422 `UNPROCESSABLE` tanpa `details.fields`
  (kontrak: 400 `VALIDATION_ERROR` + fields), pesan server selalu
  Bahasa Indonesia walau UI Inggris dan `Accept-Language: id`
  hardcode di klien, dan header `Retry-After` tidak dibaca klien.
- **Dead code klien**: `authApi.changePassword`,
  `userApi.recordConsent`, `assessmentApi.result` tidak dipanggil
  layar mana pun.
- **i18n**: 11 kunci en/id; keputusan bahasa UI (#7) masih terbuka.

## 3. Backend yang ada (57 rute)

Nyata dan teruji (31 fungsi tes Go; doc 06/07/11/15/18): health,
auth register/login/refresh/logout, me GET/PATCH, onboarding
GET/PUT (bentuk subset), courses/lessons katalog + attempt lesson +
submit, progress subset, plans, subscription + quota ledger,
tutor modes/scenarios, preferences, vocabulary + saved, notifications
list/read, history turunan, assessment results turunan, conversations
turunan voice, auth sessions list/revoke, bookmarks PUT/DELETE,
writing drafts PUT, reports, consents, voice sessions + stream +
reservations heartbeat/settle + webhook voice, admin providers
list/put/api-key, admin grant/revoke plan, admin audit log.

Backend-saja (tidak dipakai mobile): `GET /me/quota/ledger`,
`POST /voice/reservations` + heartbeat/settle (jalur lama sebelum
voice sessions; mobile tidak memanggilnya), webhook voice, semua
admin. Adapter provider yang terdaftar hanya `gemini_live`;
baris konfigurasi `openai_realtime_mini`, `azure_pronunciation`,
`cartesia_tts` adalah konfigurasi masa depan tanpa adapter (routing
menolaknya dengan jujur). Transport LiveKit dari keputusan terkunci
tidak dipakai; implementasi adalah proxy WebSocket langsung ke
Gemini (deviasi yang sudah berjalan dan terbukti, belum dicatat
sebagai perubahan keputusan).

Kelemahan backend yang relevan untuk fitur berikutnya:

- Tidak ada kolom `email_verified`, token verifikasi/reset, tabel
  percakapan teks, soal assessment, milestone, FAQ, legal, frasa
  pronunciation, ekspor, atau penghapusan akun.
- `PUT /me/saved-vocabulary/{id}` untuk id tak dikenal menjawab
  200 `saved:true` tanpa menyimpan apa pun (INSERT…SELECT 0 baris
  diabaikan) — sukses palsu. Bookmark/draft/report menerima slug
  apa pun tanpa validasi keberadaan.
- Preferences jsonb tanpa validasi dan merge dangkal (G7).
- Notifikasi tidak pernah diproduksi; XP hanya dari onboarding dan
  lesson; tidak ada XP voice/assessment/teks.
- Entitlement: hanya plan `free` (600 dtk/bulan kalender UTC) dan
  `premium` (18.000 dtk, $4.99/bulan); tidak ada tahunan, status
  cancelled, invoice, atau sumber store. `ensureEntitlement`
  mengutamakan premium aktif, lalu free bulan berjalan.
- Rate limit in-memory per instance; reaper voice berjalan
  (`StartBackground`), tetapi tidak ada worker umum (email, ekspor,
  penghapusan, pengingat).
- OpenAPI (`services/api/openapi/openapi.yaml`) hanya mencakup
  sebagian rute; kontrak 04 tetap kanonis dan sebagian besar belum
  terimplementasi (lihat §5).

## 4. Daftar 404 lengkap (mobile memanggil, backend tidak punya)

| # | Method & path | Dipanggil dari | Dampak terlihat |
|---|---|---|---|
| 1 | `POST /auth/verify-email` | B3 | Verifikasi email mati (layar tak terjangkau normal) |
| 2 | `POST /auth/verify-email/resend` | B3 | Kirim ulang kode mati |
| 3 | `POST /auth/forgot-password` | B4 | Lupa password mati |
| 4 | `POST /auth/reset-password` | B5 | Reset password mati |
| 5 | `POST /auth/change-password` | dead code klien | Tidak ada UI ganti password |
| 6 | `POST /me/data-export` | G11 | Ekspor data mati |
| 7 | `DELETE /me` | G11, G13 | Hapus akun mati |
| 8 | `POST /me/subscription/cancel` | F6 | Batal langganan mati |
| 9 | `GET /assessments/types` | E1, E2 | Assessment center error |
| 10 | `POST /assessments/attempts` | E2 | Assessment mandiri tidak bisa mulai |
| 11 | `PUT /assessments/attempts/{id}/answers/{qid}` | E3 | Autosave jawaban mati |
| 12 | `POST /assessments/attempts/{id}/submit` | E3 | Submit assessment mati |
| 13 | `GET /assessments/results/{id}` | dead code klien | E5 hanya dari bootstrap |
| 14 | `GET /assessments/results/{id}/review` | E6 | Review jawaban mati |
| 15 | `GET /milestones` | G4 | Milestones error |
| 16 | `GET /faqs` | G12 | FAQ error |
| 17 | `POST /conversations` | D3, SpeakingBlock | Tutor teks mati |
| 18 | `POST /conversations/{id}/messages` | D3, SpeakingBlock | Tutor teks mati |
| 19 | `POST /writing/feedback` | C11 | Feedback writing mati |
| 20 | `POST /me/lessons/{id}/start` | C6–C10 | Ditelan diam-diam; in-progress tidak persisten |
| 21 | `PUT /me/lessons/{id}/step` | C6–C10 | Ditelan diam-diam; step tidak persisten |
| 22 | `POST /me/lessons/{id}/complete` | C6, C11 | Fallback attempt bekerja; semantik complete kontrak belum ada |
| 23 | `GET /pronunciation/phrases` | D9 | **Baru, belum di doc 18.** Pronunciation error total |
| 24 | `GET /legal/{doc}` | LegalDoc | **Baru, belum di doc 18.** Terms/Privacy error |

Kontrak 04 yang belum ada dan **tidak** dipanggil mobile (gap laten):
`POST /auth/social`, `POST /me/device-tokens` (+DELETE),
`GET /me/home`, `GET /me/path`, `GET /me/bookmarks` (tersirat),
`GET /me/writing-drafts/{id}`, `GET /conversations/{id}`,
`POST /conversations/{id}/end`, `POST /voice/sessions/{id}/heartbeat|end`,
`GET /voice/sessions/{id}/result`, `POST /pronunciation/attempts`,
`GET /me/skills/{skill}`, `GET /me/milestones`,
`POST /me/subscription/verify|restore`, webhook app-store/google-play,
admin dashboard/users/quota-adjustments/content/provider-test/costs.

## 5. Kontrak 04 vs kenyataan (utang bentuk)

| Area | Kontrak 04 | Kenyataan |
|---|---|---|
| User | `UserProfile` + `emailVerified` | Tanpa `emailVerified/avatarInitials/locale/estimatedLevel`; klien menganggap terverifikasi + Pre-A1 |
| PATCH /me | `{name?, locale?}` → `UserProfile` | Menolak `locale`, mengembalikan `{profile,…}` → G6 rusak |
| Onboarding | `OnboardingAnswers` penuh | Subset profile; interests/pilihan hilang; retry klien |
| Preferences | Patch per bagian + validasi enum | jsonb bebas, merge top-level menghapus sub-kunci |
| Course/Lesson | Bentuk mobile penuh, `403 PRO_REQUIRED` | Subset; default klien; Pro tidak ditegakkan |
| Lesson complete | XP penuh/seperempat, hasil terstruktur | Attempt MCQ: XP 20/5 hanya bila lulus ≥70; writing/speaking tidak dinilai |
| Progress | `ProgressState` penuh dari server | XP/streak/lesson saja; sisanya 0 |
| Subscription | `SubscriptionState` + usage per fitur + invoices | Quota detik voice saja; usage diduplikasi klien; tanpa cancelled/invoice |
| Plans | Harga strategi $4.99/$39.99 + benefits/limits | Free + premium bulanan saja; label disintesis klien |
| Voice | Sesi + heartbeat/end/result + feedback/XP | Sesi + stream + GET sesi; tanpa skor/feedback/XP; skenario tidak masuk prompt |
| Assessment | Types/attempts/results/review + cooldown | Hanya attempt lesson + results turunan |
| Konvensi | 400 + `details.fields`, ETag, Accept-Language, idempotency wajib di POST tertentu | 422 tanpa fields, tanpa ETag, bahasa server tetap Indonesia, idempotency sebagian |

## 6. Temuan menyesatkan / sukses palsu (mode API)

1. D3 End: toast "Conversation saved. +20 XP" — tidak ada XP/history
   server; percakapan hanya lokal dan hilang.
2. C6/C11 Finish/Submit tanpa jawaban benar: layar "Brilliant work!
   +0 XP" walau lesson tidak selesai di server.
3. C2: journey demo fiktif saat katalog kosong/gagal (tap → 404).
4. C7: header "Lesson 12 · At the Café · 3/6" untuk semua kata;
   tombol listen/record tanpa audio/rekaman.
5. C1/G1: badge "Coming Soon" permanen; F7 assessments 0/0 "Used up".
6. D1 badge "● Live" dan footer basi; A9/G11 copy "voice belum
   terhubung"; G8 caption demo; D10 toast "Reconnected" tanpa cek.
7. Backend: `PUT saved-vocabulary` id tak dikenal → 200 palsu;
   bookmark/draft/report slug apa pun diterima.
8. G11 retensi audio 30 hari/until-deleted menjanjikan replay yang
   tidak ada; consent AI off tidak menghentikan apa pun.
9. F1 badge manfaat Pro yang tidak ditegakkan (All Courses, Deep
   Insights, Pro Badge); C3/C4/D1 gating Pro hanya UI.
10. E5 hasil lesson-check disajikan sebagai hasil assessment dengan
    level = level lesson dan breakdown kosong.

## 7. Batas pihak ketiga & lingkungan (fakta saat audit)

- **Deploy**: InstaBox gratis (doc 16) — pause sesudah idle, bukan
  produksi 24 jam, URL publik bisa berubah, backup DB belum ada.
  Binary + PostgreSQL 17 satu mesin, systemd user service.
- **Gemini**: key Juragan ada di Secure Vault Muse dan tidak bisa
  dipindahkan; jalur resmi adalah admin API terenkripsi
  (`set-gemini-key.sh` di mesin). Sampai key dimasukkan, voice
  menjawab 503 jujur. Produksi sengaja mengabaikan `GEMINI_API_KEY`.
- **Email**: tidak ada SMTP/domain/SPF/DKIM, tidak ada provider email
  terkonfigurasi di repo/mesin. Kode verifikasi/reset tidak punya
  jalur pengiriman hari ini.
- **Pembayaran**: tidak ada akun store IAP, receipt verification,
  webhook store, atau payment gateway. Plan berbayar hanya bisa
  diberikan admin (manual grant).
- **Azure/Cartesia/OpenAI**: baru baris konfigurasi seed; tidak ada
  akun/key/adapter. Pronunciation berskor fonem dan TTS materi belum
  bisa dijanjikan.
- **Push**: tidak ada `expo-notifications`, device token, atau
  kredensial FCM/APNs; izin OS tidak pernah diminta.
- **Konten**: keputusan terbuka #1 segmen/usia, #2 MVP cutline,
  #3 konten/kurikulum, #7 bahasa UI, #10 retensi/consent masih
  terbuka dan membatasi janji fitur (terutama assessment, lesson
  non-MCQ, retensi transkrip, dan copy legal).

## 8. Kesimpulan PM

Produk hari ini adalah irisan vertikal yang jujur dan berfungsi untuk:
akun, onboarding dasar, 6 lesson MCQ A1, vocabulary, tutor mode/
skenario, voice live Gemini (sesudah key admin), quota/entitlement,
dan preferensi. Yang belum menjadi produk utuh adalah seluruh
permukaan yang layarnya sudah jadi tetapi backend-nya belum:
auth pemulihan akun, tutor teks, writing feedback, assessment
mandiri, pronunciation, milestones, FAQ/legal, ekspor/hapus akun,
cancel langganan, dan progress yang terukur penuh. Urutan
pengerjaan dan keputusan arsitekturnya ada di
`20-rencana-implementasi-fitur.md`.
