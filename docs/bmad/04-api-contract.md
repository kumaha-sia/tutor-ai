# 04 — Kontrak API LERIVO `/v1` (BMad Architect)

Pasangan `docs/bmad/03-architecture.md`. Kontrak ini dirancang agar
implementasi HTTP dari `LerivoRepository` (`apps/mobile/src/data/repository.ts`)
dan aksi `AppContext` bisa menggantikan mock **tanpa mengubah layar**,
kecuali deviasi yang dinyatakan eksplisit di §9. Bentuk JSON memakai
camelCase dan nama field persis tipe di `apps/mobile/src/domain/types.ts`.
`openapi/openapi.yaml` di `services/api/` nanti adalah versi mesin dari
dokumen ini; bila keduanya berbeda, dokumen ini yang dibetulkan dulu.
Catatan: `docs/bmad/05-mobile-contract-map.md` memetakan layar ke
kebutuhan data dan memakai beberapa penamaan path awal yang berbeda
(mis. `/me/bootstrap`, `/me/assessment-attempts`); untuk penamaan
endpoint, dokumen 04 ini adalah kontrak kanonisnya dan peta 05
menyesuaikan saat integrasi.

## 1. Konvensi umum

| Hal | Aturan |
|---|---|
| Base | `https://<host>/v1`; semua path di bawah relatif terhadap `/v1` |
| Format | JSON UTF-8, field camelCase persis tipe mobile |
| Auth | `Authorization: Bearer <accessToken>` kecuali endpoint bertanda publik |
| Request id | Klien boleh mengirim `X-Request-Id`; server selalu mengembalikan `X-Request-Id` dan menyertakannya di error |
| Idempotency | `Idempotency-Key: <uuid>` **wajib** pada POST pembuat sesi voice, attempt assessment, verifikasi pembelian, dan pembuatan percakapan; dianjurkan pada POST mutasi lain |
| Pagination | Cursor: `?cursor=<opaque>&limit=<1..100, default 20>`; respons daftar `{ "items": [...], "nextCursor": string\|null }` |
| Waktu | ISO-8601 UTC (`2026-12-23T16:00:00Z`); tanggal saja `YYYY-MM-DD` untuk field tanggal mobile (`joinedAt`, `resetDate`, `date` history) |
| Uang | `amountMinor` integer + `currency`; `priceLabel` string tampilan dari server (terlokalisasi via `Accept-Language`) |
| Bahasa | `Accept-Language: id\|en` memengaruhi label tampilan server (plan benefits/limits, pesan error); isi konten belajar tetap bahasa kontennya |
| Cache konten | GET konten published mengembalikan `ETag`; klien boleh `If-None-Match` → `304` |
| Rate limit | Respons `429` + header `Retry-After`; endpoint auth dan AI/voice dibatasi per IP dan per akun |
| Versi | Breaking change = `/v2`; penambahan field opsional bukan breaking. Klien mengabaikan field tak dikenal |

Respons sukses: body adalah resource itu sendiri (objek tipe mobile),
atau `{items, nextCursor}` untuk daftar. Tidak ada envelope `data`
tambahan, supaya repository HTTP tinggal mengembalikan body apa adanya.

### 1.1 Format error

Selalu bentuk yang sama (selaras base knowledge `code/message/details/request_id`,
di-camelCase-kan mengikuti tipe mobile `RepositoryError`):

```json
{
  "error": {
    "code": "QUOTA_EXHAUSTED",
    "message": "Your voice minutes for this period are used up.",
    "details": { "feature": "voice_seconds", "resetDate": "2027-01-01" },
    "requestId": "req_01JXYZ..."
  }
}
```

`message` aman ditampilkan ke pengguna (terlokalisasi), `code` stabil
untuk logika klien, `details` opsional dan terstruktur, tidak pernah
berisi stack trace/SQL/rahasia.

### 1.2 Katalog kode error

| HTTP | Code | Kapan |
|---|---|---|
| 400 | `VALIDATION_ERROR` | field tidak valid; `details.fields` memetakan field→pesan |
| 401 | `UNAUTHENTICATED` | token tidak ada/kedaluwarsa |
| 401 | `INVALID_CREDENTIALS` | login gagal (tidak membedakan sebab) |
| 401 | `TOKEN_REUSE_DETECTED` | refresh token lama dipakai ulang; family dicabut |
| 403 | `FORBIDDEN` | role tidak cukup (admin) |
| 403 | `EMAIL_NOT_VERIFIED` | fitur mensyaratkan email terverifikasi |
| 403 | `CONSENT_REQUIRED` | sesi voice tanpa consent perekaman aktif |
| 403 | `PRO_REQUIRED` | konten/fitur `proOnly` untuk pengguna Free |
| 403 | `QUOTA_EXHAUSTED` | quota fitur habis; `details` berisi `feature`, `resetDate` |
| 404 | `NOT_FOUND` | tidak ada, atau milik pengguna lain |
| 409 | `CONFLICT` | konflik state umum (mis. idempotency key payload beda) |
| 409 | `SESSION_ALREADY_ACTIVE` | sesi voice lain masih aktif untuk pengguna ini |
| 409 | `RETAKE_NOT_ALLOWED` | cooldown assessment; `details.availableAt` |
| 410 | `SESSION_EXPIRED` | heartbeat/end untuk sesi voice yang sudah berakhir/kedaluwarsa |
| 422 | `UNPROCESSABLE` | valid secara bentuk, tidak bisa diproses (mis. receipt tidak valid) |
| 429 | `RATE_LIMITED` | + `Retry-After` |
| 502 | `PROVIDER_ERROR` | provider AI/voice gagal; aman dicoba lagi |
| 503 | `PROVIDER_BUDGET_EXHAUSTED` | pagar biaya harian tercapai dan tidak ada fallback |
| 503 | `SERVICE_UNAVAILABLE` | pemeliharaan/kill switch kemampuan |

Kode mock yang sudah dikenal mobile (`NOT_FOUND`, `NETWORK_OFFLINE`)
tetap: `NETWORK_OFFLINE` dihasilkan klien saat tidak ada jaringan,
tidak pernah dikirim server.

## 2. Tipe bersama

Enum persis tipe mobile: `CefrLevel` (`Pre-A1|A1|A2|B1|B2|C1|C2`),
`SkillKey` (`speaking|listening|reading|writing|vocabulary|grammar|pronunciation`),
`LessonKind`, `LessonBlock.kind`, `QuestionKind`, `AssessmentTypeId`
(`placement|skill-check|lesson-quiz|periodic-review`), `PathNodeState`
(`completed|in-progress|available|locked|review`). ID konten adalah
slug string (`c-everyday`, `l-daily-1`, `v-confident`, `s-role-cafe`);
ID data pengguna adalah UUID string. Keduanya `string` di mobile,
sesuai tipe yang ada.

## 3. Auth & akun (layar B1–B7, A2)

| Method & path | Auth | Keterangan |
|---|---|---|
| `POST /auth/register` | publik | `{name, email, password}` → `201` sesi (di bawah); kirim kode verifikasi |
| `POST /auth/login` | publik | `{email, password, deviceName?, platform?}` → sesi |
| `POST /auth/social` | publik | `{provider: "google"\|"apple", idToken, deviceName?}` → sesi |
| `POST /auth/refresh` | refresh token di body | `{refreshToken}` → sesi baru (rotasi) |
| `POST /auth/logout` | Bearer | cabut sesi saat ini → `204` |
| `POST /auth/verify-email` | Bearer | `{code}` → `{emailVerified: true}` |
| `POST /auth/verify-email/resend` | Bearer | kirim ulang kode → `202` |
| `POST /auth/forgot-password` | publik | `{email}` → selalu `202` (tidak membocorkan keberadaan akun) |
| `POST /auth/reset-password` | publik | `{token, newPassword}` → `204`, semua sesi dicabut |
| `GET /auth/sessions` | Bearer | daftar device/sesi (B7) |
| `DELETE /auth/sessions/{id}` | Bearer | cabut sesi/device lain → `204` |
| `POST /auth/change-password` | Bearer | `{currentPassword, newPassword}` → sesi lain dicabut |

Respons sesi (register/login/social/refresh):

```json
{
  "accessToken": "eyJhbGciOiJFZERTQSIs...",
  "accessTokenExpiresAt": "2026-12-23T16:15:00Z",
  "refreshToken": "rt_9f2c...",
  "user": {
    "id": "0190c2a1-7f3e-7a1b-9c2d-0123456789ab",
    "name": "Alex Morgan",
    "email": "alex@example.com",
    "avatarInitials": "AM",
    "locale": "id-ID",
    "estimatedLevel": "B1",
    "joinedAt": "2026-11-02"
  },
  "emailVerified": true,
  "onboardingCompleted": true
}
```

`user` adalah `UserProfile` mobile persis. Mobile menyimpan
`refreshToken` di secure storage, `accessToken` di memori/secure
storage, dan memanggil `/auth/refresh` sekali saat `401 UNAUTHENTICATED`
sebelum menyerah (antre request yang menunggu refresh yang sama).

`GET /auth/sessions` → `{items: [{id, name, lastActive, current}]}` —
bentuk `SessionState.devices` mobile; `lastActive` ISO-8601 (mobile
memformat "2 days ago" sendiri; mock yang menulis string bebas diganti).

## 4. Profil, onboarding, preferensi (A3–A9, G5–G11, G13)

| Method & path | Keterangan |
|---|---|
| `GET /me` | `UserProfile` + `emailVerified`, `role` |
| `PATCH /me` | `{name?, locale?}` → `UserProfile` (partial semantics; menutup temuan audit PUT-vs-partial) |
| `GET /me/onboarding` | `OnboardingAnswers` |
| `PUT /me/onboarding` | simpan jawaban onboarding (idempoten, boleh parsial per langkah layar A3–A9); `completed: true` menandai selesai dan menyalin `dailyMinutes` ke `learningPrefs.dailyGoalMinutes` |
| `GET /me/preferences` | `{learning, accessibility, notifications, privacy, themeMode}` — bentuk `LearningPrefs`/`AccessibilityPrefs`/`NotificationPrefs`/`PrivacyPrefs`/`ThemeMode` |
| `PATCH /me/preferences` | patch per bagian, mis. `{"learning": {"dailyGoalMinutes": 15}}`; validasi enum di server |
| `POST /me/consents` | `{kind, granted, policyVersion}` → catat consent (perekaman sebelum voice pertama) |
| `GET /me/consents` | status terkini per kind |
| `POST /me/data-export` | `202 {requestId, status}`; selesai → notifikasi + tautan unduh bertanda tangan |
| `DELETE /me` | `{password, confirm: true}` → `202`; penghapusan async terverifikasi (G13) |
| `POST /me/device-tokens` | `{platform, token}` registrasi push (fase lanjut, kontrak disiapkan) |
| `DELETE /me/device-tokens/{token}` | cabut token push |

Contoh `PUT /me/onboarding`:

```json
{ "goals": ["daily", "work"], "experience": "intermediate",
  "dailyMinutes": 10, "interests": ["Daily life", "Career"],
  "notificationsChoice": "enabled", "microphoneChoice": "allowed",
  "completed": true }
```

Opsi onboarding (goals/experience/interests) adalah konten aplikasi
mobile saat ini; server memvalidasi `goals`/`experience` terhadap
daftar yang dikenal dan menyimpan apa adanya.

## 5. Konten & belajar (C1–C12) — memetakan `LerivoRepository`

| Method & path | Repository / layar | Keterangan |
|---|---|---|
| `GET /courses?level=&skill=` | `listCourses` C3 | `{items: Course[]}`; `lessonIds` terisi urut |
| `GET /courses/{id}` | `getCourse` C4 | `Course` |
| `GET /lessons?courseId=` | `listLessons` | `{items: Lesson[]}` tanpa `blocks` berat? Tidak: bentuk `Lesson` penuh dikembalikan seperti mock, kecuali answer key (§9) |
| `GET /lessons/{id}` | `getLesson` C5–C11 | `Lesson` penuh; `403 PRO_REQUIRED` bila course `proOnly` dan pengguna Free |
| `GET /vocabulary?level=&q=` | `listVocabulary` | `{items: VocabularyItem[]}` |
| `GET /vocabulary/{id}` | `getVocabulary` C7 | `VocabularyItem` |
| `GET /me/path` | C2 LearningPath | node path pengguna: `[{lessonId, courseId, state: PathNodeState, title, kind, level, xpReward}]` — `state` dihitung server dari progres+prasyarat |
| `GET /me/home` | C1 Home | aggregate dashboard: `{user, progress: ProgressState-ringkas, nextLesson, dailyGoal, streakDays, notificationsUnread}` satu panggilan untuk layar Home |
| `POST /me/lessons/{id}/start` | C6 | tandai `in-progress`, kembalikan `{lessonId, step}` |
| `PUT /me/lessons/{id}/step` | C6 | `{step}` — `lessonStep` mobile, agar lanjut di device lain |
| `POST /me/lessons/{id}/complete` | C12 | `{answers?: [{questionId, value}], durationSeconds}` → hasil di bawah; XP dihitung server (penuh pertama kali, seperempat pengulangan — aturan mock dipertahankan server) |
| `PUT /me/saved-vocabulary/{id}` / `DELETE …` | C7 | simpan/hapus kata tersimpan → `204` |
| `GET /me/saved-vocabulary` | G1/G4 | `{items: VocabularyItem[]}` |
| `PUT /me/bookmarks/{lessonId}` / `DELETE …` | C4/C5 | bookmark lesson → `204` |
| `PUT /me/writing-drafts/{lessonId}` | C11 | `{text}` simpan draft; `GET` mengambilnya |

Contoh `GET /lessons/l-daily-1` (dipotong; perhatikan question tanpa
answer key — §9):

```json
{
  "id": "l-daily-1", "courseId": "c-everyday",
  "title": "Introducing yourself with confidence",
  "objective": "Introduce yourself, your work, and one interest in 4–5 natural sentences.",
  "kind": "speaking", "skill": "speaking", "durationMinutes": 8,
  "xpReward": 40, "level": "A2", "vocabularyIds": ["v-confident", "v-polite"],
  "blocks": [
    { "id": "b1", "kind": "explanation", "title": "A simple structure that works",
      "body": "Name → where you are from → what you do → one interest. Short sentences sound confident.",
      "detail": "Example: “Hi, I’m Alex. I’m from Jakarta. I work in design, and I enjoy photography.”" },
    { "id": "b4", "kind": "question", "title": "Check your understanding", "body": "",
      "question": { "id": "q-daily-1", "prompt": "Which opening sounds most natural?",
        "options": ["I am Alex, designer, photography.",
                    "Hi, I’m Alex. I work in design and I enjoy photography.",
                    "Myself Alex. Design work. Photography hobby."] } }
  ]
}
```

`POST /me/lessons/{id}/complete` →

```json
{ "lessonId": "l-daily-1", "firstCompletion": true, "xpEarned": 40,
  "scorePercent": 100,
  "answers": [{ "questionId": "q-daily-1", "correct": true,
                "correctIndex": 1,
                "explanation": "Full sentences with contractions sound natural and confident." }],
  "progress": { "xp": 1280, "streakDays": 12, "minutesToday": 14 } }
```

## 6. Tutor teks, voice, pronunciation (D1–D10)

| Method & path | Keterangan |
|---|---|
| `GET /tutor/modes` | `listTutorModes` D1 → `{items: TutorMode[]}` |
| `GET /tutor/scenarios?modeId=` | `listScenarios` → `{items: Scenario[]}` (tanpa system prompt) |
| `GET /tutor/scenarios/{id}` | `getScenario` D8 |
| `POST /conversations` | mulai percakapan teks `{setup: ConversationSetup}` → `201 Conversation` (pesan pembuka tutor terisi); cek `proOnly` mode + quota `tutor_seconds` |
| `GET /conversations?cursor=` | riwayat percakapan pengguna |
| `GET /conversations/{id}` | `Conversation` + `messages` |
| `POST /conversations/{id}/messages` | `{text}` → `{learnerMessage, tutorReply: {text, correction?, explanation?}}` — `tutorReply` persis `TutorReply` repository; koreksi mengikuti `correction` style setup |
| `POST /conversations/{id}/end` | akhiri, hasilkan `summary`, tulis history/XP → `Conversation` |
| `POST /writing/feedback` | `writingFeedback` C11: `{text, prompt, lessonId?}` → `WritingFeedback` `{summary, strengths, suggestions, wordCount}` |
| `POST /voice/sessions` | buat sesi voice (reserve quota) — detail di bawah |
| `POST /voice/sessions/{id}/heartbeat` | perpanjangan chunk + sinyal cutoff |
| `POST /voice/sessions/{id}/end` | akhiri normal → ringkasan + transkrip |
| `GET /voice/sessions/{id}` | status sesi (polling D6 processing) |
| `GET /voice/sessions/{id}/result` | D7: `{durationSeconds, transcript: ConversationMessage[], summary, feedback, xpEarned, quota}` |
| `GET /pronunciation/phrases` | D9 → `{items: [{id, phrase, focus}]}` (bentuk `pronunciationPhrases` seed) |
| `POST /pronunciation/attempts` | multipart audio + `{phraseId}` → skor Azure terstruktur (di bawah) |
| `POST /reports` | laporkan konten/pesan AI `{targetType, targetId, reason}` → `201` (tombol report di D3) |

### 6.1 Buat sesi voice (reserve)

Request (`Idempotency-Key` wajib; `setup` = `ConversationSetup` mobile):

```json
{ "setup": { "modeId": "roleplay", "scenarioId": "s-role-cafe",
             "difficulty": "A2", "style": "guided", "voice": "default",
             "accent": "American", "correction": "balanced",
             "durationMinutes": 5 } }
```

Respons `201` — mobile tidak tahu provider; hanya transport + token:

```json
{
  "sessionId": "0190c2b0-...",
  "conversationId": "0190c2b0-...",
  "transport": { "kind": "livekit", "url": "wss://voice.lerivo.example",
                 "room": "vs_0190c2b0", "token": "<jwt sesi pendek>",
                 "tokenExpiresAt": "2026-12-23T16:06:00Z" },
  "openingLine": "Good morning! What can I get for you today?",
  "reservedSeconds": 300,
  "quota": { "voiceSecondsRemaining": 300, "resetDate": "2027-01-01" },
  "heartbeatIntervalSeconds": 30,
  "maxDurationSeconds": 600
}
```

Error khas: `403 QUOTA_EXHAUSTED`, `403 CONSENT_REQUIRED`,
`403 PRO_REQUIRED`, `403 EMAIL_NOT_VERIFIED`,
`409 SESSION_ALREADY_ACTIVE`, `503 PROVIDER_BUDGET_EXHAUSTED`.

### 6.2 Heartbeat & cutoff

`POST /voice/sessions/{id}/heartbeat` body kosong (server mengukur
waktu; klaim durasi mobile diabaikan):

```json
{ "elapsedSeconds": 270, "reservedSeconds": 300,
  "quotaSecondsRemaining": 30, "action": "wrap_up",
  "transportToken": "<token diperbarui bila perlu>" }
```

`action`: `continue` | `wrap_up` (≤60 detik quota/durasi tersisa —
tutor menutup percakapan, UI menampilkan hitung mundur) | `stop`
(server sudah/akan memutus sesi di provider; mobile pindah ke D6).
Heartbeat berhenti >90 detik → sesi kedaluwarsa oleh reaper,
heartbeat berikutnya `410 SESSION_EXPIRED`.

### 6.3 Akhiri & hasil

`POST /voice/sessions/{id}/end` → `202 {sessionId, status: "processing"}`
bila transkrip/feedback belum siap, atau langsung hasil D7 bila siap;
mobile polling `GET /voice/sessions/{id}/result` (layar D6→D7):

```json
{ "sessionId": "0190c2b0-...", "durationSeconds": 342,
  "transcript": [
    { "id": "m1", "speaker": "tutor", "text": "Good morning! What can I get for you today?", "at": "2026-12-23T16:00:05Z" },
    { "id": "m2", "speaker": "learner", "text": "Could I have a coffee, please?", "at": "2026-12-23T16:00:20Z" }
  ],
  "summary": "Ordered politely and asked about ingredients.",
  "feedback": { "strengths": ["Polite requests with “Could I have…?”"],
                "priorities": ["Articles: “a coffee” vs “coffee”"] },
  "xpEarned": 25,
  "quota": { "voiceSecondsRemaining": 258, "resetDate": "2027-01-01" } }
```

### 6.4 Pronunciation

`POST /pronunciation/attempts` multipart: `phraseId`, `audio`
(maks ±30 detik). Respons skor terstruktur Azure (bukan penilaian LLM
dari transkrip):

```json
{ "attemptId": "0190c2c1-...", "phraseId": "p1",
  "overallScore": 82, "accuracyScore": 85, "fluencyScore": 78,
  "prosodyScore": 80, "completenessScore": 100,
  "words": [{ "word": "Could", "accuracyScore": 90, "errorType": "None" }],
  "feedback": "Clear request intonation. Stress “again” a little more." }
```

## 7. Assessment (E1–E6)

| Method & path | Keterangan |
|---|---|
| `GET /assessments/types` | `listAssessmentTypes` E1 → `{items: AssessmentType[]}` + `availableAt` per pengguna (cooldown) |
| `POST /assessments/attempts` | `{typeId}` + `Idempotency-Key` → mulai attempt: set soal dibekukan server, reservasi quota assessment → `{attemptId, typeId, questions: AssessmentQuestion[] (tanpa answer key), timeLimitSeconds}` |
| `PUT /assessments/attempts/{id}/answers/{questionId}` | simpan jawaban berjalan `{value}` (E3/E4 pause-aman) → `{saved: true}` |
| `POST /assessments/attempts/{id}/submit` | nilai semua jawaban → `AssessmentResult` mobile (di bawah); placement/periodic-review memperbarui `estimatedLevel` |
| `GET /assessments/results?cursor=` | riwayat hasil pengguna |
| `GET /assessments/results/{id}` | `AssessmentResult` (E5) |
| `GET /assessments/results/{id}/review` | E6: per soal `{question, yourAnswer, correct, correctIndex?, acceptedAnswers?, explanation, pointsEarned}` — answer key hanya di sini, setelah submit |

Menggantikan `getAssessmentQuestions(typeId)` mock: soal tidak lagi
diambil bebas, melainkan terikat attempt agar penilaian, cooldown
(`409 RETAKE_NOT_ALLOWED`), dan quota tidak bisa dilewati.

```json
{ "id": "0190c2d2-...", "typeId": "placement",
  "completedAt": "2026-12-23T16:20:00Z", "scorePercent": 72,
  "estimatedLevel": "B1",
  "skillScores": { "grammar": 70, "vocabulary": 80, "listening": 65, "reading": 75 },
  "answers": [{ "questionId": "aq1", "value": "1", "correct": true, "pointsEarned": 10 }],
  "strengths": ["Vocabulary range at B1"], "priorities": ["Listening for detail"] }
```

`answers[].value` adalah string seperti tipe mobile (indeks opsi sebagai
string untuk pilihan ganda, teks untuk isian/terbuka); `correct: null`
untuk jawaban terbuka yang dinilai rubrik.

## 8. Progress, subscription, notifikasi, bantuan (F1–F7, G1–G4, G10, G12)

| Method & path | Keterangan |
|---|---|
| `GET /me/progress` | `ProgressState` mobile penuh (xp, gems, streak, menit, `completedLessonIds`, `inProgressLessonId`, `lessonStep`, `skills: SkillProgress[]`) — semua dihitung server |
| `GET /me/skills/{skill}` | G2: `SkillProgress` + bukti terakhir |
| `GET /me/history?cursor=&type=` | G3 → `{items: HistoryEntry[]}` |
| `GET /milestones` | `listMilestones` → `{items: Milestone[]}` |
| `GET /me/milestones` | G4: milestone + `progress`, `achievedAt` |
| `GET /plans` | `listPlans` F1/F2 → `{items: Plan[]}` (publik; harga dari server) |
| `GET /me/subscription` | F5/F7 → `SubscriptionState` mobile |
| `POST /me/subscription/verify` | F3/F4: `{source: "app_store"\|"google_play", receipt, planId}` + `Idempotency-Key` → `SubscriptionState`; verifikasi ke store di server |
| `POST /me/subscription/restore` | `{source, receipt}` → `SubscriptionState` (idempoten) |
| `POST /me/subscription/cancel` | F6: tandai niat batal + `{manageUrl}` ke store; status akhir dari webhook |
| `GET /me/notifications?cursor=` | G10 → `{items: AppNotification[]}` + `unreadCount` |
| `POST /me/notifications/{id}/read` / `POST /me/notifications/read-all` | tandai dibaca → `204` |
| `GET /faqs` | `listFaqs` G12 → `{items: FaqItem[]}` (publik) |
| `GET /legal/{doc}` | `doc=terms\|privacy` → `{version, title, body, updatedAt}` (publik; menggantikan `legalDocs` seed) |

Contoh `GET /plans` (angka strategi terkunci, bukan demo mobile):

```json
{ "items": [
  { "id": "free", "name": "Free", "tagline": "Start learning every day",
    "priceLabel": "$0", "amountMinor": 0, "currency": "USD", "interval": "free",
    "benefits": ["Everyday and Travel courses", "10 AI tutor minutes per month"],
    "limits": [{ "label": "Tutor minutes", "value": "10 / month" }] },
  { "id": "pro-monthly", "name": "Pro Monthly", "tagline": "Full practice, billed monthly",
    "priceLabel": "$4.99", "amountMinor": 499, "currency": "USD", "interval": "month",
    "benefits": ["All courses", "300 AI tutor minutes per month"],
    "limits": [{ "label": "Tutor minutes", "value": "300 / month" }] },
  { "id": "pro-annual", "name": "Pro Annual", "tagline": "Best value, billed yearly",
    "priceLabel": "$39.99", "amountMinor": 3999, "currency": "USD", "interval": "year",
    "recommended": true, "benefits": ["Everything in Pro Monthly"],
    "limits": [{ "label": "Tutor minutes", "value": "300 / month" }] }
] }
```

Contoh `GET /me/subscription` (bentuk `SubscriptionState` persis;
menit adalah `ceil(detik/60)` dari ledger detik):

```json
{ "planId": "free", "status": "free", "renewalDate": null,
  "billingSource": "None (Free plan)",
  "usage": { "tutorMinutesUsed": 7, "tutorMinutesLimit": 10,
             "voiceMinutesUsed": 4, "voiceMinutesLimit": 10,
             "assessmentsUsed": 1, "assessmentsLimit": 3,
             "resetDate": "2027-01-01" },
  "invoices": [] }
```

## 9. Webhook (server-ke-server, bukan mobile)

| Path | Sumber | Aturan |
|---|---|---|
| `POST /webhooks/voice/{providerKey}` | LiveKit/provider voice | verifikasi tanda tangan provider; idempoten via event id; usage → `provider_usage_events` + rekonsiliasi (§8 arsitektur); transkrip akhir → segmen sesi |
| `POST /webhooks/app-store` | App Store Server Notifications V2 | verifikasi JWS; perbarui `subscriptions` |
| `POST /webhooks/google-play` | Play RTDN (Pub/Sub) | verifikasi token; perbarui `subscriptions` |

Webhook tidak memakai Bearer pengguna; autentikasi per provider,
respons `200` cepat setelah tercatat (pemrosesan berat via outbox),
pengiriman ulang aman (idempoten).

## 10. Admin (`/admin/*`, role admin + MFA, semua mutasi teraudit)

| Method & path | Keterangan |
|---|---|
| `GET /admin/dashboard` | pengguna aktif, sesi voice hari ini, biaya provider per kemampuan hari ini vs pagar, error rate |
| `GET /admin/users?q=` / `GET /admin/users/{id}` | support lookup: profil, plan, quota, sesi terakhir (tanpa transkrip kecuali `?include=transcripts&reason=` teraudit) |
| `POST /admin/users/{id}/quota-adjustments` | `{feature, deltaSeconds, reason}` → ledger `adjust` teraudit |
| `POST /admin/users/{id}/grant-plan` | `{planId, until, reason}` → `manual_grant` |
| `GET/POST /admin/content/{kind}` | kind: `courses\|lessons\|vocabulary\|scenarios\|tutor-modes\|phrases\|assessment-questions\|faqs\|legal`; draft baru |
| `GET/PUT /admin/content/{kind}/{slug}` | baca/ubah draft (versi published tidak bisa diubah) |
| `POST /admin/content/{kind}/{slug}/publish` | publish versi baru; `POST …/archive` arsipkan |
| `GET /admin/providers` | konfigurasi per kemampuan: provider, priority, enabled, model, biaya tercatat, pagar harian, belanja hari ini, `apiKeyLast4` |
| `PUT /admin/providers/{capability}/{providerKey}` | ubah priority/enabled/model/biaya/pagar/`onBudgetExceeded` tanpa deploy |
| `PUT /admin/providers/{capability}/{providerKey}/api-key` | tulis API key (write-only, terenkripsi; respons hanya `apiKeyLast4`) |
| `POST /admin/providers/{capability}/{providerKey}/test` | uji koneksi provider dengan key tersimpan → `{ok, latencyMs, error?}` |
| `GET /admin/costs?from=&to=` | biaya per provider/kemampuan/hari, estimasi vs aktual |
| `GET /admin/reports?status=open` / `PATCH /admin/reports/{id}` | triase laporan konten |
| `GET /admin/audit-log?cursor=` | jejak audit admin |

Contoh `GET /admin/providers` (dipotong):

```json
{ "capabilities": [
  { "capability": "realtime_conversation", "providers": [
    { "providerKey": "gemini_live", "priority": 1, "enabled": true,
      "model": "gemini-live", "costPerMinuteMicroUsd": 13000,
      "dailyBudgetMicroUsd": 50000000, "spentTodayMicroUsd": 1234000,
      "onBudgetExceeded": "fallback", "apiKeyLast4": "a1b2" },
    { "providerKey": "openai_realtime_mini", "priority": 2, "enabled": true,
      "model": "gpt-realtime-mini", "costPerMinuteMicroUsd": 35000,
      "dailyBudgetMicroUsd": 20000000, "spentTodayMicroUsd": 0,
      "onBudgetExceeded": "reject", "apiKeyLast4": "c3d4" } ] },
  { "capability": "pronunciation_assessment", "providers": [
    { "providerKey": "azure_pronunciation", "priority": 1, "enabled": true,
      "costPerMinuteMicroUsd": 22000, "dailyBudgetMicroUsd": 10000000,
      "spentTodayMicroUsd": 0, "onBudgetExceeded": "reject",
      "apiKeyLast4": "e5f6" } ] }
] }
```

## 11. Pemetaan ke mobile yang ada

**`LerivoRepository`** → endpoint: `listCourses`→`GET /courses`,
`getCourse`→`GET /courses/{id}`, `listLessons`→`GET /lessons?courseId=`,
`getLesson`→`GET /lessons/{id}`, `listVocabulary`/`getVocabulary`→
`/vocabulary…`, `listTutorModes`→`GET /tutor/modes`,
`listScenarios`/`getScenario`→`/tutor/scenarios…`,
`listAssessmentTypes`→`GET /assessments/types`,
`getAssessmentQuestions`→ diganti alur attempt (§7),
`listPlans`→`GET /plans`, `listMilestones`→`GET /milestones`,
`listFaqs`→`GET /faqs`, `tutorReply`→`POST /conversations/{id}/messages`
(percakapan harus dibuat dulu; repository HTTP menyimpan
`conversationId` aktif), `writingFeedback`→`POST /writing/feedback`,
`setOffline`→ khusus mock, hilang di implementasi HTTP (offline
dideteksi dari kegagalan jaringan → `RepositoryError('NETWORK_OFFLINE')`).

**Aksi `AppContext`** yang menjadi panggilan server: `signIn/signOut/
revokeDevice` (§3), `updateUser`, preferensi/privacy/theme (§4),
`completeLesson/setLessonStep` (§5), `toggleSavedVocabulary/
toggleBookmark` (§5), `addConversation/addHistory/addAssessmentResult`
→ tidak lagi ditulis klien; server menulisnya dan klien membaca ulang
(`GET /me/progress`, `/me/history`, `/assessments/results`),
`setPlan/cancelSubscription/restorePurchase` (§8),
`useTutorMinutes` → dihapus; quota dipotong server (§6–§8 arsitektur),
klien menampilkan `usage` dari server, `markNotificationRead(All)` (§8),
`setWritingDraft` (§5), `reportContent` (§6), `deleteAccountData` (§4).
`addXp/bumpSkill/showToast` tetap urusan tampilan lokal sampai respons
server tiba.

**Layar**: A1–A2 tanpa API (legal dari `GET /legal/*`); A3–A9 §4;
B1–B7 §3; C1 `GET /me/home`; C2 `GET /me/path`; C3–C12 §5;
D1–D10 §6; E1–E6 §7; F1–F7 §8; G1–G4 §8; G5–G13 §4+§8.

## 12. Deviasi dari tipe/mock mobile (wajib diubah saat integrasi)

1. **Answer key tidak dikirim sebelum dijawab.**
   `QuizQuestion.correctIndex/explanation` dan
   `AssessmentQuestion.correctIndex/acceptedAnswers/explanation`
   menjadi opsional di tipe mobile dan tidak hadir di payload soal;
   hadir di respons complete/submit/review. Mock menilai di klien,
   server menilai di server (security gate).
2. **Harga & quota dari server**: seed `$9.99/$59.99` diganti angka
   strategi terkunci $4.99/$39.99 (dikonfirmasi pasca-spike);
   `SubscriptionState.usage` selalu dari ledger server.
3. **`getAssessmentQuestions` menjadi alur attempt** (§7) agar
   cooldown/quota/penilaian tidak bisa dilewati.
4. **`SessionState.devices[].lastActive`** ISO-8601, bukan string bebas
   "2 days ago"; `expiresAt` menjadi `accessTokenExpiresAt` nyata.
5. **Token disimpan di secure storage** mobile (dependensi baru perlu
   dicatat sesuai scope contract), bukan state memori demo.
6. **`HistoryEntry.date`** tetap `YYYY-MM-DD` (tanggal lokal pengguna)
   walau server menyimpan timestamp penuh.

Di luar enam hal itu, bentuk JSON mengikuti tipe mobile apa adanya —
termasuk `Plan.benefits/limits` sebagai string tampilan dari server,
yang berarti lokalisasi label plan adalah tanggung jawab server
(`Accept-Language`), bukan kamus i18n mobile `[ASSUMPTION mengikuti
keputusan bahasa UI #7]`.
