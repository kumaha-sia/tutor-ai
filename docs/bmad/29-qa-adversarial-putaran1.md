# 29 — QA adversarial putaran 1 LERIVO (24 Des 2026, sore–petang WIB)

Peran: BMad QA adversarial. Arahan Juragan: masih banyak bug — temukan
semua yang tersisa, dibuktikan di VM ini saja. **Tidak deploy InstaBox,
tidak mengubah kode aplikasi.** Keluaran hanya laporan ini, screenshot
di `apps/mobile/docs/screenshots/qa29/` (260 capture layar + 74 capture
alur + contact sheet, ±172 MB biner lokal), skrip tes di `/tmp/qa29-*.py|mjs|sh`.

Acuan tidak-diulang: doc 25 (design 74), 26 (fungsional 29), 27 (kode
48), 28 (perbaikan + sisa jujur). Temuan di bawah adalah yang **masih
terbukti sesudah doc 28**, termasuk regresi/kambuh yang ditandai.

## Ringkasan hitungan

| Kategori | Kritis | Tinggi | Sedang | Rendah | Total |
|---|---|---|---|---|---|
| Bug nyata (fungsional/API/state) | 1 | 6 | 14 | 9 | 30 |
| Design jelek (visual, di luar bug) | 0 | 3 | 8 | 6 | 17 |
| **Total temuan** | **1** | **9** | **22** | **15** | **47** |

Satu kritisnya bukan kosmetik: menekan Start pada lesson terkunci
**menjatuhkan seluruh app** ke error boundary (Q29-K1). Di bawahnya,
pola terbesar adalah **state/copy karangan yang masih tampil di mode
API nyata** (6/10 menit onboarding, level C1 klaim sendiri, "All
courses", "Assessments Unlimited") dan **footer/nav yang masih memotong
konten di tengah kartu** di banyak layar 390.

## Metode & batas jujur

- Stack VM segar (perintah persis di §Stack): PostgreSQL 17 portable
  port 55450, backend Go hasil build working tree saat ini port 18190
  (migrasi+seed, admin bootstrap QA), export web API-mode port 18191
  (`EXPO_PUBLIC_API_URL=http://127.0.0.1:18190/v1`), export web
  demo-mode port 18192 untuk 64 layar katalog A1–G13 + LegalDoc
  (65 rute) × {390×844, 1440×900} × {light, dark} = 260 capture +
  metrik DOM (overflow/console/body). Semua contact sheet 390-light
  A–G dilihat sungguhan; dark C dan 1440 C dilihat; sisanya metrik +
  sampel.
- Alur ujung-ke-ujung API-mode di Chromium/Playwright (fake mic,
  Asia/Jakarta, id-ID): deep-link tanpa login (9 hash), onboarding
  7 langkah + refresh di plan + register (kosong/mismatch/refresh/
  double-click), home, lesson 5 soal + refresh di step 4 + back/forward,
  katalog search (kosong/XSS/food), course detail + lesson terkunci,
  vocabulary→pronunciation, tutor home/setup/text (consent→503→pesan
  3000 kata), voice consent→503, assessment placement (refresh, jawab
  3, matching, attempt kedaluwarsa), plans/compare/checkout/usage/
  subscription, profil/edit nama 300 char, appearance dark + resize
  1440/320, notifikasi mark-all, privacy/export dialog + resize modal,
  help search kosong, progress/history/milestones, offline di tengah
  alur + reload offline, login salah + Enter, writing deep-link,
  pronunciation ketik salah/benar, sign-out screen, forgot/reset.
- Probe API adversarial (Python stdlib, ±120 request): register
  duplikat/nama 5000/XSS/emoji/password lemah, login salah/unknown/
  SQLi/JSON rusak/trailing, token sampah, lesson terkunci start/
  complete, farming complete 4× + paralel 10× + lulus 6×, prefs sampah
  nested, onboarding klaim C2 + sampah, PATCH profil, assessment
  start/abandon/restart/submit paralel 5×/cooldown, consent versi
  palsu, ekspor password salah/paralel 4×/download 2×/token salah,
  support/report spam+huge, admin sebagai user, admin cost=0/model
  jahat, IDOR conversation, pagination limit negatif/abc, refresh
  reuse, forgot/reset/verify kode salah, change-password salah 8×,
  delete password salah + hapus nyata + register ulang, bookmark/
  writing-draft lesson terkunci, step 9999/-1, brute login 35×.
- Kasus tepi yang **tidak** terbukti tuntas (jujur): quota voice habis
  di UI (provider mati 503 duluan; quota API terbukti di usage),
  double-click Finish lesson persis (tombol disabled sampai terjawab;
  farming API paralel terbukti tertutup), token kedaluwarsa alami 15
  menit (yang terbukti: refresh-reuse → notice "Session ended"),
  API mati persis di tengah submit (offline terbukti di navigasi),
  animasi hidup (screenshot statis), perangkat fisik/iOS.
- Insiden lingkungan: `/tmp` VM penuh (512 MB) lalu terhapus di tengah
  audit dan semua proses stack sempat mati; stack dibangun ulang dari
  `~/workspace/tools/qa29-run` dan alur diulang dari login segar.
  Bukan temuan produk, dicatat supaya bukti tidak disalahbaca.

## Regresi doc 28: yang terbukti bekerja (jangan dirusak)

- Kunci lesson server: `POST /me/lessons/l-a1-food/start` **403
  LESSON_LOCKED** (tapi UI-nya crash — Q29-K1).
- Anti-farming: 4× complete gagal `durationSeconds=86400` →
  `minutesToday=5, sessionsThisWeek=1`; paralel 10× sama; lulus 6× →
  XP 20+5+0+0+0+0, menit tetap 5.
- Refresh onboarding: jawaban plan (C1/20 min/goal/interests) utuh
  sesudah reload + banner "Your plan was restored".
- Refresh lesson: step 4 + 3 jawaban pulih, banner "Answers restored".
- Refresh assessment: soal + timer server (11:58→11:54) + banner
  "Assessment restored" pulih.
- Deep-link tanpa login: semua hash main → Welcome; LessonComplete
  palsu `xpEarned=9999` tidak tampil.
- Ekspor: paralel 4× → 1×202 + 3×429; download kedua **410 GONE**;
  token salah 404; password salah 401.
- Consent versi palsu 422; admin cost=0 422; model `../evil` 422;
  IDOR conversation 404 baca/tulis/end; pagination limit -5/abc 400;
  refresh-reuse mencabut family + UI notice "Session ended";
  brute login 35× → 429 mulai ke-11; hapus akun nyata (login sesudahnya
  401); assessment submit paralel 5× → 1×200 + 4×409; cooldown 409.
- Dark C7 "New word" terbaca; Home Quick Practice utuh; Plans API
  jujur "Checkout is not available yet" harga $4.99/$39.99 benar;
  260 capture demo: nol overflow horizontal, nol console/page error.

---

## Bug nyata

### Q29-K1. KRITIS — Start lesson terkunci menjatuhkan seluruh app

- Layar/alur: Course Detail / deep-link → LessonOverview lesson
  terkunci → Start lesson.
- Reproduksi: login user baru → `#/main/learn/CourseDetail?courseId=english-a1-foundations`
  → tap "Food and drink" (lesson ke-6, terkunci) → overview tampil
  **tanpa status kunci**, tombol "Start lesson" aktif → tap.
- Aktual: server 403 `LESSON_LOCKED` (benar), tapi klien navigasi ke
  LessonContent lalu crash: error boundary layar penuh "The app hit an
  error while starting… Cannot read properties of undefined (reading
  'vocabularyId')" + stack JS mentah ke pengguna. Hash diganti ke
  TutorHome pun error boundary tetap menempel; hanya "Try again"/
  reload yang memulihkan.
- Seharusnya: overview menampilkan terkunci + prasyarat; Start tidak
  ditawarkan; kalaupun 403, toast/banner jujur di overview, app hidup.
- Bukti: `qa29/flows/29-locked-tap.png`, `32-locked-start.png`.
  Ini regresi sisi UI doc 26 K1: kunci server beres, pintu UI-nya
  sekarang lebih buruk (crash, bukan bypass).

### Q29-T1. TINGGI — Copy karangan di onboarding & notifikasi mode API

- Reproduksi: onboarding user baru sampai langkah Notifications.
- Aktual: kartu "Your daily goal is close — **6 of 10 minutes done**.
  One short lesson finishes today." padahal akun belum ada, menit 0,
  target dipilih 20. Sesudah register, notifikasi Welcome: "Finish
  onboarding and take your first lesson" padahal onboarding selesai.
  Home Achievements menampilkan badge 500 XP/1.000 XP/Five lessons/
  Seven-day streak seolah deretan pencapaian untuk user 10 XP.
- Seharusnya: angka dari state nyata atau tidak ditampilkan.
- Bukti: `qa29/flows/13-onb-next.png`, `62-notif.png`, `20-home.png`.

### Q29-T2. TINGGI — Level klaim sendiri C1, misi & tutor tetap A1

- Reproduksi: onboarding pilih Advanced → register.
- Aktual: plan preview C1, Home "LEVEL C1", Assessment "Currently
  estimated C1", profil "Est. C1" — hanya dari self-estimate. Tapi
  misi hari ini A1 "Saying hello", Word of Day B1 "although", setup
  tutor default difficulty **A1** (mengabaikan level), pronunciation
  A2. API: `PUT /me/onboarding selfLevel=C2` → `estimatedLevel=C1`
  sebelum placement apa pun (sesudah placement memang tidak menimpa —
  terbukti Pre-A1 tetap).
- Seharusnya: self-estimate dilabeli provisional di semua tempat dan
  rekomendasi/tutor mengikuti level itu, atau level tidak naik
  sebelum placement.
- Bukti: `qa29/flows/11-onb-plan.png`, `20-home.png`, `34-setup.png`.

### Q29-T3. TINGGI — Attempt assessment kedaluwarsa hilang diam-diam

- Reproduksi: mulai placement, jawab 3, tinggalkan sampai deadline
  12 menit lewat, kembali ke `#/main/progress/AssessmentQuestion?typeId=placement`.
- Aktual: "No assessment in progress" generik, tanpa notice attempt
  kedaluwarsa, tanpa hasil/skor parsial, tanpa penjelasan cooldown.
  Di soal matching, tombol Next tidak bisa diklik dan tidak ada
  petunjuk apa yang kurang (matching belum lengkap) — timer terus
  jalan selama pengguna menebak.
- Seharusnya: notice kedaluwarsa + jalan keluar jelas; Next disabled
  dengan alasan terlihat.
- Bukti: `qa29/flows/44-assess-refresh.png`, `50-assess-matching.png`.

### Q29-T4. TINGGI — Nama 300 karakter menghancurkan layout Edit Profile

- Reproduksi: Edit profile → isi Full name 300×"X" → Save.
- Aktual: server menolak benar (400 "Name is too long"), tapi sebelum/
  sesudahnya kartu avatar mengembang memenuhi layar dengan nama
  membungkus ±25 baris, form terdorong keluar layar, hanya Save +
  bottom nav terlihat. Error "Name is too long" menempel di bawah
  field Email, bukan Name.
- Seharusnya: nama di header kartu terpotong ellipsis/maxLength di
  input; error di field yang benar.
- Bukti: `qa29/flows/58-edit-long.png`.

### Q29-T5. TINGGI — Pesan tutor gagal: label "Not sent" hilang lagi (kambuh doc 26 S3 sebagian)

- Reproduksi: Text chat → kirim pesan (consent → 503, bubble "Not
  sent — tap to retry") → kirim pesan kedua 3000 kata.
- Aktual: banner 503 yang jujur diganti "Text is required, max 2000
  characters" dan bubble pertama **kehilangan label Not sent**,
  terlihat terkirim padahal tidak. Regenerate sebelum ada pesan kini
  benar ("Send a message first"), Report tetap sekali tap tanpa
  konfirmasi/alasan → toast "Response reported for review".
- Seharusnya: state gagal per bubble persisten; error validasi tidak
  menimpa error provider pesan lain.
- Bukti: `qa29/flows/82-text-sent.png`, `83-text-consent.png`.

### Q29-T6. TINGGI — WritingLesson untuk lesson non-writing: banner 404 + prompt salah

- Reproduksi: `#/main/learn/WritingLesson?lessonId=l-a1-introduce`
  (lesson Speaking).
- Aktual: layar Writing tampil dengan prompt objective lesson
  ("Say where you are from…", 70–100 words) + banner error "Writing
  check — Draft could not be loaded: That could not be found" karena
  `GET /me/writing-drafts/l-a1-introduce` 404. Lesson writing asli
  tidak ada di katalog API (6 lesson MCQ), jadi satu-satunya jalan ke
  layar ini adalah deep-link yang rusak.
- Seharusnya: rute writing hanya untuk lesson writing; draft kosong
  bukan error.
- Bukti: log E2E5 `WRITING l-a1-introduce`; `qa29/screens/C11-*`.

### Sedang (bug)

- **Q29-S1. Overview lesson terkunci tanpa status kunci** (pintu ke
  K1): Course Detail semua lesson ikon sama, overview "Ready when you
  are", vocabulary preview tidak relevan (polite/suggest untuk Food
  and drink). Bukti `28-course.png`, `29-locked-tap.png`.
- **Q29-S2. Klaim plans melebihi isi**: hero "All courses / All types"
  + benefit "All courses" padahal katalog 1 kursus A1; "Cancel any
  time" di kartu Premium padahal checkout belum ada; Usage
  "Assessments Unlimited ∞" padahal cooldown 14 hari. Bukti
  `51-plans-api.png`, `55-usage.png`.
- **Q29-S3. Restore purchase & Change plan di Subscription** tampil
  sebagai menu aktif untuk user Free tanpa checkout/IAP; kliknya
  tidak membuktikan apa-apa. Bukti `56-submanage.png`.
- **Q29-S4. Appearance kontradiksi**: subtitle "Applies immediately",
  toast "Applied immediately", tapi teks bawah "Preference saves to
  your account and **applies on restart**"; preview hardcoded badge
  "B1" + misi kopi untuk semua user. Bukti `59-dark.png`.
- **Q29-S5. Banner restored tidak pernah pergi**: "Answers restored —
  4 saved answers" dan "Assessment restored" menempel di setiap step
  berikutnya, memakan ruang soal. Bukti `23-lesson-refresh.png`.
- **Q29-S6. Register refresh menghilangkan nama/email** (password wajar
  hilang): onboarding pulih, form tidak. Bukti `16-reg-refresh.png`.
- **Q29-S7. Offline reload = halaman error browser mentah** (tidak ada
  service worker/shell cache); offline navigasi dalam app sudah benar
  ada banner "Connection problem", tapi Home offline menampilkan
  misi generik "Start learning" + Word of Day "—" + error card —
  tiga state sekaligus. Bukti `71-offline.png`, `72-offline-reload.png`.
- **Q29-S8. Hash bogus tidak dinormalkan**: `#/bogus/route` menampilkan
  Welcome tapi URL tetap bogus; refresh/share link itu membingungkan.
  Bukti `02-deeplink--bogus-route.png`.
- **Q29-S9. API: bookmark & writing-draft lesson terkunci diterima**
  (200) walau start/complete 403 — state terkunci bocor lewat pintu
  samping. Probe API putaran 3.
- **Q29-S10. API: locale sampah diterima** (`PATCH /me locale=xx-YY`
  200), nama `<img onerror>` disimpan, `avatarInitials="<S"`.
  Render RN aman sebagai teks, tapi data kotor masuk permanen.
- **Q29-S11. API: support/report tanpa idempotency** — 3× POST sama
  = 3 baris; change-password salah 8× tanpa 429 (login brute sudah
  429). Probe API putaran 3 + final.
- **Q29-S12. Sesi selalu bernama "LERIVO mobile"** walau dari web,
  tanpa platform; daftar sesi tanpa revoke-all (kambuh doc 26 S5
  sebagian). Probe API: `GET /auth/sessions`.
- **Q29-S13. Subscription Free punya periode karangan**:
  `periodStart 2026-12-01, periodEnd 2027-01-01`, Usage "Resets
  1 Jan 2027" untuk semua — tanggal reset bukan dari akun.
- **Q29-S14. Conversation `durationMinutes: 0`** walau setup 5 menit;
  lesson start `state:"sedang"`, onboarding `onboardingStatus:"selesai"`,
  `experience` tertimpa selfLevel ("C2") — bahasa/field bocor ke API.

### Rendah (bug/copy)

- **Q29-R1.** "export is one tap" di Privacy padahal password +
  prepare + download; dialognya sendiri bagus. `65-export-dialog.png`.
- **Q29-R2.** Pronunciation ketik masih "Listen and retry" / "Stress
  and word order sound natural" padahal tidak ada audio/suara.
  `84-pron-wrong.png` (kambuh doc 26 R1).
- **Q29-R3.** History "0 sessions logged — look how far you have come"
  + 10 XP onboarding tidak tercatat di history; Progress radar 0
  semua + "0-day streak" untuk user baru yang aktif hari ini.
- **Q29-R4.** Inbox (2)→(0) sebenarnya unread; badge Profile 2 dan
  Progress streak mudah disangka notifikasi (kambuh sebagian).
- **Q29-R5.** "1 goal(s) selected", "Question 1 / question · answered"
  di overview, "0 of 5 days" grafik mingguan 5 hari bukan 7.
- **Q29-R6.** Checkout planId salah (`pro-annual` dari demo seed) →
  "Plan not found. Try again" — Try again tidak akan pernah berhasil.
- **Q29-R7.** VerifyEmail demo menampilkan kode 118922 di layar; di
  API-mode kode tidak tampil (benar), tapi copy "We sent a 6-digit
  code" tetap dipakai saat email mati di beberapa jalur.
- **Q29-R8.** Ekspor bundle user baru hanya 1.616 byte, `expiresAt`
  7 hari — klaim "everything" belum dibuktikan isinya di UI.
- **Q29-R9.** Console error untuk setiap 4xx yang diharapkan
  (401/403/503) masih muncul (kambuh doc 26 R9).

---

## Design jelek (visual, bukan bug fungsional)

Standar: playful premium violet–coral, 3D Leri, tidak flat/dempet,
label seperlunya, teks tidak terpotong. Yang sudah bagus dan jangan
dirusak: palet konsisten, Leri 3D menyatu, bottom nav pill + orb
Speak tanpa label, dark tidak menyilaukan, nol overflow horizontal
di 260 capture.

### Tinggi (design)

- **Q29-DT1. Footer sticky + bottom nav masih memotong konten di
  tengah kartu/kalimat di 390** — pola doc 25 S2 belum selesai:
  A2 kartu "A smarter way…" terpotong, A7 "First steps" terpotong,
  C3 kursus pertama baru mengintip di bawah hero+chip, C10 artikel
  terpotong tengah kalimat, D1 Interview Practice terpotong, D2
  "Free-flow" terpotong footer, D7 "Useful vocabulary" terpotong,
  G1 Achievements terpotong nav, G4 Coming up, G5 Subscription,
  G7 Correction style, G8 Palette, G9 Text preview, G12 FAQ ketiga.
  Scroll boleh, potongan tengah kartu terbaca rusak.
  Bukti: contact sheet 390-light A–G.
- **Q29-DT2. Desktop 1440 bukan layout desktop**: panel marketing
  yang sama ("Speak English with confidence" + Leri + 3 bullet)
  diulang di **setiap** layar di kiri, kolom app ±560px di kanan-
  tengah, bottom nav mungil melayang. Lebih baik dari kolom polos
  doc 25, tapi repetitif dan membuang ±55% lebar. Bukti
  `contact-1440-light-C.png`, `60-dark-1440.png`.
- **Q29-DT3. Momen voice tanpa Leri**: D4/D6/D9/A9 orb abstrak
  tinggi-hollow menggantikan maskot di momen paling emosional;
  D3 TextConversation separuh tengah kosong melompong, chip saran
  terpotong kanan. Bukti contact 390-light D.

### Sedang (design)

- **Q29-DS1.** C2 Path sparse: separuh bawah kosong, hanya 3 node,
  label menempel garis. **DS2.** C11 Writing editor kecil, "Get
  feedback" di atas Submit yang pucat. **DS3.** D10 radio circle
  kosong masih ada di daftar error (kambuh doc 25 D10). **DS4.** D7
  toast hijau menimpa teks "…certification" di atas; E5 confetti
  menimpa "Level" jadi "L␣vel". **DS5.** F2 tabel compare kata patah
  "Placemen/t" (demo) — API compare sudah bersih, demo belum.
  **DS6.** F7 angka quota ditampilkan dua kali per kartu (6 left +
  6 + bar). **DS7.** G2 angka sama tiga kali (62/100 + ring +
  statistik), grafik hollow. **DS8.** Hero gradien + eyebrow label
  berlebihan masih formula di layar utilitas (Session, Privacy,
  Subscription, Preferences); B6 SocialSignIn masih layar
  "not available" separuh kosong walau jujur.

### Rendah (design)

- **Q29-DR1.** A1 Splash separuh bawah kosong, spinner tidak optical
  center. **DR2.** G10 judul "Notification/s" patah dua baris.
  **DR3.** D8 Restart/Exit layout janggal (Exit teks melayang).
  **DR4.** Pose Leri berulang konteks longgar (travel untuk
  Preferences/Catalog, kopi untuk Appearance preview). **DR5.**
  Tombol Previous/disabled sangat pucat terbaca mati. **DR6.** Demo
  seed harga $59.99 + pajak $6.00 + invoice `inv-my1e3g11` — design
  review menyesatkan dibanding harga terkunci $39.99 (API benar).

## Batas jujur yang memang belum dibangun (bukan temuan baru)

Key Gemini belum masuk (voice/text/writing 503 jujur, kuota tidak
terpotong — terbukti), email produksi belum ada (forgot jujur jalur
operator), pembayaran/IAP belum ada (checkout jujur tidak tersedia),
Azure pronunciation/Cartesia/push/social/LiveKit/OpenAI fallback
belum terhubung, konten starter 1 kursus A1 6 lesson MCQ, legal
draft, iOS audio native belum ada, APK v6 belum dibangun, CI GitHub
belum terbukti. UI di sekitarnya yang menyesatkan sudah dihitung
sebagai temuan di atas (T1, S2, R2), sisanya bukan temuan baru.

## Prioritas perbaikan

1. **Q29-K1 + S1**: status kunci di course/overview + jangan navigasi
   ke player saat 403; error boundary jangan menampilkan stack mentah.
2. **T1 + T2**: cabut copy/angka karangan mode API; level provisional
   konsisten + tutor/misi mengikuti level.
3. **T3**: notice attempt kedaluwarsa + alasan Next disabled di matching.
4. **DT1**: padding bawah scroll = footer+nav di semua layar 390,
   verifikasi 14 layar terpotong di atas.
5. **T4 + T5 + T6**: maxLength/ellipsis nama, state bubble tutor
   persisten, rute writing hanya lesson writing.
6. S2–S14 sebagai batch kejujuran copy/API; DT2 layout desktop nyata
   atau panel marketing hanya di auth; DS/DR polish.

## Stack (perintah persis menjalankan ulang di VM)

Stack audit ini **sudah dibersihkan**: API 18190, web 18191, demo
18192, PostgreSQL 55450 semua berhenti, port bersih terverifikasi.
Data + biner + log tertinggal di `~/workspace/tools/qa29-run/`
(di luar repo). Menjalankan ulang dari nol:

```bash
R=~/workspace/tools/qa29-run
mkdir -p $R/pgdata $R/pgsock
ln -sfn ~/workspace/tools/postgres $R/postgres
chmod o+x ~ ~/workspace ~/workspace/tools   # postgres jalan sebagai nobody
chown -R nobody:nogroup $R/pgdata $R/pgsock; touch $R/pg.log; chown nobody:nogroup $R/pg.log
su nobody -s /bin/bash -c "$R/postgres/bin/initdb -D $R/pgdata -U postgres --auth=trust"
su nobody -s /bin/bash -c "$R/postgres/bin/pg_ctl -D $R/pgdata -l $R/pg.log -o '-p 55450 -k $R/pgsock -h 127.0.0.1 -c fsync=off -c full_page_writes=off' start"
cat > $R/env.sh <<EOF
export DATABASE_URL=postgres://postgres@127.0.0.1:55450/postgres?sslmode=disable
export APP_ENV=dev
export ADDR=127.0.0.1:18190
export ENCRYPTION_MASTER_KEY=$(python3 -c "import base64,os;print(base64.b64encode(os.urandom(32)).decode())")
export JWT_PRIVATE_KEY=$(python3 -c "import base64,os;print(base64.b64encode(os.urandom(32)).decode())")
export BOOTSTRAP_ADMIN_EMAIL=admin@qa29.local
export BOOTSTRAP_ADMIN_PASSWORD=Qa29Admin!234
EOF
source $R/env.sh
export PATH="$HOME/workspace/tools/go/bin:$PATH"
cd ~/workspace/tutor-ai/services/api
go build -o $R/lerivo-api ./cmd/api && go build -o $R/lerivo-seed ./cmd/seed
$R/lerivo-api migrate && $R/lerivo-seed
nohup $R/lerivo-api >$R/api.log 2>&1 & echo $! > $R/api.pid
curl -s http://127.0.0.1:18190/v1/health   # {"status":"ok"}
cd ~/workspace/tutor-ai/apps/mobile
EXPO_PUBLIC_API_URL=http://127.0.0.1:18190/v1 npx expo export --platform web --output-dir $R/web --clear
EXPO_PUBLIC_DEMO_MODE=1 EXPO_PUBLIC_API_URL=http://127.0.0.1:18190/v1 npx expo export --platform web --output-dir $R/web-demo --clear
nohup python3 $R/serve.py $R/web 18191 >$R/web.log 2>&1 & echo $! > $R/web.pid
nohup python3 $R/serve.py $R/web-demo 18192 >$R/web-demo.log 2>&1 & echo $! > $R/web-demo.pid
# serve.py: ThreadingHTTPServer + Cache-Control no-store (isi di qa29-run/serve.py)
# berhenti: kill $(cat $R/api.pid $R/web.pid $R/web-demo.pid);
# su nobody -s /bin/bash -c "$R/postgres/bin/pg_ctl -D $R/pgdata stop"
```

Catatan: `DATABASE_URL` memakai database `postgres` karena portable
PostgreSQL ini hanya membawa `initdb/pg_ctl/postgres` (tanpa
`createdb/psql`); migrasi+seed jalan normal di situ. Jangan pakai
`/tmp` untuk data stack — tmpfs VM hanya 512 MB dan terhapus di
tengah audit ini.
