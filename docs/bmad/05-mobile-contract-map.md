# 05 — Peta Kontrak Mobile LERIVO (Mock → API Asli)

> Peran: BMad UX/contract analyst. Tanggal: 2026-12-23.
> Lingkup baca: `apps/mobile/src/` — `domain/types.ts`, `data/repository.ts`,
> `data/mockRepository.ts`, `data/seed.ts`, `state/AppContext.tsx`,
> `navigation/routes.ts`, dan layar auth (B1–B7), onboarding (A1–A9),
> home/learn/lesson (C1–C12), assessment (E1–E6), progress/profile (G1–G13),
> subscription (F1–F7). Layar tutor/voice (D1–D10) hanya disentuh sejauh
> ia memakai repository yang sama.
> Dokumen ini **tidak mengubah kode mobile**. Endpoint di §6 adalah usulan
> kontrak yang diselaraskan dengan `docs/implementation-pack/14`
> (base `/v1`, error envelope, cursor paging, `Idempotency-Key`, UUID,
> `request_id`), bukan endpoint yang sudah ada di backend.

## 1. Arsitektur data saat ini: tiga kanal, bukan satu

Mengganti mock bukan satu titik. Ada tiga kanal data yang berbeda sifatnya,
dan masing-masing butuh seam sendiri:

| Kanal | Isi | Diakses layar lewat | Sifat |
|---|---|---|---|
| **A. Repository katalog** | Course, lesson, vocabulary, tutor mode, scenario, assessment type + question, plan, milestone, FAQ; `tutorReply`, `writingFeedback` | `repository` singleton yang diimpor langsung dari `data/mockRepository.ts` oleh 5 file layar + `AppContext` | Async (`Promise`), sudah punya loading/error/retry nyata via `useAsync` |
| **B. App state pengguna** | `user`, `session`, `onboarding`, `progress`, `subscription`, saved vocab, bookmark, conversations, history, assessment results, notifications, semua prefs, theme, offline, writing drafts | `useApp()` → `{state, actions}` dari `state/AppContext.tsx` | Sinkron, in-memory, di-seed dari `initialState()` (pengguna demo "Alex Morgan", 1.240 XP, streak 12, dst.), **tidak persisten** antar restart |
| **C. Module store lokal** | Akun demo (`accounts: Map` + `pendingCode` di `screens/auth.tsx`); sesi assessment berjalan (`session` di `screens/assessment.tsx`); `onboardingOptions` & `pronunciationPhrases` diimpor langsung dari `data/seed.ts` | Variabel modul, bukan interface | Tidak terlihat dari luar file; auth sama sekali tidak melewati repository maupun AppContext untuk verifikasi kredensial |

Konsekuensi terpenting: **layar home, progress, dan subscription hampir tidak
membaca repository** — mereka membaca Kanal B. Menyambung repository saja
(Kanal A) membuat katalog asli, tetapi Home tetap menampilkan XP/streak/level
Alex Morgan. Irisan pertama harus menyentuh A **dan** bootstrap B (§8).

Fakta pendukung yang sudah bagus dan harus dipertahankan:

- Semua layar katalog memakai `useAsync(load, deps)` → `{data, error, loading, retry}`;
  `LoadingList`/`ErrorState`/`EmptyState` sudah terpasang. Error mock
  (`RepositoryError` dengan `code` + `requestId`) sudah berbentuk seperti
  error envelope doc 14.
- Tipe domain di `domain/types.ts` adalah satu-satunya bentuk yang dikenal
  layar; tidak ada konten hardcode di komponen (kecuali daftar di §5.3).
- Navigasi bertipe (`navigation/routes.ts`, 64 layar A1–G13 + LegalDoc);
  parameter rute hanya ID string (`courseId`, `lessonId`, `vocabularyId`,
  `planId`, `resultId`, `typeId`) — cocok untuk ID dari server apa adanya.

## 2. Kontrak repository saat ini (Kanal A)

Interface `LerivoRepository` (`data/repository.ts`), 17 method. Semua
read-only kecuali dua method AI. Tidak ada parameter paging/filter/auth —
daftar dikembalikan utuh dan difilter di layar (mis. katalog memfilter
query/skill/level/topic secara lokal).

| Method | Dipakai layar | Return | Catatan kontrak |
|---|---|---|---|
| `listCourses()` | C2, C3 | `Course[]` | `lessonIds[]` adalah urutan path; `proOnly` menentukan lock |
| `getCourse(id)` | C4 | `Course` | `NOT_FOUND` → ErrorState |
| `listLessons(courseId?)` | C1, C2, C3, C4, C12, G3 | `Lesson[]` | Tanpa argumen = semua lesson (dipakai untuk "next lesson", durasi katalog, lookup history) |
| `getLesson(id)` | C5, C6/C8/C9/C10, C11, C12 | `Lesson` | Termasuk `blocks[]` lengkap + `transcript`/`article`/`writingPrompt` |
| `listVocabulary()` | C5, C6, C7 | `VocabularyItem[]` | Dipakai untuk preview, blok vocab, related, saved words — selalu daftar utuh |
| `getVocabulary(id)` | C7 | `VocabularyItem` | |
| `listTutorModes()` / `listScenarios(modeId?)` / `getScenario(id)` | D1, D2, D3, C6 (speaking block) | `TutorMode[]` / `Scenario[]` / `Scenario` | C6 mengambil scenario hardcode `'s-free-day'` untuk feedback speaking |
| `listAssessmentTypes()` | E1, E2 | `AssessmentType[]` | |
| `getAssessmentQuestions(typeId)` | E2 (mulai), E5, E6 | `AssessmentQuestion[]` | **Termasuk kunci jawaban** (`correctIndex`, `acceptedAnswers`, `pairs[].right`) — lihat §5.1 |
| `listPlans()` | F1, F2, F3, F4, F5 | `Plan[]` | Harga tampil dari `priceLabel`; hitungan dari `amountMinor`+`currency` |
| `listMilestones()` | G4 | `Milestone[]` | Definisi saja; nilai metrik dihitung layar dari Kanal B |
| `listFaqs()` | G12 | `FaqItem[]` | |
| `tutorReply(input, scenario, correctionStyle)` | D3, C6 | `{text, correction?, explanation?}` | AI; di luar irisan pertama |
| `writingFeedback(text, prompt)` | C11 | `{summary, strengths[], suggestions[], wordCount}` | AI; di luar irisan pertama |
| `setOffline(boolean)` | G12 (toggle demo) → `AppContext.setOffline` | `void` | Saklar demo; di HTTP menjadi no-op/dev-only (§7) |

Error yang dikenal layar saat ini hanya dua kode: `NETWORK_OFFLINE` dan
`NOT_FOUND`, dan layar hanya menampilkan `error.message`. Kode lain dari
server harus dipetakan ke pesan jujur, bukan bocor mentah (§6.3).

## 3. Peta kebutuhan data per kelompok layar

Format: **baca** = field persis yang dirender; **tulis/transisi** = mutasi
state yang dilakukan layar hari ini; **dari API** = yang wajib disediakan
backend; **tetap lokal** = yang memang urusan perangkat/UI.

### 3.1 Auth B1–B7 (`screens/auth.tsx`, Kanal C + B)

| Layar | Baca | Tulis / transisi |
|---|---|---|
| B1 SignIn | `state.offline` | Verifikasi email+password ke `accounts` Map lokal; 3× gagal → lock 30 dtk (timer lokal); belum terverifikasi → B3; sukses → `actions.signIn(email, name)` + `nav.enterApp()` |
| B2 CreateAccount | `state.offline` | Validasi lokal (nama ≥2, format email, password ≥8 + huruf+angka, konfirmasi, email belum terdaftar); simpan akun `verified:false`; `setPrivacy({marketingConsent})`; → B3 |
| B3 VerifyEmail | Kode 6 digit dari `pendingCode` (ditampilkan di banner demo), email termasking | Cocokkan kode → `verified=true`, `signIn`, `enterApp`; resend (cooldown 30 dtk); ganti email → rute B3 baru |
| B4 ForgotPassword | — | "Kirim" kode (selalu sukses, tidak membocorkan keberadaan akun) → B5 |
| B5 ResetPassword | `pendingCode` | Cocokkan kode + password baru → ubah password di Map → kembali B1 |
| B6 SocialSignIn | — | Provider Google/Apple **tidak terkonfigurasi**; hanya notice jujur |
| B7 SessionSecurity | `state.session.{signedIn,email,expiresAt,devices[]}` (`id,name,lastActive,current`) | Re-auth password untuk aksi sensitif; `revokeDevice(id)`; `signOut()` → Welcome |

Yang harus dari API:

- Register: `{name, email, password, marketingConsent}` → status
  `pending_verification` (atau langsung sesi bila verifikasi dimatikan —
  keputusan produk). Error terstruktur per field agar bisa dipasang ke
  `Field.error` yang sudah ada: `email_taken`, `weak_password`, dst.
- Login: `{email, password}` → sesi (token) + profil ringkas. Respons harus
  membedakan tiga cabang yang sudah ada di UI: sukses, kredensial salah
  (generik, jangan bocorkan mana yang salah), dan **belum terverifikasi**
  (→ B3). Rate-limit/lockout dari server harus mengembalikan sisa detik
  agar menggantikan lock lokal 3×/30 dtk — lock lokal tidak boleh jadi
  satu-satunya pertahanan, dan tidak boleh bertentangan dengan server.
- Verifikasi email: kirim ulang kode (dengan cooldown dari server),
  verifikasi `{email, code}`, ganti email sebelum terverifikasi.
  Kode tidak lagi pernah ditampilkan di UI.
- Lupa/reset password: request (selalu 202 generik), reset `{email, code, newPassword}`.
- Sesi: daftar device/sesi aktif `{id, name, lastActiveAt, current}`,
  revoke per device, sign-out (revoke token saat ini), `expiresAt` sebagai
  timestamp ISO asli (hari ini string bebas `"Session valid for this demo run"`).
- Re-auth untuk aksi sensitif (ganti email, hapus akun, ekspor): endpoint
  konfirmasi password yang mengembalikan jendela otorisasi singkat.
- Social sign-in: tetap **tidak ditampilkan sebagai berfungsi** sampai
  provider benar-benar terkonfigurasi; API perlu menyatakan provider mana
  yang aktif agar B6 hanya menampilkan yang nyata (teks layarnya sendiri
  sudah menjanjikan itu).

Tetap lokal: validasi format/strength meter, masking email, timer cooldown
tampilan (didorong nilai server), penyimpanan token di secure storage
perangkat (bukan AsyncStorage biasa), `avatarInitials` (derivasi dari nama
di klien — jangan minta server mengirimnya).

Transisi yang harus dijaga: `signedIn:false → true` hanya setelah login/
verifikasi sukses dari server; sign-out membersihkan Kanal B ke keadaan
kosong jujur (bukan kembali ke seed Alex); token kedaluwarsa di tengah
sesi → kembali ke B1 dengan pesan, bukan layar kosong.

### 3.2 Onboarding A1–A9 (`screens/onboarding.tsx`, Kanal B + seed)

Urutan alur saat ini penting: **onboarding dulu, akun belakangan**
(A9 → CreateAccount). Jawaban terkumpul di `state.onboarding` sebelum ada
identitas pengguna.

| Layar | Baca | Tulis |
|---|---|---|
| A1 Splash | `state.offline`, `onboarding.completed`, `session.signedIn` | Routing setelah 1,4 dtk: Home bila selesai/signed-in, selain itu Welcome; offline → banner + "Continue offline" |
| A2 Welcome | — (copy statis) | → A3 atau B1 |
| A3 Goal | `onboardingOptions.goals[]` (`id,label,icon`) dari seed | `setOnboarding({goals[]})`, wajib ≥1 |
| A4 Experience | `onboardingOptions.experience[]` (`id,label,detail`) | `setOnboarding({experience})`, wajib pilih; label jujur "self-estimate" |
| A5 Daily | `onboardingOptions.dailyMinutes` `[5,10,15,20,30]` | `setOnboarding({dailyMinutes})` → juga mengisi `learningPrefs.dailyGoalMinutes` |
| A6 Interests | `onboardingOptions.interests[]` (string) | `setOnboarding({interests[]})`, wajib ≥1 |
| A7 Plan preview | goals terpilih, `experience` → level tebakan lokal (`beginner→A1 … advanced→C1, unsure→"To be placed"`), `dailyMinutes`, interests | — (preview saja; "first lesson" hardcode) |
| A8 Notifications | `notificationPrefs.reminderTime` (chip 07:00–21:00) | `setOnboarding({notificationsChoice})` + `setNotificationPrefs({reminders, reminderTime})` |
| A9 Microphone | — | `setOnboarding({microphoneChoice, completed:true})` → CreateAccount |

Yang harus dari API:

- Submit onboarding **setelah** akun terverifikasi/sesi ada:
  `{goals[], experience, dailyMinutes, interests[], notificationsChoice, reminderTime, microphoneChoice}`
  → profil learner tersimpan + rencana awal. Karena alur mengumpulkan
  jawaban sebelum akun ada, klien menahan draft lokal lalu mengirim sekali
  setelah B3 sukses; bila pengguna keluar di tengah, draft tidak boleh
  dianggap tersimpan di server.
- Katalog opsi (goals/experience/interests/dailyMinutes) boleh tetap
  dibundel di aplikasi sebagai konstanta UI **asalkan ID-nya adalah ID
  kontrak yang sama dengan yang diterima server** (`daily`, `work`,
  `beginner`, …). Kalau server kelak mengubah opsi, ID lama harus tetap
  diterima atau dimigrasikan. Memindahkannya ke API adalah pilihan, bukan
  keharusan irisan pertama.
- A7 preview: level awal + lesson pertama yang direkomendasikan idealnya
  dari server (berdasarkan jawaban), bukan peta lokal + judul hardcode.
  Selama belum ada, label "provisional/self-estimate" yang sudah ada wajib
  dipertahankan — jangan tampilkan tebakan sebagai hasil placement.
- Status `onboarding.completed` harus bisa dibaca dari profil server saat
  login di perangkat baru, agar A1 tidak mengulang onboarding.

Tetap lokal: izin notifikasi OS dan izin mikrofon OS (A8/A9 saat ini hanya
mencatat pilihan, tidak meminta izin sungguhan — penyambungan API tidak
boleh mengklaim izin sudah diberikan), draft jawaban sebelum akun ada,
routing Splash (tetapi keputusan routing harus menunggu hasil cek sesi
asli, bukan timer 1,4 dtk semata; offline di Splash lihat §7).

### 3.3 Home / Learn / Lesson C1–C12 (`screens/homeLearn.tsx`, Kanal A + B)

| Layar | Baca dari repository (A) | Baca dari app state (B) | Tulis |
|---|---|---|---|
| C1 Home | `listLessons()` → next lesson = `inProgressLessonId` atau lesson pertama belum selesai | `user.{name,avatarInitials,estimatedLevel}`, `progress.{streakDays,xp,xpGoal,minutesToday,weeklyMinutes[0..4],skills,wordsLearned}`, `learningPrefs.dailyGoalMinutes`, unread notifications | — (navigasi saja) |
| C2 LearningPath | `listCourses()`, `listLessons()` | `progress.{completedLessonIds,inProgressLessonId,xp,xpGoal,gems}`, `subscription.planId` (lock Pro), `accessibility.reducedMotion` | — ; state node dihitung lokal: completed > in-progress > Pro-locked > previous-not-completed-locked > available |
| C3 Catalog | `listCourses()`, `listLessons()` (durasi) | `completedLessonIds`, `bookmarkedLessonIds`, `savedVocabularyIds[0]`, `subscription.planId` | — ; filter/sort/search lokal |
| C4 CourseDetail | `getCourse(id)`, `listLessons(courseId)` | `completedLessonIds`, `subscription.planId` | — |
| C5 LessonOverview | `getLesson(id)`, `listVocabulary()` (preview via `vocabularyIds`) | `completedLessonIds`, `lessonStep[id]`, `bookmarkedLessonIds` | `toggleBookmark(id)` |
| C6/C8/C9/C10 LessonPlayer | `getLesson(id)`, `listVocabulary()`; blok speaking: `getScenario('s-free-day')` + `tutorReply(...)` | `lessonStep[id]` (step awal), `completedLessonIds`, `bookmarkedLessonIds`, `accessibility.captions`, `learningPrefs.correctionStyle` | `setLessonStep(id, step)` tiap pindah blok; `toggleBookmark`; `reportContent(id)`; finish → `completeLesson(id, xpReward, durationMinutes, title)` + `bumpSkill(skill, 2)` → C12 |
| C7 VocabularyDetail | `getVocabulary(id)`, `listVocabulary()` (related via pencocokan `related[]` = word string; saved words) | `savedVocabularyIds` | `toggleSavedVocabulary(id)` |
| C11 WritingLesson | `getLesson(id)`, `writingFeedback(draft, prompt)` | `writingDrafts[id]`, `completedLessonIds` | `setWritingDraft(id, text)` tiap ketik; submit → `completeLesson(...)` + `bumpSkill('writing', 2)` |
| C12 LessonComplete | `getLesson(id)`, `listLessons()` (next) | `progress.{xp,xpGoal,streakDays,minutesToday}`, `learningPrefs.dailyGoalMinutes`; `xpEarned` dari parameter rute | — |

Field katalog yang benar-benar dirender (kontrak minimum server):
`Course{id,title,outcome,description,levelFrom,levelTo,topics[],skills[],lessonIds[],prerequisites,icon,proOnly}`;
`Lesson{id,courseId,title,objective,kind,skill,durationMinutes,xpReward,level,blocks[],vocabularyIds[],transcript?,article?,writingPrompt?}`;
`LessonBlock{id,kind,title,body,detail?,vocabularyId?,question?}`;
`QuizQuestion{id,prompt,options[],correctIndex,explanation}`;
`VocabularyItem{id,word,partOfSpeech,phonetic,definition,example,translationId,related[],level}`.

Yang harus dari API:

- Katalog di atas, dengan urutan lesson eksplisit (hari ini urutan =
  urutan array/`lessonIds`; server harus menjamin urutan path, bukan
  urutan acak DB).
- Keadaan belajar per pengguna: `completedLessonIds`, `inProgressLessonId`,
  `lessonStep` per lesson, bookmark, saved vocabulary. Ini Kanal B yang
  harus di-bootstrap dari server (§6.2) dan dimutasi lewat API:
  mulai/lanjut lesson (step), selesai lesson, toggle bookmark, toggle
  saved word.
- **Penyelesaian lesson adalah mutasi server, bukan hitungan klien.**
  Hari ini `completeLesson` memberi XP penuh pertama kali, `xp/4` untuk
  pengulangan, menambah `minutesToday`, menulis history, membersihkan
  `inProgressLessonId`. Server harus menjadi penentu XP yang benar-benar
  diberikan (anti-farming, idempotent — ketuk dua kali / retry jaringan
  tidak boleh dobel), dan mengembalikan XP aktual + total baru agar C12
  menampilkan angka server, bukan tebakan klien. Parameter rute
  `xpEarned` di C12 harus berasal dari respons itu.
- `bumpSkill(+2/+1)` lokal harus hilang: skor skill berubah karena
  evidence di server (attempt, assessment, percakapan), bukan karena
  klien menekan tombol finish. Selama engine belum ada, skor skill
  ditampilkan apa adanya dari server tanpa kenaikan kosmetik.
- Rekomendasi "next lesson"/misi hari ini/word of the day: hari ini
  heuristik lokal + copy hardcode ("Order your favorite coffee",
  `v-confident`). API idealnya menyediakan rekomendasi; selama belum,
  heuristik lokal atas data asli masih jujur asalkan tidak mengarang
  judul misi yang tidak berhubungan dengan lesson tujuan.
- Audio listening/pronunciation: hari ini `SamplePlayer` demo tanpa file
  audio. Kontrak lesson perlu URL media + durasi + transcript bila audio
  asli masuk; jangan tampilkan pemutar seolah memutar audio server
  sebelum itu ada.

Tetap lokal: filter/sort katalog (selama katalog kecil; bila katalog
membesar, pindah ke query server + cursor paging doc 14), step UI
sementara sebelum tersimpan, ukuran teks artikel, draft tulisan yang
belum disubmit (autosave lokal; submit/feedback adalah urusan server),
`reportContent` boleh antre lokal lalu terkirim.

### 3.4 Assessment E1–E6 (`screens/assessment.tsx`, Kanal A + B + C)

| Layar | Baca | Tulis / transisi |
|---|---|---|
| E1 Center | `listAssessmentTypes()` (`id,title,description,durationMinutes,skills[],affectsPath,timed,retakePolicy`); `user.estimatedLevel`; `state.assessmentResults[]` (riwayat lokal) | — |
| E2 Instructions | type terpilih; `state.offline` | Start → `getAssessmentQuestions(typeId)` → buat sesi modul `{typeId,questions,index:0,answers:{},secondsLeft,startedAt}` → E3 |
| E3 Question | sesi modul; soal per `kind`: MC/listening/reading (`options[]`, `passage?`, `transcript?`), fill-in, matching (`pairs[].left` + pilihan `right`), spoken/writing (teks bebas) | Jawaban disimpan sebagai **string** per `questionId` (indeks opsi sebagai string, matching digabung `\|`); timer hitung mundur lokal; submit → skor lokal → `addAssessmentResult` + `addHistory` + `addXp(30,5)` → E5 |
| E4 Pause | sesi modul (terjawab/total, sisa timer) | Resume → E3; abandon → sesi dibuang, tanpa hasil |
| E5 Result | hasil dari `state.assessmentResults` by `resultId`; `getAssessmentQuestions(typeId)` lagi hanya untuk hitungan soal; `learningPrefs.dailyGoalMinutes`, `inProgressLessonId` | — |
| E6 AnswerReview | hasil + `getAssessmentQuestions(typeId)` di-fetch ulang; dicocokkan by `questionId` | Filter all/mistakes lokal |

Bentuk hasil yang dirender: `AssessmentResult{id,typeId,completedAt,scorePercent,estimatedLevel,skillScores{skill:0-100},answers[{questionId,value,correct:boolean|null,pointsEarned}],strengths[],priorities[]}`.
`correct:null` = jawaban terbuka dinilai rubrik. Efek samping di
`addAssessmentResult`: placement/periodic-review mengubah
`user.estimatedLevel`; `usage.assessmentsUsed += 1`.

Yang harus dari API — ini kelompok dengan perubahan kontrak terbesar:

- **Kunci jawaban tidak boleh turun ke klien.** Hari ini soal membawa
  `correctIndex`, `acceptedAnswers`, `pairs` (kiri+kanan berpasangan),
  dan `explanation`, lalu `scoreSession()` menilai di perangkat dengan
  ambang level lokal (≥90 C1, ≥78 B2, ≥62 B1, ≥45 A2, ≥28 A1). Untuk
  placement yang memengaruhi path (dan kelak kuota/entitlement), penilaian
  wajib di server: klien mengirim jawaban, server mengembalikan hasil.
  Soal yang dikirim cukup `{id,kind,skill,prompt,passage?,transcript?/audioUrl?,options?,matchingLeft[],matchingRightShuffled[],points}`.
- Siklus sesi server: mulai attempt (server menentukan set soal + batas
  waktu + apakah boleh retake menurut `retakePolicy`), simpan jawaban
  (autosave per soal agar pause/putus jaringan tidak menghilangkan),
  submit (idempotent), abandon. Timer tampilan lokal boleh, tetapi
  tenggat yang mengikat adalah milik server; teks E4 sendiri sudah
  mengakui ini ("In production the timer policy is set by the assessment rules").
- Hasil dari server: skor, estimasi level, `skillScores`, strengths/
  priorities, dan review per soal (jawaban pengguna, jawaban benar,
  explanation) **sebagai satu payload hasil** — E5/E6 tidak boleh
  fetch ulang soal by `typeId` dan berharap set-nya sama; set soal
  attempt harus beku dan terikat ke `resultId`.
- Riwayat hasil (E1) dari server dengan paging; `estimatedLevel` terbaru
  ikut bootstrap profil; pemakaian kuota assessment dihitung server.
- Jawaban spoken/writing: penilaian rubrik/AI di server (asinkron boleh:
  status `scoring` → hasil final; UI perlu state "sedang dinilai" yang
  jujur, bukan skor karangan dari panjang teks seperti rubrik demo).
- XP assessment (hari ini tetap 30) ditentukan server dalam respons submit.

Tetap lokal: navigasi antarsoal, jawaban belum terkirim (antre + tandai
belum tersimpan), hitung mundur tampilan, filter review.

### 3.5 Progress & profile G1–G13 (`screens/progressProfile.tsx`, Kanal B dominan)

| Layar | Baca | Tulis |
|---|---|---|
| G1 ProgressOverview | Seluruh `progress`: `speakingMinutes, speakingGrowthPercent, weeklySpeakingMinutes[{day,minutes}], weeklyMinutes, monthlyMinutes, sessionsThisWeek, wordsLearned, avgScore, streakDays, completedLessonIds.length, gems, xp, skills[{skill,score}]`; `user.estimatedLevel` | Pilihan periode week/month/all (lokal) |
| G2 SkillDetail | `progress.skills` by skill: `score, trend[] (mingguan), evidence, nextStep`; `user.estimatedLevel` | — |
| G3 LearningHistory | `state.history[]` (`id,date,title,type,durationMinutes,scoreLabel?,xpEarned,lessonId?`) + `listLessons()` untuk tautan review | Filter tipe lokal |
| G4 Milestones | `listMilestones()` (`id,title,description,icon,target,metric`) + metrik lokal: xp / completed lessons / streak / saved words / conversations.length | — |
| G5 ProfileOverview | `user{name,email,estimatedLevel}`, `subscription{planId,status,usage}`, `progress{streakDays,xp}`, `onboarding.goals.length`, `learningPrefs.dailyGoalMinutes`, unread, ringkasan prefs | — |
| G6 EditProfile | `user{name,email,locale}`, `onboarding.goals` | `updateUser({name,email,locale,avatarInitials})` |
| G7 LearningPreferences | `learningPrefs{dailyGoalMinutes,topics[],targetAccent,correctionStyle,difficulty}`, `notificationPrefs{reminders,reminderTime}` | `setLearningPrefs`, `setNotificationPrefs` |
| G8 Appearance | `themeMode` | `setThemeMode` — murni lokal |
| G9 LanguageAccessibility | `accessibility{appLanguage,learningLanguage,textScale,subtitles,captions,reducedMotion,audioSpeed}` | `setAccessibility` — lokal, kecuali bahasa mungkin ikut profil |
| G10 Notifications | `state.notifications[]` (`id,title,body,at,read,kind`), `notificationPrefs{reminders,recommendations,subscription,productUpdates,reminderTime}`, streak | `markNotificationRead`, `markAllNotificationsRead`, `setNotificationPrefs` |
| G11 PrivacyData | `privacy{analyticsConsent,aiProcessingConsent,marketingConsent,recordingRetention}`, ringkasan data untuk ekspor | `setPrivacy`; ekspor (demo teks lokal); hapus data → reset state |
| G12 HelpSupport | `listFaqs()`, `state.offline` | Kirim pesan support (demo), `reportContent`, toggle offline demo, reset demo |
| G13 SignOutDelete | `session.email ?? user.email` | `signOut()`, `deleteAccountData()` (reset lokal) |

Yang harus dari API:

- Agregat progress sebagai satu payload bootstrap/refresh:
  XP + `xpGoal` (target level berikut — siapa yang menentukan harus
  eksplisit di server), gems (bila gamifikasi dipertahankan; bila tidak,
  field dan UI-nya dihapus, bukan diisi angka tetap), streak (dengan
  zona waktu pengguna — streak tanpa TZ adalah bug menunggu terjadi),
  menit hari ini, seri mingguan/bulanan (`{day,minutes}` hari ini label
  hari bahasa Inggris; server sebaiknya mengirim tanggal ISO dan klien
  memformat), `speakingMinutes` + pertumbuhan, `sessionsThisWeek`,
  `wordsLearned`, `avgScore`, dan `skills[]` lengkap dengan
  `trend/evidence/nextStep`.
- **Dua kebohongan visual yang harus mati saat data asli masuk:**
  radar G1 menambah offset tetap ke skor (`speaking+10`, `pronunciation+14`, …)
  dan mengganti label sumbu (Fluency/Confidence); seri "all time"
  hardcode Sep–Dec. Keduanya harus diganti data server apa adanya atau
  dihapus — tidak boleh dipertahankan di atas data asli.
- History dengan cursor paging + filter tipe di server (filter lokal
  atas halaman pertama akan berbohong begitu riwayat panjang).
- Milestone: definisi + nilai/earned dari server (metrik `words` hari ini
  memakai saved words, padahal deskripsinya "save ten words" — samakan
  definisi; `conversations` dari jumlah lokal harus jadi hitungan server).
- Profil: baca/ubah nama, locale; **ganti email adalah alur sensitif**
  (re-auth + verifikasi email baru), bukan `updateUser` bebas seperti demo.
- Preferensi belajar & notifikasi & privasi/consent: simpan di server
  (consent wajib tercatat dengan waktu/versi di server, bukan hanya
  boolean lokal); preferensi tampilan/aksesibilitas boleh lokal murni.
- Notifikasi in-app: daftar + tandai dibaca dari server; `at` sebagai
  timestamp ISO (hari ini string label `"Today, 08:00"`/`"Yesterday"`).
  Push notification adalah pekerjaan terpisah (token perangkat, izin OS).
- Ekspor data & hapus akun: permintaan server dengan konfirmasi re-auth
  dan status; `deleteAccountData` lokal hari ini hanya mereset demo dan
  tidak boleh disajikan sebagai penghapusan akun asli.
- Pesan support & report konten: endpoint kirim dengan ID tiket/status,
  atau UI-nya dinyatakan belum tersedia — bukan toast "recorded" palsu.

Tetap lokal: tema, text scale, reduced motion, captions/subtitles,
audio speed, pilihan periode grafik, filter tampilan.

### 3.6 Subscription F1–F7 (`screens/subscription.tsx`, Kanal A + B)

| Layar | Baca | Tulis / transisi |
|---|---|---|
| F1 PlanOverview | `listPlans()` (`id,name,tagline,priceLabel,amountMinor,currency,interval,benefits[],limits[{label,value}],recommended?`); `subscription.planId` | Pilih Free → F6; pilih Pro → F3 |
| F2 PlanComparison | `listPlans()`; label baris diambil dari `plans[0].limits` (asumsi semua plan punya label sama) | → F3 |
| F3 Checkout | plan terpilih; pajak dihitung lokal 10% dari `amountMinor`; metode card/store/fail (simulasi); checkbox konfirmasi | → F4 dengan `outcome` yang **dipilih klien** |
| F4 PaymentProcessing | plan | Timer 1,8 dtk → bila `success`, `actions.setPlan(planId)` |
| F5 SubscriptionManage | plan saat ini + `subscription{planId,status,renewalDate,billingSource,invoices[{id,date,amountLabel,status}]}` | `restorePurchase()` (cek invoice lokal), → F6/F7 |
| F6 Cancellation | `subscription{planId,renewalDate}`; alasan opsional | `cancelSubscription()` → `status:'cancelled'`, plan tetap Pro sampai `renewalDate` |
| F7 UsageQuota | `subscription.usage{tutorMinutesUsed/Limit,voiceMinutesUsed/Limit,assessmentsUsed/Limit,resetDate}` | — |

Transisi `setPlan` lokal hari ini: `status active/free`, `renewalDate`
hardcode (`2027-01-23`/`2027-12-23`), limit diganti (300/300/30 vs
10/10/3), invoice demo ditambah, notifikasi lokal dibuat.
`useTutorMinutes` dan `addAssessmentResult` menaikkan pemakaian lokal.

Yang harus dari API:

- Katalog plan dari server/store: harga tampil harus berasal dari
  sumber penagihan yang sebenarnya (store product untuk IAP), bukan
  `priceLabel` bebas; `amountMinor+currency+interval` tetap berguna
  untuk ringkasan, tetapi total + pajak di F3 harus angka server/store,
  bukan pajak 10% karangan klien.
- Keadaan langganan otoritatif: `{planId,status,renewalDate,billingSource,usage{...},invoices[]}`
  ikut bootstrap dan di-refresh setelah checkout/cancel/restore.
  Status perlu lebih kaya dari `active|cancelled|free` bila store
  mengenal grace period/billing retry/expired — putuskan enum final
  sebelum UI menyentuhnya, dan petakan ke tiga tampilan yang ada.
- Checkout asli = IAP Apple/Google dengan verifikasi server (teks F3
  sendiri menjanjikan ini) atau payment provider web; klien tidak pernah
  menentukan `outcome`. F4 menjadi state menunggu konfirmasi server
  (pending → aktif/gagal), idempotent terhadap retry dan app tertutup
  di tengah jalan; restore purchase memverifikasi ke store/server,
  bukan memeriksa invoice lokal.
- Cancel: untuk IAP, pembatalan terjadi di store — UI mengarahkan ke
  pengelolaan langganan store dan server menerima webhook; alasan
  pembatalan boleh dikirim sebagai feedback. Akses Pro sampai akhir
  periode (`cancelled` tapi belum `renewalDate`) sudah benar di UI dan
  harus dipertahankan; entitlement `proOnly` di C2/C3/C4/D1 harus
  membaca status efektif dari server, bukan sekadar `planId !== 'free'`
  (pengguna cancelled-yang-masih-aktif dan pengguna expired berbeda).
- Usage/quota dihitung dan ditegakkan server (menit tutor/voice,
  assessment); F7 hanya menampilkan. Penolakan karena kuota habis harus
  berupa error berkode yang bisa ditampilkan layar tutor/assessment,
  bukan hitungan lokal yang bisa dimanipulasi.

Tetap lokal: tidak ada yang menentukan uang/entitlement. Pilihan metode
tampilan dan checkbox konfirmasi saja.

## 4. Inventaris state pengguna (Kanal B) dan pemilik kebenarannya

| Potong state | Hari ini | Pemilik kebenaran setelah sambung API |
|---|---|---|
| `user` (id,name,email,locale,estimatedLevel,joinedAt) | Seed Alex | Server (bootstrap) |
| `session` (signedIn,email,expiresAt,devices) | Lokal | Server + token di secure storage |
| `onboarding` | Lokal, hilang saat restart | Draft lokal → server setelah akun ada |
| `progress` (xp,xpGoal,gems,streak,menit,seri,skills,completed,inProgress,lessonStep) | Seed + mutasi lokal | Server; klien hanya cache tampilan |
| `savedVocabularyIds`, `bookmarkedLessonIds` | Seed + toggle lokal | Server (toggle idempotent) |
| `subscription` + usage + invoices | Seed free + `setPlan` lokal | Server/store |
| `conversations`, `history`, `assessmentResults` | Seed + tambah lokal | Server, paging |
| `notifications` + prefs | Seed + lokal | Server (inbox + prefs) |
| `learningPrefs`, `privacy` | Lokal | Server (consent tercatat) |
| `accessibility`, `themeMode` | Lokal | Lokal (boleh sinkron opsional) |
| `writingDrafts`, `reportedContent` | Lokal | Draft lokal; report terkirim ke server |
| `offline`, `toast` | Lokal | Lokal (status konektivitas nyata) |

## 5. Jebakan kontrak yang ditemukan di kode

### 5.1 Keamanan & kebenaran data
1. Kunci jawaban assessment + `QuizQuestion.correctIndex` di lesson turun
   ke klien dan penilaian dilakukan lokal (§3.4). Untuk kuis lesson
   formatif ini bisa diterima sebagai umpan balik instan, tetapi skor
   yang memengaruhi XP/level/path tidak boleh berasal dari klien.
2. XP, streak, kuota, entitlement, dan `estimatedLevel` hari ini bisa
   diubah klien sesukanya (`addXp`, `setPlan`, `bumpSkill`). Semua harus
   menjadi keluaran server; klien mengirim *peristiwa* (selesai lesson,
   submit attempt), bukan *hasil*.
3. Password demo tersimpan plaintext di Map dan ditampilkan di banner
   (B1/B7). Saat auth asli masuk, semua banner demo dan akun seed harus
   hilang dari build produksi — bukan disembunyikan di balik flag yang
   mudah bocor.
4. Consent privasi/marketing hanya boolean lokal; untuk rilis nyata
   perlu catatan server (waktu, versi teks, sumber).

### 5.2 Bentuk data yang akan menyakitkan bila dibiarkan
1. Tanggal tidak konsisten: date-only (`2026-12-22`), ISO penuh
   (pesan percakapan), label manusia (`"Today, 08:00"`, `"2 days ago"`,
   `"Now"`), dan string bebas (`expiresAt`). Kontrak server: ISO-8601 UTC
   untuk semua timestamp (doc 14), klien yang memformat relatif.
   `formatDate` hari ini mengasumsikan date-only — akan rusak diam-diam
   bila diberi timestamp penuh.
2. `icon: string` di Course/TutorMode/Milestone/onboarding adalah nama
   ikon Ionicons. Server mengirim string ini berarti server terikat ke
   pustaka ikon klien; lebih aman server mengirim kunci semantik
   (`iconKey`) dan klien memetakan, dengan fallback ikon generik untuk
   kunci tak dikenal.
3. `related: string[]` vocabulary adalah kata, bukan ID; pencocokan
   related di C7 gagal diam-diam bila kata tidak ada di daftar yang
   dimuat. Kontrak: `relatedIds[]` atau objek ringkas tertanam.
4. `limits[{label,value}]` plan adalah teks tampilan; F2 mengasumsikan
   label identik antarplan dan urutan sama. Bila limit perlu ditegakkan,
   server butuh field numerik terstruktur di samping label tampilan.
5. `priceLabel` + `amountMinor` ganda: satu sumber kebenaran harga
   (store/server), label diformat klien menurut locale/mata uang.
6. `weeklyMinutes[{day,minutes}]` label hari, `trend:number[]` tanpa
   tanggal, `evidence/nextStep` teks jadi: semuanya butuh tanggal/versi
   agar grafik dan teks tidak basi tanpa ketahuan.
7. Jawaban assessment sebagai string berkode (`"1"`, `"a|b|c"`) rapuh
   untuk matching/fill-in; kontrak API harus terstruktur per kind.
8. `useAsync` membuang `RepositoryError.code` (hanya `message` yang
   disimpan). Untuk membedakan offline vs 401 vs kuota habis vs
   not-found di UI, error terstruktur harus diteruskan — perubahan kecil
   di hook, bukan di 64 layar.
9. Daftar selalu utuh tanpa paging (`listLessons()` semua, vocabulary
   semua). Cukup untuk katalog awal; kontrak harus siap cursor paging
   (doc 14) sebelum katalog/riwayat membesar, karena layar yang
   mengasumsikan daftar utuh (next lesson, durasi katalog, related)
   akan salah secara halus.

### 5.3 Hardcode yang menyamar sebagai data
ID dan copy berikut tertanam di layar/state dan akan menunjuk ke data
yang tidak ada begitu ID server berbeda (UUID menurut doc 14):

- Rute/lookup: `v-confident` (C1 word of the day, D), `c-everyday`,
  `c-work`, `c-travel` (node journey C2), `s-role-cafe` (Up Next C2),
  `s-free-day` (feedback speaking C6), `l-grammar-1` (fallback next
  lesson E5), ilustrasi per `c-travel/c-everyday` (C4), contoh kalimat
  khusus `v-confident` (C7).
- State awal: `completedLessonIds ['l-daily-1','l-travel-1']`,
  `inProgressLessonId 'l-daily-2'`, `lessonStep`, saved words seed,
  seluruh angka progress/subscription/notifikasi seed.
- Copy berbasis data: misi "Order your favorite coffee" (C1/B1),
  journey "A2 Done/B1/Work & Meetings/Travel/B2 locked" (C2),
  "XP to B2"/"Almost B2" (C1/C2 mengasumsikan target B2 untuk semua),
  badge "Coming Soon", seri all-time G1, offset radar G1,
  `renewalDate` dan harga invoice di `setPlan`, pajak 10% F3,
  ambang level `levelFor()` E, XP tetap assessment 30, aturan XP
  pengulangan `xp/4`.
- `legalDocs` di seed bahkan tidak terimpor layar mana pun (teks legal
  dirender dari tempat lain) — contoh seed yang sudah yatim.

Semua ini harus menjadi data API, derivasi dari data API, atau dihapus
dengan label jujur. Tidak satu pun boleh tetap tampil di atas akun asli.

## 6. Usulan kontrak endpoint (selaras doc 14)

Base `/v1`, JSON, timestamp ISO-8601 UTC, ID UUID, error envelope
`{error:{code,message,details[],request_id}}`, cursor paging
`{items,next_cursor}`, `Idempotency-Key` pada mutasi yang bisa ter-retry.
Nama di bawah adalah usulan untuk disepakati dengan backend, bukan janji
bahwa endpoint ini sudah ada.

### 6.1 Auth & sesi
- `POST /v1/auth/register` `{name,email,password,marketing_consent}` → `201 {status:"pending_verification"}`
- `POST /v1/auth/verify-email` `{email,code}` → sesi + profil
- `POST /v1/auth/verify-email/resend` `{email}` → `{resend_available_in_seconds}`
- `POST /v1/auth/verify-email/change-email` `{email,new_email}`
- `POST /v1/auth/login` `{email,password}` → sesi + profil; cabang
  `EMAIL_NOT_VERIFIED`, `INVALID_CREDENTIALS`, `RATE_LIMITED{retry_after_seconds}`
- `POST /v1/auth/forgot-password` `{email}` → selalu `202`
- `POST /v1/auth/reset-password` `{email,code,new_password}`
- `POST /v1/auth/refresh`, `POST /v1/auth/logout`
- `GET /v1/me/sessions`, `DELETE /v1/me/sessions/{id}`
- `POST /v1/me/reauth` `{password}` → jendela otorisasi aksi sensitif
- `GET /v1/auth/providers` → provider sosial yang benar-benar aktif

### 6.2 Bootstrap & profil pengguna (Kanal B)
Satu panggilan setelah login/Splash agar 64 layar tidak berubah cara
membacanya — respons mengisi `AppState` persis seperti `initialState()`
mengisinya hari ini, tetapi dari server:

- `GET /v1/me/bootstrap` → `{user, onboarding{completed,...}, progress{...},
  subscription{...usage,invoices}, saved_vocabulary_ids[], bookmarked_lesson_ids[],
  learning_prefs, notification_prefs, privacy, notifications_unread_count,
  estimated_level}` (riwayat/hasil/notifikasi lengkap tetap endpoint
  paging terpisah; bootstrap cukup ringkasannya)
- `PUT /v1/me/onboarding` (submit jawaban A3–A9 setelah akun ada)
- `PATCH /v1/me/profile` `{name,locale}`; ganti email alur terpisah
  dengan re-auth + verifikasi
- `PUT /v1/me/preferences/learning`, `PUT /v1/me/preferences/notifications`,
  `PUT /v1/me/privacy` (consent tercatat server)
- `GET /v1/me/notifications?cursor=`, `POST /v1/me/notifications/{id}/read`,
  `POST /v1/me/notifications/read-all`
- `POST /v1/me/data-export`, `DELETE /v1/me` (re-auth; status asinkron)
- `POST /v1/support/messages`, `POST /v1/content-reports`

### 6.3 Katalog (Kanal A)
- `GET /v1/courses`, `GET /v1/courses/{id}`
- `GET /v1/lessons?course_id=&cursor=`, `GET /v1/lessons/{id}`
  (blok + media URL + transcript/article/writing prompt)
- `GET /v1/vocabulary`, `GET /v1/vocabulary/{id}`
- `GET /v1/tutor-modes`, `GET /v1/scenarios?mode_id=`, `GET /v1/scenarios/{id}`
- `GET /v1/assessment-types`
- `GET /v1/plans` (harga dari sumber penagihan)
- `GET /v1/milestones` (definisi + nilai + earned per pengguna)
- `GET /v1/faqs`
- Rekomendasi: `GET /v1/me/recommendations` → next lesson, misi hari
  ini, word of the day (menggantikan hardcode C1/C2)

Pemetaan DTO → domain types dilakukan di satu adapter; layar tetap
menerima `Course`, `Lesson`, dst. persis seperti hari ini. Error envelope
dipetakan ke `RepositoryError(code, message, requestId)` yang sudah ada,
dengan kode yang dikenal UI: `NETWORK_OFFLINE` (gagal jaringan di klien),
`NOT_FOUND`, `UNAUTHORIZED`, `RATE_LIMITED`, `QUOTA_EXCEEDED`,
`VALIDATION_ERROR` (+ `details[]` per field untuk form auth/profil).

### 6.4 Belajar, assessment, progress, subscription
- `POST /v1/me/lessons/{id}/progress` `{step}` (autosave langkah)
- `POST /v1/me/lessons/{id}/complete` (Idempotency-Key) →
  `{xp_earned, xp_total, streak_days, minutes_today, completed_at}`
- `PUT/DELETE /v1/me/bookmarks/{lesson_id}`,
  `PUT/DELETE /v1/me/saved-vocabulary/{vocabulary_id}`
- `POST /v1/me/assessment-attempts` `{type_id}` →
  `{attempt_id, questions[] (tanpa kunci), expires_at, timed}`
- `PUT /v1/me/assessment-attempts/{id}/answers/{question_id}` `{answer}`
- `POST /v1/me/assessment-attempts/{id}/submit` (Idempotency-Key) →
  hasil lengkap termasuk review per soal, atau `{status:"scoring"}`
- `POST /v1/me/assessment-attempts/{id}/abandon`
- `GET /v1/me/assessment-results?cursor=`, `GET /v1/me/assessment-results/{id}`
- `GET /v1/me/progress` (agregat G1/G2), `GET /v1/me/history?type=&cursor=`
- `GET /v1/me/subscription`, `POST /v1/me/subscription/verify-purchase`
  (receipt IAP → entitlement), `POST /v1/me/subscription/restore`,
  `POST /v1/me/subscription/cancellation-feedback {reason?}`
- Tutor/writing AI (`tutorReply`, `writingFeedback`) dan voice: kontrak
  terpisah mengikuti doc 07/08; tidak masuk irisan pertama.

## 7. Titik sambung paling aman

Prinsip: **layar tidak berubah; yang berubah adalah siapa yang mengisi
interface dan state yang sudah ada.** Tiga seam, dikerjakan berurutan:

### Seam 1 — HTTP repository di belakang interface yang sama (Kanal A)
1. Buat `HttpRepository implements LerivoRepository` + adapter DTO→domain
   + pemetaan error envelope → `RepositoryError`.
2. Satu titik ekspor: hari ini 6 file mengimpor `repository` dari
   `data/mockRepository`. Arahkan semuanya ke satu modul penentu
   implementasi (mis. `data/index.ts`) yang memilih mock/HTTP dari
   konfigurasi build. Itu satu-satunya perubahan import; tidak ada layar
   yang berubah perilakunya.
3. `setOffline` pada HTTP menjadi no-op (atau pengalih dev). Status
   offline nyata datang dari kegagalan jaringan/NetInfo, mengisi
   `state.offline` yang sama yang sudah dibaca B1/B2/A1/E2.
4. Mock tetap hidup untuk pengembangan/demo **sebagai pilihan build yang
   eksplisit**, tidak pernah sebagai fallback diam-diam (§8).

Karena `useAsync` + ErrorState/retry sudah terpasang di semua layar
katalog, seam ini bisa dibuktikan layar per layar tanpa menyentuh 64
layar: matikan API → ErrorState jujur; nyalakan → data asli.

### Seam 2 — Bootstrap & mutasi AppContext (Kanal B)
1. `initialState()` berhenti menjadi sumber kebenaran: state awal adalah
   keadaan kosong jujur (belum login, progress nol, tanpa nama), lalu
   `GET /v1/me/bootstrap` mengisinya setelah sesi valid. Splash (A1)
   menunggu cek sesi + bootstrap sebelum routing.
2. `actions` yang hari ini sinkron menjadi sadar-async di belakang
   tanda tangan yang sama sejauh mungkin: optimistic update untuk toggle
   bookmark/saved/prefs dengan rollback + toast error bila server menolak;
   mutasi berkonsekuensi (complete lesson, submit assessment, checkout)
   menunggu respons server sebelum menampilkan hasil.
   Dua aksi yang mengembalikan boolean sinkron (`completeLesson`,
   `restorePurchase`) adalah pengecualian yang memang harus berubah
   tanda tangannya — pemanggilnya hanya C6/C11 dan F5, jadi ledakannya kecil.
3. `addXp`, `bumpSkill`, `useTutorMinutes`, `setPlan` berhenti dipanggil
   layar sebagai penentu hasil; diganti respons server yang memperbarui
   state. Ini perubahan di titik panggil yang terbatas (C6, C11, E3, F4,
   D3/D7 kelak), bukan di seluruh aplikasi.
4. Persistensi lokal hanya untuk: token (secure storage), draft
   onboarding/draft tulisan, cache baca-terakhir (§8), antrean mutasi
   kecil. Progress/subscription tidak pernah "diingat" sebagai kebenaran
   lokal antar sesi login.

### Seam 3 — Auth service menggantikan module store (Kanal C)
`accounts` Map + `pendingCode` di `auth.tsx` diganti panggilan auth API
di belakang fungsi-fungsi yang sama bentuknya dengan handler layar saat
ini (submit login/register/verify/reset/reauth). Sesi assessment modul
di `assessment.tsx` diganti attempt server (§6.4) dengan bentuk sesi
lokal yang sama untuk UI (index, answers, secondsLeft dari `expires_at`).

### Yang sengaja tidak diubah
- `domain/types.ts` sebagai bahasa layar (adapter menyerap perbedaan DTO).
- Navigasi dan parameter rute (ID string sudah cocok untuk UUID).
- Komponen UI, tema, i18n.
- Layar tutor/voice D1–D10 pada irisan pertama: mereka terus memakai
  repository yang sama; `tutorReply` boleh tetap mock **hanya** di build
  demo eksplisit — di build dengan API asli, tutor yang belum tersambung
  harus dinyatakan belum tersedia, bukan diam-diam memakai mesin aturan
  lokal seolah AI asli.

## 8. Fallback jujur saat API mati (bukan data palsu)

Aturan: **tidak ada seed sebagai pengganti data asli, dalam keadaan apa pun.**

1. Gagal muat katalog → `ErrorState` + retry yang sudah ada, dengan pesan
   membedakan offline / server error / tidak ditemukan. Bukan daftar kosong
   yang menyamar sebagai "tidak ada kursus", bukan katalog seed.
2. Cache hanya boleh berisi data asli yang pernah berhasil dimuat untuk
   pengguna yang sama, ditampilkan dengan label kesegaran
   ("Terakhir diperbarui … — kamu sedang offline") dan dibersihkan saat
   sign-out/ganti akun. Cache tidak pernah mengisi angka progress yang
   belum pernah diterima.
3. Pengguna baru / belum ada data → empty state yang sudah ada (riwayat
   kosong, hasil kosong, progress nol, streak 0). Angka seed Alex
   (1.240 XP, streak 12, 384 menit speaking) tidak boleh muncul untuk
   akun mana pun.
4. Mutasi saat offline: toggle kecil boleh antre dengan status terlihat
   "menunggu terkirim"; complete lesson/submit assessment/checkout tidak
   boleh menampilkan sukses sebelum server mengonfirmasi — tampilkan
   pending dan selesaikan saat koneksi kembali (Idempotency-Key mencegah
   dobel). Jawaban assessment yang belum tersimpan ditandai per soal.
5. Splash offline: ganti "Continue offline with on-device demo data"
   menjadi pilihan jujur — coba lagi, atau masuk ke keadaan offline
   terbatas yang jelas labelnya (hanya cache asli bila ada; tanpa sesi
   valid, kembali ke Welcome/B1). Tidak ada jalan masuk ke Home berisi
   data contoh.
6. Token kedaluwarsa/401 di tengah pemakaian → sesi berakhir dengan
   pesan dan kembali ke B1; data pengguna sebelumnya dibersihkan dari
   state dan cache.
7. Mode demo (mock) hanya lewat konfigurasi build eksplisit dan berlabel
   demo di UI seperti hari ini; build produksi yang gagal menghubungi
   API tidak pernah beralih ke mock.

## 9. Irisan pertama yang disarankan

Urutan di dalam irisan pertama (satu irisan, dua langkah yang bisa
diverifikasi terpisah):

**Langkah 1a — Katalog read-only lewat Seam 1.**
`listCourses/getCourse/listLessons/getLesson/listVocabulary/getVocabulary/
listAssessmentTypes/listPlans/listMilestones/listFaqs` (+ tutor modes/
scenarios sebagai katalog) dari API asli.
Layar yang tersambung: C2, C3, C4, C5, C6/C8/C9/C10 (konten), C7,
E1/E2 (daftar tipe), F1, F2, G4 (definisi), G12 (FAQ), D1/D2 (katalog mode/scenario).
Tanpa perubahan layar; bukti: API mati → ErrorState, API hidup → konten
server, ID UUID tidak mematahkan rute. Prasyarat: konten seed saat ini
ditanam sebagai data server awal (atau konten penggantinya), dan hardcode
ID di §5.3 pada layar-layar itu diganti derivasi dari data (rekomendasi
endpoint atau heuristik atas katalog asli).

**Langkah 1b — Auth + bootstrap Kanal B.**
Register/verifikasi/login/reset/sesi (B1–B5, B7), submit onboarding
(A3–A9 → server setelah akun ada), `GET /v1/me/bootstrap`, dan mutasi
ringan (bookmark, saved word, lesson step, prefs).
Layar yang tersambung: A1 (routing dari sesi asli), B1–B5, B7,
C1 (nama/level/XP/streak/menit/skills asli), C2/C3/C4 (lock & selesai
dari data asli), G1–G7, G10 (inbox + prefs), F5/F7 (status + usage asli,
read-only), E1 (estimasi level + riwayat hasil asli bila attempt sudah
jalan; bila belum, riwayat kosong jujur).
Checkout/cancel asli (F3/F4/F6), submit assessment berskor server
(E3–E6 penuh), complete-lesson ber-XP server, dan tutor/voice adalah
irisan berikutnya — masing-masing sudah punya seam dan bentuk UI-nya,
tetapi menyentuh uang, penilaian, dan AI yang tidak boleh dicampur ke
irisan pembuktian pertama. Selama belum tersambung di build API-asli,
ketiganya dinyatakan belum tersedia secara jujur, bukan disimulasikan.

Kriteria selesai irisan pertama:
- Akun baru: onboarding → register → verifikasi → Home dengan progress
  nol jujur dan katalog asli; akun lama di perangkat baru: login →
  bootstrap → progress/path/subscription yang sama.
- API dimatikan di tengah jalan: tidak ada satu pun layar menampilkan
  data seed; yang tampil ErrorState/offline/pending berlabel.
- Tidak ada layar di luar daftar di atas yang berubah perilaku.

## 10. Risiko

| Risiko | Dampak | Mitigasi di peta ini |
|---|---|---|
| Menyambung katalog saja lalu menganggap selesai | Home/progress tetap menampilkan Alex; kepercayaan rusak | Irisan pertama wajib 1a+1b; kriteria selesai memeriksa Kanal B |
| Kunci jawaban & skor lokal terbawa ke produksi | Placement/XP/entitlement bisa dimanipulasi; level tidak bermakna | Penilaian server (§3.4); klien kirim peristiwa, bukan hasil |
| Hardcode ID/copy (§5.3) tertinggal | Rute ke data tak ada, misi/journey bohong di atas akun asli | Inventaris eksplisit; rekomendasi dari API; hapus yang tak ada datanya |
| Fallback diam-diam ke mock/seed | Data palsu disajikan sebagai asli — pelanggaran kejujuran produk | §8: demo hanya build eksplisit; offline = state berlabel |
| Enum status subscription terlalu sempit | Grace period/expired tidak bisa ditampilkan; lock Pro salah | Putuskan enum final + entitlement efektif dari server sebelum F3/F4 |
| Streak/menit harian tanpa zona waktu | Streak putus/ dobel di batas hari; keluhan pengguna | TZ pengguna di server untuk semua agregat harian |
| Daftar utuh tanpa paging | Katalog/riwayat besar → lambat dan heuristik lokal salah | Kontrak siap cursor; pindahkan filter/heuristik saat ambang tercapai |
| Onboarding sebelum akun hilang di tengah jalan | Jawaban tak tersimpan, pengguna mengulang | Draft lokal + submit sekali setelah verifikasi; status completed dari server |
| Token & data cache bocor antar akun di perangkat sama | Privasi | Secure storage; cache terikat pengguna, dibersihkan saat sign-out |
| IAP/store review & verifikasi receipt | Checkout ditolak store / entitlement salah | F3–F6 irisan tersendiri; server verifikasi + webhook |
| Teks evidence/nextStep/strengths dari server basi atau generik | Progress terasa karangan | Sertakan tanggal/versi; kosongkan bila belum ada evidence |
| Perubahan tanda tangan aksi sinkron (`completeLesson`, `restorePurchase`) | Regresi di C6/C11/F5 | Pemanggil terbatas dan terdaftar; ubah dalam irisan yang menyentuhnya |

## Lampiran — file yang dibaca

`apps/mobile/src/domain/types.ts` (322 baris), `data/repository.ts`,
`data/mockRepository.ts`, `data/seed.ts`, `state/AppContext.tsx`,
`navigation/routes.ts`, `screens/auth.tsx`, `screens/onboarding.tsx`,
`screens/homeLearn.tsx`, `screens/assessment.tsx`,
`screens/progressProfile.tsx`, `screens/subscription.tsx`,
`screens/shared.tsx`; rujukan konvensi API:
`docs/implementation-pack/14_INTEGRATION_CONTRACTS_EVENTS.md`.
Tidak ada kode mobile yang diubah oleh dokumen ini.
