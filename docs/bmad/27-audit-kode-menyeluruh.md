# 27 — Audit Kode Menyeluruh LERIVO (Backend Go + Mobile)

**Tanggal:** 24 Desember 2026 · **Peran:** BMad architect/code auditor · **Sifat:** AUDIT SAJA — tidak ada kode yang diubah, tidak commit/push.
**Cakupan:** `services/api` (Go: `cmd/*`, `internal/httpapi`, `internal/platform`, `internal/store`, `internal/voiceprovider`, `migrations`, `openapi`) + `apps/mobile/src` (+ `App.tsx`, `app.json`, `package.json`) pada HEAD `47579d3`.
**Metode:** baca kode per domain, cross-check endpoint mobile↔backend (script ekstraksi route vs panggilan `apiRequest/apiList`), grep placeholder/stub/mock, hitung kontras WCAG dari token, jalankan test/typecheck/vet/coverage.

## 0. Hasil eksekusi verifikasi

| Pemeriksaan | Hasil |
|---|---|
| `go vet ./...` | ✅ bersih |
| `go test ./... -count=1` | ✅ lolos — **tetapi 26 dari 32 test `internal/httpapi` SKIP** (butuh `TEST_DATABASE_URL`), selesai 0,011 dtk |
| Coverage | `httpapi` **3,1%**, `platform` 68,2%, `voiceprovider` 75,2%, `store`+`cmd/*`+`fakegemini` **0%** |
| `tsc --noEmit` (mobile, strict) | ✅ bersih |
| Unit mobile | ✅ 29/29 (voice 11, startup 5, errors 9, hash 4) |
| CI di repo | ❌ tidak ada `.github/workflows` sama sekali |
| Endpoint mobile → backend | ✅ **tidak ada 404 tersisa**: 94 route backend; semua ±68 panggilan unik mobile punya pasangan method+path yang benar |
| Placeholder grep | Tidak ada TODO/FIXME/ComingSoon liar; mock/seed terisolasi di `EXPO_PUBLIC_DEMO_MODE` (tapi ikut ter-bundle, lihat M-14) |

**Total temuan: 48** — 🔴 Critical 3 · 🟠 High 12 · 🟡 Medium 20 · ⚪ Low 13.

---

## 1. 🔴 Critical (3)

### C-1. Banjir audio voice = biaya provider tanpa pagar (cost-fence bypass)
`voice_stream.go:175` read-limit 64 KiB/frame, tapi **tidak ada batas laju/byte audio per detik** di `voice_stream.go:359-367`: setiap frame biner diteruskan apa adanya ke provider (`provider.SendAudio`). Klien jahat bisa mengirim frame 64 KiB secepat jaringan (≈2 detik audio per frame) selama reservasi 60–900 dtk → berjam-jam audio ditagih provider, sementara settle/quota/budget hanya dihitung dari **durasi dinding** (`elapsedUsed`, `voice_stream.go:462-471`) dan estimasi `reserve × costPerMinute/60` (`voice.go:398`). Pagar budget harian tidak pernah melihat biaya sebenarnya. Ini lubang biaya terbesar di sistem.
**Perbaikan:** token-bucket byte/detik di server (16 kHz PCM16 = 32.000 B/dtk; izinkan burst kecil), putus/tolak frame berlebih; catat byte terkirim sebagai bukti.

### C-2. Text tutor: 1 reservasi budget bisa jadi 6 panggilan provider, output tak dibatasi, cost boleh 0
- `generateText` retry 3× pada 429/5xx (`text_tutor.go:213-238`), lalu `generateJSON` repair-retry memanggil lagi (`text_tutor.go:281-292`) → **maks 6 panggilan berbayar** untuk 1× `reserveTextBudget` + 1 hitungan quota.
- Tidak ada `maxOutputTokens` di `generationConfig` (`text_tutor.go:209`) → biaya output per panggilan tak terbatas, estimasi `costPerRequest` tidak mengikat apa pun.
- Admin boleh set `costPerMinuteMicroUsd = 0` (`admin.go:109-114` hanya menolak negatif; CHECK DB `>= 0` di `0001_init.sql:164`) → reservasi 0, pagar budget lolos selamanya untuk voice maupun text.
**Perbaikan:** hitung retry ke budget/quota (atau matikan retry 5xx setelah provider mungkin menagih), set `maxOutputTokens`, tolak cost=0 untuk provider enabled.

### C-3. Hapus akun menutup sesi voice (settle 0) SEBELUM verifikasi password
`privacy.go:340-346`: `deleteMe` mencari sesi voice aktif, `killSession`, lalu `closeVoiceSession(..., used=0)` — **sebelum** `verifyPasswordOrReauth` di `privacy.go:353`. Pemegang access-token curian (tanpa password) bisa membunuh sesi voice korban kapan saja, dan sesi yang sedang streaming di-settle **0 detik** (menit gratis + transcript/XP hilang) walau penghapusan akhirnya ditolak. Urutan otorisasi terbalik.
**Perbaikan:** verifikasi password/reauth dulu, baru sentuh sesi; settle dari durasi terukur, bukan 0.

---

## 2. 🟠 High (12)

### H-1. Reservasi generik: budget 0 = tak terbatas + settle klaim klien + heartbeat abadi
`quota.go:401`: `if p.budget == 0 || ...` memperlakukan budget 0 sebagai **unlimited** — berlawanan dengan jalur voice (`voice.go:394` menolak `budget <= 0`) dan text (`text_tutor.go:81`). Capability `pronunciation_assessment`/`tts_material` bisa direservasi siapa pun, di-heartbeat selamanya (`quota.go:462-523`, tidak ada batas durasi total), lalu di-settle `usedSeconds: 0` klaim klien (`quota.go:525-572`). Hari ini belum ada provider di belakangnya, jadi dampaknya quota-lock + budget-bypass laten begitu Azure/Cartesia disambungkan.
### H-2. Quota text harian bisa dilewati paralel (check-then-record race)
`checkAIConsentAndQuota` menghitung `ai_usage_events` (`text_tutor.go:164-181`), tapi event baru ditulis **setelah** panggilan provider di fase 3 (`text_tutor.go:806`, `:1031`), tanpa lock baris user. 20 request paralel (batas rate-limit/menit) semuanya lolos cek quota free 30/hari sebelum satu pun tercatat. Budget fence tetap memegang (row-lock), quota per-user tidak.
### H-3. Reservasi budget text bocor permanen (tidak ada reaper)
Reservasi di-commit di fase 1 (`text_tutor.go:117-120`); settle di fase 3. Crash/restart, gagal `Begin` fase 3, atau insert pesan gagal karena race idempotency (`text_messages_idem` unik, `0007:32`) → rollback ikut membatalkan settle → `reserved_micro_usd` **tidak pernah dilepas**. Settle juga menghitung ulang tanggal (`text_tutor.go:131`): reservasi sebelum tengah malam UTC, settle sesudahnya → reserved hari lama bocor, spent masuk hari baru. Tidak ada reaper untuk text (reaper hanya voice, `voice.go:711`). Lama-lama budget harian habis oleh reservasi hantu.
### H-4. Bypass Pro di text conversation lewat scenario saja
`createConversation` mengecek `pro_only` hanya bila `setup.ModeID != ""` (`text_tutor.go:449-470`); bila hanya `scenarioId` dikirim, mode diturunkan dari scenario (`:485-487`) **tanpa** cek Pro. User free bisa memakai scenario Interview/Workplace. Jalur voice sudah benar (`voice.go:291-298`) — text tertinggal.
### H-5. Assessment: transcript listening bocor, deadline tidak ditegakkan, abandon/replay bebas
- `publicQuestion` mengirim `transcript` sebelum submit (`assessment_independent.go:77-79`) — soal listening terjawab dari payload, bukan dari audio (audio memang belum ada; UI melabelinya, tapi sebagai *assessment* ini membatalkan pengukuran listening).
- `saveAssessmentAnswer`/`submitAssessmentAttempt` tidak menolak lewat deadline; hanya flag `submittedLate` (`:301-359`, `:567`) — skor/XP/level penuh tetap diberikan.
- Abandon lalu mulai lagi tanpa cooldown (cooldown hanya dari submitted, `:215-233`); replay idempotency mengembalikan soal attempt yang sudah submitted/abandoned (`:198-209`) setelah review membuka kunci jawaban. Soal & urutan opsi selalu sama.
### H-6. Rate-limit rapuh: IP di belakang proxy + map tak terbatas + endpoint password tanpa limit
- `clientIP` hanya `RemoteAddr` (`server.go:401-406`), mengabaikan `X-Forwarded-For`. Di belakang proxy InstaBox semua user berbagi satu IP → limit auth 30/menit jadi **global** (DoS antar-user / lockout massal).
- `rateLimiter.hits` tidak pernah menghapus key (`server.go:409-430`) → pertumbuhan memori tanpa batas dari key email/IP/user.
- `changePassword` (`auth_recovery.go:360`), verifikasi password di export/delete (`verifyPasswordOrReauth`, `:469`) **tanpa rate-limit** — brute-force password saat ini oleh pemegang token hanya diperlambat Argon2.
### H-7. Outbox email: kirim ganda, retry selamanya, memblokir request
`processOutbox` (`auth_recovery.go:485-541`) tanpa claim/lock baris → proses background (30 dtk) + panggilan sinkron di register/forgot/resend bisa mengirim email yang sama dua kali. Query mengambil `status IN ('queued','failed')` (`:490`) sehingga baris `failed` (attempts ≥5, atau payload tak terbaca) **di-retry selamanya** tiap 30 dtk. Panggilan sinkron di handler register (`auth.go:193`) bisa memblokir respons sampai 20 email × deadline SMTP 20 dtk.
### H-8. Kebocoran antar-akun di mobile: timer prefs/draft menyeberang sesi
`pendingPrefs` di-flush paksa setelah sign-in (`AppContext.tsx:340` `flushPrefs(true)`) dan tidak dibersihkan saat sign-out; timer draft tulisan (`AppContext.tsx:752-760`) juga tidak dibatalkan. Preferensi/consent/draft user A yang tertunda bisa tersimpan ke akun user B yang login berikutnya di perangkat sama.
### H-9. Tes integrasi praktis tidak pernah jalan; tidak ada CI
26/32 test httpapi SKIP tanpa `TEST_DATABASE_URL` (`api_test.go:57`), coverage httpapi 3,1%, `store`/`cmd` 0%, tidak ada workflow CI. Klaim "QA 111 cek" bergantung pada stack manual; regresi auth/quota/voice tidak akan tertangkap otomatis. Test OpenAPI hanya cek substring 19 path (`api_test.go:590-611`) sehingga drift lolos (M-20).
### H-10. Bundle ekspor data: plaintext abadi, token di query, isi tidak lengkap
Bundle JSON lengkap disimpan plaintext di `export_requests.bundle` dan **tidak pernah dihapus** setelah download/kedaluwarsa (`privacy.go:274-320` hanya menandai `download_used_at`). Token download di query string (`api.ts:321-324`) rawan masuk log proxy. Isi bundle mengklaim "everything" (`privacy.go:22`) tapi tidak memuat `content_reports`, `ai_usage_events`, jawaban assessment per soal. Cek 1×/hari tanpa lock → paralel bisa membuat banyak ekspor.
### H-11. Voice connect mengabaikan perubahan konfigurasi setelah create
Di `voice_stream.go:225-245` connect hanya mengambil key+cost; tidak mengecek `enabled`, budget tersisa, atau model masih valid. Admin men-disable provider (selama masih ada provider enabled lain, kill-switch tidak jalan) / budget habis / key dirotasi dalam jendela token 60 dtk → sesi tetap dibuka. `costPerMinute` diambil segar saat connect, bertentangan dengan komentar "rate copied when session ran" (`quota.go:163-166`) — tarif bisa berubah di tengah jalan.
### H-12. Farming XP & menit: ulang lesson + durasi klaim klien
Lulus ulang lesson memberi +5 XP tanpa batas harian (`lesson_progress.go:286-293`, attempt baru tiap kali, idempotency-key baru). `durationSeconds` klaim klien sampai 86.400 diterima sebagai menit belajar/streak/milestone (`:124`, `:330-334`); lesson non-MCQ mencatat activity berulang dengan ref idem baru (`:213-216`). Progress/gamifikasi bisa digelembungkan script sederhana.

---

## 3. 🟡 Medium (20)

- **M-1 Pagination cursor membuang 1 item:** pola `limit+1` lalu `next = last` (item ekstra) di courses (`catalog.go:94-100`), audit-log (`admin.go:455-466`), quota-ledger (`quota.go:674-680`) → item ke-(limit+1) tidak pernah muncul di halaman berikutnya. Lessons mengurutkan `sort_order,slug` tapi cursor hanya `slug >` (`catalog.go:185-214`) → skip/duplikat. Banyak list lain diam-diam `LIMIT 100` + `nextCursor: null` (vocabulary, notifications, history, saved, results, support) → data >100 hilang tanpa sinyal; `apiList` mobile berhenti di 20 halaman diam-diam (`httpClient.ts:246-260`).
- **M-2 Query berat/N+1:** `listConversations` memuat 50 percakapan × ≤500 pesan + 50 voice × ≤200 segmen setiap bootstrap (`bootstrap.go:435-562`, `text_tutor.go:329`); `getProgress` memuat **seluruh** activity events + assessment seumur akun (`progress.go:129-183`); `listCourses` query bersarang di dalam rows terbuka (`catalog.go:64-92`) — menahan koneksi pool, rawan exhaust saat konkuren. `completeLesson` di mobile memicu fetchBootstrap penuh ±12 endpoint (`AppContext.tsx:506-508`).
- **M-3 Consent & preferensi privasi tidak ditegakkan:** `policyVersion` dari klien diterima apa adanya dan tidak pernah dicocokkan dengan versi berlaku (`voice.go:67-93`; cek hanya `granted`). Preferensi `recordingRetention`, `analyticsConsent`, `marketingConsent` disimpan tapi tidak ada penegakan/retensi di server; `audioSpeed` tidak dipakai di mana pun. Toggle adalah janji yang belum ditepati.
- **M-4 Level bisa diset sendiri:** PUT onboarding menimpa `estimated_level` dari `selfLevel` setiap kali (`profile.go:242-244`), termasuk setelah placement — user bisa mengklaim C2 dan menggeser rekomendasi/prompt tutor.
- **M-5 Validasi preferensi bolong:** `validatePreferences` (`bootstrap.go:83-127`) tidak memvalidasi tipe/nilai `textScale`, `audioSpeed`, `topics`, `reminderTime`, dan boolean-boolean; nilai sampah tersimpan dan mengalir ke UI (mis. textScale string → NaN).
- **M-6 Konfigurasi provider admin longgar:** tanpa reauth/step-up untuk ganti API key/grant plan; model text bebas disisipkan ke URL tanpa escape (`text_tutor.go:212`) dan tanpa validasi pola seperti voice; model/voice kosong dan cost 0 diterima (lihat C-2); `grantPlan` mengabaikan error notify (`admin.go:385`); `EnsureAdmin` diam-diam tidak mempromosikan user yang sudah ada sebagai learner (`store.go:380-385`).
- **M-7 Auth hardening:** `cachedDummy` global tanpa sinkronisasi = data race (`auth.go:247-254`); `avatarInitials` memotong byte pertama (`auth.go:97`) → inisial non-ASCII rusak; role di JWT basi sampai refresh (demote admin tidak langsung berlaku; `auth` hanya cek sesi, `server.go:350-369`); error DB di auth disamarkan jadi 401; `decode` tidak menolak trailing JSON/Content-Type (`server.go:383-392`); `X-Request-Id` dari klien dipantulkan tanpa batas (`server.go:336-346`).
- **M-8 Server/transport:** tidak ada graceful shutdown, `ReadTimeout/WriteTimeout/IdleTimeout` (hanya ReadHeader 5 dtk, `cmd/api/main.go:48-53`), tidak ada security header (HSTS/nosniff/frame) dari API; health publik mem-ping DB; `streamUrl` percaya `Host` + `X-Forwarded-Proto` (`voice.go:491-495`); CORS produksi bergantung penuh env — lupa set = web mati, salah set = origin asing lolos.
- **M-9 Migrasi & seed:** runner tanpa advisory lock (dua instance migrate bersamaan bisa balapan, `store.go:58-117`); `migrate down` tanpa guard produksi; seed bootstrap admin tanpa cek panjang password (`cmd/seed/main.go:36-42`); kode auth adminctl memakai modulo bias (`store.go:416`) dan TTL string interval.
- **M-10 Quota/webhook sisa:** `expireStale` hanya menutup satu reservasi (`quota.go:200-228`); `closeReservationCost` tidak memeriksa RowsAffected update — jalur tanpa lock bisa menggandakan mutasi `provider_daily_spend` (`quota.go:176-197`, ledger terlindungi idempotency, spend tidak); webhook tidak memvalidasi `providerKey` cocok dengan reservasi (`quota.go:575-649`); heartbeat generik tanpa batas total (H-1).
- **M-11 Text conversation:** `setup.style/accent/voice` teks bebas tanpa batas panjang disisipkan ke system prompt (`text_tutor.go:734-745`) = prompt-injection permukaan sendiri; `getConversation` untuk voice selalu `status:"ended"` walau reserved/active (`:586-590`); transkrip/pesan terpotong diam-diam di 500; regenerate tidak punya idempotency pada pesan tutor.
- **M-12 Metrik menyesatkan:** menit dibulatkan ke atas per event (1 dtk = 1 menit, `progress.go:151-155`); `tutorMinutesUsed` sebenarnya jumlah pesan (`progress.go:487-488`); history onboarding ditempel di akhir tanpa urut & dilabeli `lesson` (`bootstrap.go:395-418`); `wordsLearned` = jumlah saved, bukan learned.
- **M-13 Render mobile:** satu context global — setiap patch (termasuk toast/draft per ketikan) me-render ulang semua consumer (`AppContext.tsx:433-852`); tidak ada `FlatList` sama sekali (semua list `.map` di ScrollView); `useAsync` tanpa cache/dedupe sehingga katalog/plans di-fetch berulang antar layar.
- **M-14 Bundle:** JS web satu chunk **1,1 MB** tanpa code-splitting; seluruh layar demo + seed + mock ikut ter-bundle di build produksi (hanya digerbang runtime `DEMO_MODE`); assets 11 MB (brand board/reference tak terpakai ikut repo); font ganda — `assets/fonts/*.ttf` di-embed via plugin **dan** `@expo-google-fonts` dimuat runtime (dist-web memuat keduanya, ±1,7 MB font Inter saja); `dist/` 203 MB tertinggal di workspace.
- **M-15 Aksesibilitas:** kontras light `textTertiary` 2,42:1 di canvas / 2,55:1 di putih (dipakai caption & placeholder), putih di coral 3,29:1, putih di gold 2,03:1, success/warning di putih ±3,3:1 — di bawah WCAG AA 4,5:1 untuk teks kecil. Target sentuh <44: Chip & SectionHeader action 38–42 (`ui.tsx:565`, `:950-970`), Button small 42 (`ui.tsx:585`), clear-search 36×44 (`ui.tsx:936`). `fontSize` inline menimpa `textScale` AppText (`ui.tsx:340-343` style diterapkan terakhir) dan label tombol/chip memakai `Text` mentah tanpa skala; error Field tidak terasosiasi ke input (tidak ada `accessibilityHint`/live-region), toast tanpa pengumuman screen-reader.
- **M-16 i18n setengah:** hanya 12 string diterjemahkan (`i18n/strings.ts`), memilih Bahasa Indonesia mengubah tab tapi 95% UI tetap Inggris; `Accept-Language: id` di-hardcode di httpClient (`httpClient.ts:101`) apa pun bahasa pilihan; pesan error server campur ID/EN.
- **M-17 Placeholder/janji yang masih terbuka (terlabel jujur, tapi belum fitur):** tidak ada audio lesson/TTS (`SamplePlayer` hanya transkrip, `ui.tsx:1844-1878`) sehingga listening lesson & assessment tidak benar-benar listening; pronunciation = ketik + word-match lokal dengan copy "sound natural" (`tutor.tsx:1730-1736`); checkout/IAP, social sign-in, push notification, email produksi, Azure pronunciation, Cartesia, OpenAI fallback — semua belum terhubung. Demo voice results memakai skor karangan terlabel demo (90/94/88, `tutor.tsx:773`; pronunciation 92 tetap, `:858`) — aman selama DEMO_MODE tidak bocor ke build rilis.
- **M-18 httpClient:** refresh token web di `localStorage` (XSS-exposed, terlabel di `tokenStore.ts`); GET retry juga untuk 503 ber-envelope (provider-not-configured ikut di-retry 2×, `httpClient.ts:73-80`); fallback idempotency-key `Math.random` (`:60-64`); tidak ada pembatalan request saat layar unmount.
- **M-19 Voice client:** tidak memeriksa `ws.bufferedAmount` → antrean uplink tumbuh tanpa batas di jaringan lambat (`voiceLive.ts:541-547`); mute tidak menghentikan jam sesi (by design, tapi copy harus jelas); iOS tidak didukung sama sekali (tanpa modul native) — separuh pasar mobile tanpa fitur inti.
- **M-20 OpenAPI drift:** 82 path untuk 94 route; kunci `/v1/me` duplikat di YAML; route bootstrap (vocabulary/{id}, notifications read/read-all, bookmarks PUT/DELETE, saved-vocabulary PUT/DELETE, consents GET, dll.) tidak terdokumentasi; tidak ada skema respons yang mengikat kontrak mobile.

## 4. ⚪ Low (13)

- **L-1** Pesan error server campur bahasa ("khusus admin" `server.go:374`, "quota voice periode ini habis") — bergantung filter errorCopy mobile agar tidak bocor ke UI Inggris.
- **L-2** Banyak handler list tidak mengecek `rows.Err()` (vocabulary, notifications, consents, sessions, dll.); ±176 error diabaikan dengan `_ =` di httpapi — kegagalan parsial tampil sebagai data kosong.
- **L-3** Validasi panjang memakai byte, bukan karakter (`len(req.Text) > 2000`, `text_tutor.go:620`) — teks Indonesia beraksen/emoji kena batas lebih cepat dari copy "2000 characters".
- **L-4** `pagination` diam-diam memakai default untuk limit invalid; cursor waktu invalid di audit/quota → error cast DB → 500, bukan 400.
- **L-5** Rubric assessment bisa digame (30 kata + 2 linking word = poin penuh, `assessment_independent.go:391-418`); urutan soal/opsi tetap.
- **L-6** `priceLabel` selalu `$` mengabaikan kolom currency (`progress.go:417`); nama `tutorMinutes*` warisan menyesatkan (M-12).
- **L-7** Nama user, deviceName, goals/interests per-item tanpa batas panjang (hanya body 1 MB).
- **L-8** Report/support tanpa idempotency (support ber-rate-limit, report tidak) → duplikat/spam inbox admin; `listSupportMessages` cap 100 tanpa pagination.
- **L-9** Mobile: key array index untuk transkrip, `uid()`/`today()` UTC (history demo bisa beda hari lokal), `Math.random` untuk id.
- **L-10** Teks mikro: label BottomNav 9–10,5px (`BottomNav.tsx:99,245,260`), badge 10px — di bawah keterbacaan nyaman, apalagi dengan textScale yang tidak menjangkaunya.
- **L-11** `maybeDailyReminder` adalah GET berside-effect dengan race duplikat dan cek "goal belum tercapai" sebenarnya hanya "belum aktif hari ini" (`bootstrap.go:565-609`).
- **L-12** Kebersihan repo: `dist/` 203 MB, `.test-out/`, screenshot QA tak ter-track; tidak ada eslint/prettier; script test mobile tidak punya agregat `test`.
- **L-13** `getConsents`/beberapa handler menulis respons setelah error parsial; `writeJSON` mengabaikan error encode; `health` tidak membedakan liveness/readiness.

## 5. Yang sudah kuat (jangan dirusak saat memperbaiki)

- Auth: Argon2id, JWT EdDSA 15 mnt, refresh rotation + reuse-detection mencabut family (`auth.go:262-346`), dummy-verify anti-enumerasi, kode 6-digit HMAC + attempt-limit + burn (`auth_recovery.go:100-131`), reset mencabut semua sesi.
- Quota voice live: reservasi atomik ber-lock, settle server-measured, token stream single-use atomik (`voice_stream.go:155-167`), kill-switch admin, reaper orphan, provider key terenkripsi AES-GCM write-only dan tidak pernah ke mobile.
- Idempotency luas (voice create, lesson complete, assessment submit, conversation create, ledger) dengan unique index DB sebagai penopang.
- Kejujuran produk: demo terisolasi flag eksplisit, 503 jujur saat provider/email belum dikonfigurasi, tidak ada seed fallback diam-diam, skor demo terlabel.
- Endpoint mobile↔backend sudah sinkron (tidak ada 404 kelas bootstrap lagi); tsc strict bersih; unit mobile nyata untuk audio/startup/error/hash.

## 6. Urutan perbaikan yang disarankan

1. **Pagar biaya dulu:** C-1 (rate-limit byte audio), C-2 (retry/output/cost=0), H-1, H-3 (reaper reservasi text), H-11.
2. **Keamanan akun:** C-3, H-6 (IP proxy + limit password + bersihkan map), H-8, H-10 (purge bundle ekspor).
3. **Integritas belajar:** H-4, H-5, H-12, M-4.
4. **Fondasi:** H-9 (TEST_DATABASE_URL di CI + workflow), M-20 (OpenAPI dari route), M-1 (pagination).
5. **Pengalaman:** M-2/M-13/M-14 (payload & bundle), M-15 (kontras/target), M-3/M-17 (tepati atau cabut janji preferensi/fitur).

*Audit ini tidak mengubah kode. Semua temuan berdasar pembacaan statis + eksekusi test di atas; temuan konkurensi (H-2, H-3, H-7, M-10) disimpulkan dari urutan transaksi/lock di kode, bukan reproduksi beban — verifikasi beban disarankan sebelum/sesudah perbaikan.*
