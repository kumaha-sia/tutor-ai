# 47 — Audit Backend + Admin + Keamanan LERIVO (read-only)

Tanggal: 26 Desember 2026. HEAD diaudit: `a58d9d2`.
Area: `services/api` (auth, quota, voice, provider config, admin endpoint
termasuk kurikulum status/validate/import, pembayaran, email SMTP),
`apps/admin` (React+Vite dark premium, clean architecture modular),
keamanan (IDOR, rate limit, secret handling, override `?api=`, CORS, CSP,
token storage, audit log, MFA admin, age gate 16+).
Metode: baca kode + grep sistematis per permukaan (route table, PathValue/
ownership, rate-limit call-site, audit call-site, env/secret, retensi).
Tidak ada kode yang diubah; laporan ini satu-satunya file yang ditulis.
Tidak di-commit.

Verifikasi yang benar-benar dijalankan di VM ini:

- `apps/admin`: `npm test` 11/11 lolos (apiBase produksi/dev + model
  kurikulum), `npm run typecheck` (`tsc --noEmit` strict) lolos.
- `go vet`/`go test` dan probe API lokal **tidak bisa dijalankan**: toolchain
  Go tidak ada di PATH VM ini (`go: command not found`) dan tidak ada
  PostgreSQL lokal yang menjawab di 5432. Jadi temuan backend di bawah
  adalah bukti baca-kode `file:line`, bukan hasil probe runtime; tidak ada
  klaim "terbukti jalan" untuk backend dari audit ini.

## Ringkasan jumlah

| Severity | Jumlah |
|---|---|
| Critical | 0 |
| High | 8 |
| Medium | 17 |
| Low | 8 (sebagian berkelompok) |
| **Total** | **33** |

Tidak ada Critical: tidak ditemukan jalur tanpa autentikasi menuju data
pengguna lain, secret provider, atau admin. Yang High adalah gerbang rilis
(age gate, verifikasi email/abuse, MFA admin, pembayaran) dan dua cacat
logika nyata (replay voice, grant plan) yang bisa dieksploitasi pengguna
biasa/admin yang sah.

## Yang sudah kuat (terverifikasi dari kode, jangan regresi)

- Auth: Argon2id 64MiB/t3/p2 (`platform.go:122-124`), dummy-verify untuk
  email tak dikenal (`auth.go:319-327`), refresh berotasi + reuse detection
  membunuh family+sesi (`auth.go:404-431`), access JWT EdDSA 15 menit dan
  role dibaca ulang dari DB tiap request sehingga demosi admin langsung
  berlaku (`server.go:462-482`), logout/reset/change-password mencabut sesi
  (`auth.go:462`, `auth_recovery.go:340-351,401-411`).
- Kode email/reset: 6 digit CSPRNG, HMAC terikat user+kind, single-use,
  kedaluwarsa 15/30 menit, hangus di 5 percobaan, cooldown + maks 5/hari
  (`auth_recovery.go:34-127`); forgot-password 202 generik anti-enumerasi
  (`auth_recovery.go:231-276`); outbox terenkripsi, klaim atomik
  SKIP LOCKED, payload dihapus setelah terkirim (`auth_recovery.go:500-555`).
- IDOR: permukaan PathValue konsisten user-scoped — attempt, assessment,
  reservasi (`quota.go:526-534` loadOwnReservation), voice session,
  conversation, export, notifikasi, sesi auth, bookmark/draft semua
  memfilter `user_id=claims.Subject` dan mengembalikan 404 untuk milik orang
  lain. Tidak ditemukan IDOR baca/tulis data pengguna lain. Sisa hanya
  oracle keberadaan sepele (Low L6).
- Quota/budget: ledger append-only + reservasi atomik dalam transaksi
  dengan lock baris user/provider/spend (`quota.go:54-61,337-524`), settle
  live hanya dari durasi server, heartbeat/settle klien ditolak untuk sesi
  live (`quota.go:546-552,630-637`), kill switch memutus sesi aktif
  (`admin.go:204-286`, `voice_stream.go:85-97`).
- Voice: stream token 60 detik sekali pakai via subprotocol (bukan query),
  konsumsi atomik, origin dicek (`voice_stream.go:150-240`); bucket audio
  dua arah membatasi byte provider sesuai durasi reservasi
  (`voice_stream.go:106-148,485-503`); provider/model/key tidak pernah
  muncul di respons mobile; revalidasi provider saat connect
  (`voice_stream.go:298-360`).
- Provider config: API key write-only AES-256-GCM, respons hanya masked
  last4, audit tanpa key (`admin.go:289-343`, `platform.go:340-369`);
  provider enabled wajib cost+budget+model positif (`admin.go:176-185` dan
  constraint DB `migrations/0010_audit_fixes.sql:10`); status jujur
  `adapterRegistered/ready` (`admin.go:63-82`).
- Override `?api=` sudah benar-benar mati di produksi: build produksi
  selalu same-origin, override tersimpan dibuang, dev pun hanya localhost
  (`apps/admin/src/infrastructure/api/apiBase.ts:1-75`, `client.ts:24-59`),
  teruji 7 tes. Ini menutup doc 40 #15 / doc 41 Tahap 0 untuk vektor itu.
- CORS exact-match, tanpa credentials, localhost hanya non-produksi
  (`server.go:243-288`); header keamanan API lengkap termasuk CSP
  `default-src 'none'` + HSTS bersyarat proto tepercaya
  (`server.go:300-330`); CSP admin ketat di nginx (`deploy/nginx.conf:50-63`);
  body dibatasi 1MB + unknown field ditolak (`server.go:496-516`).
- Kurikulum: validasi ketat (slug unik, correctIndex wajib, batas ukuran/
  jumlah, unknown field ditolak) dan import satu transaksi idempoten +
  advisory lock + audit + arsip konten basi (`curriculum/curriculum.go:
  206-538`, `curriculum/import.go:124-458`); kunci jawaban tidak pernah
  dikembalikan endpoint admin (`admin_curriculum.go:10-17`).
- Admin UI: clean architecture nyata (domain murni tanpa fetch, hooks per
  fitur, komponen props-only, infrastruktur API per endpoint), tidak ada
  `dangerouslySetInnerHTML`, teks API dirender JSX, token hanya
  sessionStorage, refresh single-flight, non-admin ditolak + sesi dicabut
  (`apps/admin/src/features/auth/useAuth.ts:44-86`), kill switch wajib
  modal konfirmasi, field API key dikosongkan setelah kirim.

## High

### H1. Age gate 16+ belum ada sama sekali di backend
Register hanya menerima name/email/password/device (`auth.go:33-42,211-247`)
dan profil/onboarding tidak punya field umur/tanggal lahir/atestasi
(`profile.go:16-28,55-77`); grep `age|birth|dob` di `services/api` tidak
menemukan gerbang apa pun. Keputusan terkunci segmen 16+ (doc 41 Tahap 3)
belum ditegakkan server: anak di bawah 16 yang mengaku dewasa di UI (atau
memanggil API langsung) mendapat akun + voice AI + transkrip tersimpan.
Ini gerbang legal/store, bukan sekadar UI. Perlu field atestasi umur saat
register yang divalidasi server (dan penolakan jujur sebelum akun dibuat),
diselaraskan dengan legal/retensi.

### H2. Verifikasi email tidak ditegakkan + enumerasi register + tanpa anti-Sybil
`verificationRequired` hanya flag tampilan (`auth.go:171`); tidak ada satu
pun endpoint yang menolak pengguna belum terverifikasi, bahkan saat SMTP
terkonfigurasi. Akibatnya: (a) register dengan email orang lain bisa dipakai
penuh selamanya (voice/text/quota gratis), (b) Sybil tanpa batas praktis —
satu-satunya rem adalah rate limit IP 30/menit (`server.go:621-631`) dan
pagar budget harian provider, jadi penyerang bisa menghabiskan budget
harian/free quota massal dan membuat layanan 503 untuk pengguna asli,
(c) register membocorkan keberadaan email lewat 409 eksplisit
(`auth.go:254-258`, sudah dicatat doc 41 Tahap 3). Sebelum publik: tegakkan
verifikasi untuk fitur berbiaya (voice/text) minimal, anti-enumerasi 409,
dan rem Sybil (CAPTCHA/turnstile atau sejenisnya di register).

### H3. Admin all-powerful tanpa MFA/step-up; token sessionStorage same-origin learner
Role hanya `learner|admin` (`migrations/0001_init.sql:7`,
`server.go:484-492`); tidak ada TOTP/WebAuthn/MFA di backend maupun admin
(grep kosong), dan mutasi paling sensitif — rotasi API key provider
(`admin.go:289`), grant/revoke premium (`admin.go:345,422`), kill switch
(`admin.go:104`), import kurikulum yang langsung publish
(`admin_curriculum.go:102`) — tidak meminta reauth/step-up sama sekali,
padahal mekanisme reauth sudah ada untuk learner
(`auth_recovery.go:420-486`). Token admin (access+refresh) di
sessionStorage (`apps/admin/src/infrastructure/api/client.ts:16-19,61-70`)
dan admin di-serve same-origin dengan aplikasi learner di `/` vs `/admin/`
(`deploy/nginx.conf:1-3,50-76`): XSS di permukaan learner mana pun pada
origin yang sama berada satu langkah dari sesi admin, bertentangan dengan
peringatan README admin sendiri. Refresh juga sliding 30 hari tiap rotasi
(`auth.go:442-445`) tanpa batas absolut/idle timeout di UI, jadi tab admin
yang dibiarkan terbuka hidup tanpa batas. Doc 41 Tahap 10 sudah menaruh
MFA/role/audit append-only di sana; dari sisi keamanan ini harus naik
sebelum admin terekspos publik, minimal step-up reauth untuk
key/grant/kill/import + idle timeout.

### H4. Replay idempotent voice memperpanjang reservasi tanpa batas dan melewati consent/kill-switch
Di `createVoiceSession`, jalur replay Idempotency-Key berjalan **sebelum**
cek consent dan sebelum `expireStale` (`voice.go:284-326` vs consent di
`voice.go:327-336`): selama sesi masih `reserved` dan token belum dipakai,
setiap replay menerbitkan token baru dan menggeser `expires_at` reservasi
+60 detik (`voice.go:296-312`). Satu request per menit (rate limit
10/menit, `voice.go:221`) menahan quota pengguna **dan** reservasi budget
provider selamanya tanpa pernah connect — dan tetap berlaku setelah consent
dicabut atau provider dimatikan admin (revalidasi baru terjadi saat connect,
`voice_stream.go:298-343`, jadi sesi hasil replay yang akhirnya connect
memang tertolak, tapi penahanan budgetnya tidak). Bandingkan reservasi
generik yang punya hard deadline (`quota.go:560-583`). Perlu batas absolut
umur sesi reserved (mis. dari `created_at`) dan cek consent/status provider
juga di jalur replay.

### H5. Grant plan bisa ditumpuk/digandakan; grant 365 hari dari UI memberi quota sebulan
`grantPlan` selalu INSERT entitlement baru + grant detik penuh tanpa
idempotency-key dan tanpa cek entitlement aktif yang sudah ada
(`admin.go:345-420`); klik ganda/retry admin = dua entitlement premium dan
dua kali detik (yang dipakai `ensureEntitlement` adalah yang terbaru,
`quota.go:63-72`, jadi detik entitlement lama terdampar tapi tetap tercatat
dan bisa "hidup lagi" bila yang baru dicabut sebagian — revoke mencabut
semua, `admin.go:440-445`). `until` juga tanpa batas atas (tahun 9999 sah,
`admin.go:357-361`) dan reason tanpa batas panjang. Lebih konkret: UI admin
menawarkan grant 365 hari (`UsersPage.tsx:168`) tetapi `grantPremium` tidak
mengirim planId sehingga backend memakai default `premium` **monthly**
(`useUsers.ts:78-80`, `admin.go:354-356`, plan `store.go:217`): pengguna
premium setahun hanya menerima 18.000 detik sekali di awal, quota habis di
bulan pertama, dan `resetDate` menunjuk akhir tahun (`quota.go:39-49` hanya
mengoreksi interval `year`). Perlu: idempotency/cek tumpang-tindih di
server, batas `until`, dan pemetaan durasi UI ke plan yang benar
(365 hari → `premium-annual`).

### H6. Pembayaran belum ada; harga masih USD dan status langganan menyiratkan auto-renew
Tidak ada checkout/gateway/webhook pembayaran/IAP di `services/api` maupun
`apps/admin` (grep `checkout|gateway|midtrans|xendit|qris|stripe` kosong
selain kata "checkout" di skenario hotel). Satu-satunya jalan premium
adalah grant manual admin. Plan masih $4.99/$39.99
(`store.go:217-218`, `migrations/0009_privacy_subscription.sql:16-19`),
belum Rp49 ribu/bulan sesuai keputusan doc 41 Tahap 7. Sementara itu
`getSubscription` mengembalikan `renewalDate` untuk grant manual yang belum
cancel (`progress.go:563-566`) seolah akan memperpanjang otomatis, dan
`invoices` selalu `[]` (`progress.go:609`). Jujur untuk sekarang (source
dilabeli "Manual grant", `progress.go:524-538`), tapi ini blocker rilis
berbayar: gateway lokal + webhook bertanda tangan + aktivasi/perpanjangan/
gagal-bayar/refund/rekonsiliasi belum dimulai sama sekali.

### H7. Pagar biaya provider adalah estimasi admin, bukan biaya token nyata; adapter lain belum ada
Settle voice menghitung `durasi × costPerMinute` konfigurasi admin
(`voice.go:831-837`, `quota.go:221-232`), text menghitung flat per request
(`text_tutor.go:161-179`); token usage nyata disimpan tapi tidak dipakai
untuk biaya (`voice_stream.go:615-646`, kolom `cost_estimated=true`
`migrations/0002_voice_live.sql:38-41`). Bila tarif konfigurasi meleset dari
tarif Gemini sebenarnya (audio keluar mahal), tagihan nyata bisa melewati
`daily_budget` yang dikira pagar keras. Ini persis pekerjaan doc 41
Tahap 2 (ukur biaya per menit dari token) yang belum dilakukan. Terkait:
hanya adapter Gemini Live yang terdaftar (`server.go:60`); OpenAI Realtime
mini, Azure Pronunciation, Cartesia TTS belum dibangun (dilabeli jujur di
admin), tetapi baris seed-nya `enabled=true` secara default
(`store.go:232-240` tanpa kolom enabled; default DB true
`migrations/0001_init.sql:162`) dengan budget terpasang — lihat M16 untuk
akibatnya di reservasi generik. Text generation juga menganggap provider
apa pun di capability itu adalah Gemini: key baris mana pun dikirim ke
endpoint Gemini dengan model terinterpolasi URL (`text_tutor.go:75-159,
395`), jadi menambah baris provider text non-Gemini akan salah kirim key.

### H8. `ARGON_FAST=1` diterima di produksi; `APP_ENV` bukan persis "production" = mode dev diam-diam
`platform.go:135-137` melemahkan Argon2 ke 8MiB/t1/p1 tanpa cek lingkungan —
variabel test yang bocor ke produksi menurunkan biaya cracking semua
password baru tanpa peringatan. Lebih luas: `prod := c.Env == "production"`
(`platform.go:138`), jadi typo seperti `APP_ENV=prod` membuat server jalan
dengan JWT/encryption key ephemeral bila env kosong, override
`GEMINI_API_KEY`/URL provider dari env diterima (`platform.go:194-198`),
dan CORS localhost diizinkan (`server.go:278-288`) — fail-open, bukan
fail-closed. Produksi juga menerima `WEBHOOK_SECRET` sepanjang apa pun asal
bukan `dev-only` (`platform.go:175-180`) dan DATABASE_URL `sslmode=prefer`
(kompromi compose internal, `deploy/docker-compose.yml:38-41`). Perlu
allowlist nilai APP_ENV + tolak ARGON_FAST di produksi + panjang minimum
secret.

## Medium

### M1. Rate limit bolong dan bucket auth bersama bisa dipakai mengunci korban
Limiter in-memory per instance (`server.go:562-607`) hanya dipasang di
auth, voice-create/stream, text/writing, dan beberapa aksi sensitif.
Tidak ada limiter global, dan mutasi admin, webhook voice, download
export, pembuatan conversation/consent/bookmark/draft/assessment, serta
endpoint publik plans/faqs/legal/health tidak dibatasi sama sekali.
Bucket auth dipakai bersama register+login+forgot+reset+refresh:
30/menit/IP dan 10/menit/email (`server.go:621-631`) — penyerang dapat
menghabiskan jatah email korban lewat forgot/register sehingga login korban
kena 429, dan NAT/kampus berbagi 30/menit untuk semua. `Retry-After`
selalu 60 walau jendela sebenarnya berbeda. Multi-instance melipatgandakan
semua batas (doc 41 Tahap 1 sudah mencatat).

### M2. Audit log belum append-only/tamper-evident dan cakupannya tidak selengkap klaim UI
Tabel `audit_log` polos tanpa trigger/revoke/hash-chain
(`migrations/0001_init.sql:184-189`); siapa pun dengan akses DB (atau bug
SQLi di masa depan) bisa mengubah/menghapus riwayat tanpa jejak. Baris
tidak memuat IP, user-agent, atau request-id (`server.go:632-640`), login
admin (sukses/gagal), pembacaan users/support/audit oleh admin, dan
create-admin/promosi tidak diaudit (call-site audit hanya mutasi provider/
entitlement/kurikulum + beberapa aksi learner). Audit validate kurikulum
best-effort: gagal insert hanya di-log dan request tetap sukses
(`admin_curriculum.go:63-81`). UI mengklaim "Semua mutasi admin tercatat"
(`AuditPage.tsx:11`) — untuk mutasi yang ada memang benar, tapi pembacaan
data pribadi pengguna oleh admin tidak tercatat sama sekali. Setelah
penghapusan akun, `actor_id`/`target` lama tetap memuat UUID pengguna
(audit tidak ikut terhapus), jadi tombstone "tanpa PII" (`privacy.go:
458-470`) hanya benar untuk baris tombstone-nya sendiri.

### M3. Import kurikulum langsung publish: tanpa review, expected-hash, rollback, atau konfirmasi UI
Satu klik Import di admin (tanpa modal konfirmasi, bandingkan kill switch)
langsung menerbitkan file ke katalog learner dan mengarsipkan konten yang
hilang (`LevelCard.tsx:145-158`, `curriculum/import.go:326-421`). Tidak ada
workflow Draft→Review→Approved, role Author/Reviewer/Publisher, versi
konten, atau rollback (import menimpa version=1 dan menghapus
exercise/block basi, `import.go:238-297`) — sesuai antrean doc 41 Tahap 4
yang belum dikerjakan. Request import juga tidak membawa hash yang sudah
divalidasi admin, jadi file yang berubah di disk antara Validate dan
Import terimpor tanpa admin melihatnya (TOCTOU; hash hanya dilaporkan
sesudahnya). Status membocorkan path absolut direktori server ke admin
(`admin_curriculum.go:19-29`) — risiko kecil, tapi tidak perlu.

### M4. SMTP belum lengkap untuk produksi
Sender stdlib hanya STARTTLS oportunistik dan tidak mendukung implicit TLS
465 (`auth_recovery.go:575-618`; PlainAuth Go memang menolak kirim password
tanpa TLS ke non-localhost, jadi kegagalannya aman tapi bisa berarti email
tidak pernah terkirim di provider 465-only). Tidak ada validasi
`SMTP_PORT`/alamat From saat config load (`platform.go:218-225`), tidak ada
pengaturan SPF/DKIM/DMARC di repo (pekerjaan ops doc 41 Tahap 2), dan
selama SMTP belum terkonfigurasi pemulihan akun bergantung kode manual
operator (`adminctl issue-*-code`) — jujur (503, tidak pura-pura terkirim)
tapi belum layak publik. Header email dibangun dari `SMTP_FROM` env dan
email pengguna yang lolos regex tanpa CRLF, jadi injeksi header tidak
ditemukan.

### M5. Retensi/purge hampir tidak ada
Tidak ada job penghapusan untuk `auth_sessions`/`refresh_tokens` lama,
`auth_codes`, `reauth_tokens`, `email_outbox` (baris `failed` menyimpan
payload terenkripsi berisi kode selamanya; baris `sent` menyimpan alamat
penerima), `webhook_events`, `provider_usage_events.raw`,
`ai_usage_events.response` (respons AI penuh disimpan untuk replay
idempotent tanpa kedaluwarsa, `text_tutor.go:197-214`), `audit_log`, dan
notifikasi. Yang ada hanya purge bundle export kedaluwarsa dan transkrip
sesuai preferensi 30-hari/session-only (`privacy.go:350-379`); default
transkrip disimpan sampai akun dihapus. Ini bertabrakan dengan keputusan
retensi doc 41 Tahap 3 yang belum dikunci.

### M6. Bundle export plaintext di DB 7 hari, token query masih diterima, bangun sinkron tak terbatas
Bundle ekspor lengkap (profil, percakapan, transkrip, support) disimpan
**plaintext** di `export_requests.bundle` sampai diunduh/kedaluwarsa 7 hari
(`privacy.go:236-262`); enkripsi at-rest hanya mengandalkan disk/DB.
Download menerima token di query string selain header (`privacy.go:
295-305`) sehingga token bisa masuk log proxy/browser history — komentar
kode sendiri mengakui ini. Pembangunan bundle sinkron di request dengan
query per percakapan/sesi (N+1, `privacy.go:110-145`) tanpa batas ukuran;
pengguna besar bisa membuat respons/memori membengkak (remnya hanya
1 ekspor/hari). Manifest isi juga tidak lengkap: `daily_activity`,
`quota_reservations`, dan `ai_usage_events` (yang sebenarnya ikut) tidak
disebut konsisten (`privacy.go:55-83` vs `exportContents` 620-634).

### M7. Manajemen kunci tanpa rotasi/versi
Satu `ENCRYPTION_MASTER_KEY` untuk provider key + payload outbox + HMAC
kode auth, tanpa key-id/AAD di ciphertext AES-GCM (`platform.go:340-369,
388-395`); JWT `kid:"v1"` hardcoded dan verifier tidak memeriksa
alg/kid/iat/iss/aud (`platform.go:305-338` — aman dari alg-confusion karena
tanda tangan menutupi header, tapi rotasi kunci berarti semua token dan
ciphertext lama mati sekaligus). Doc 41 Tahap 1 menyebut rotasi JWT/AES
"direncanakan dan teruji" — belum ada di kode. Provider key juga diterima
tanpa trim/batas panjang/uji koneksi (`admin.go:289-303`): key salah ketik
baru ketahuan saat sesi pengguna gagal.

### M8. Kill switch dan registry voice hanya berlaku per instance
`liveRegistry` dan rate limiter hidup di memori proses
(`voice_stream.go:32-97`, `server.go:35`). Pada >1 instance, mematikan
provider di admin hanya memutus sesi yang streaming di instance yang
menerima request admin; sesi di instance lain berjalan sampai cutoff
reservasinya (maks 900 detik) karena revalidasi hanya saat connect.
Reaper antar-instance aman (lock DB), dan pagar budget DB tetap atomik,
jadi ini batas skala yang jujur — tapi kill switch sebagai rem darurat
biaya/keamanan belum global.

### M9. Operasional admin belum lengkap; form provider bisa basi; fetch tanpa timeout
Support hanya daftar baca — tidak ada balas/ubah status/tandai selesai di
API maupun UI (`privacy.go:573-608`, `SupportPage.tsx`), jadi pesan
pengguna masuk lubang hitam operasional. Tidak ada detail pengguna,
suspend/ban, cabut sesi pengguna, kelola role/admin, atau pencarian/filter
audit & support. `ProviderCard` menginisialisasi state form dari props
sekali (`ProviderCard.tsx:27-36`) dan tidak pernah sinkron ulang setelah
reload, jadi perubahan dari admin lain/CLI tidak terlihat dan bisa tertimpa
simpan berikutnya. Client fetch tidak punya timeout/AbortController
(`client.ts:122-195`): API yang menggantung membuat UI loading selamanya.
Export report memakai cache overview tanpa cek umur (`exportReport.ts:
7-10`). `pick()` alias-field di beberapa hook (`useUsers.ts:10-11,43-47`)
menutupi drift kontrak API alih-alih gagal keras.

### M10. Webhook voice: tanpa timestamp, satu secret global, tanpa rate limit
`POST /v1/webhooks/voice/{providerKey}` hanya HMAC body dengan satu
`WEBHOOK_SECRET` untuk semua provider, tanpa jendela timestamp/replay
selain idempotensi eventId, tanpa rate limit, dan eventId/payload tidak
dibatasi panjang selain body 1MB (`quota.go:668-749`). Belum ada provider
nyata yang mengirimnya (komentar `quota.go:665-667`), jadi permukaan ini
hidup di produksi tanpa pengguna sah — kandidat dimatikan sampai adapter
pertama membutuhkannya. Sisi baiknya: provider mismatch rollback sehingga
eventId tidak terbakar, dan sesi live tidak bisa di-settle webhook.

### M11. Kebijakan password dan biaya Argon sebagai vektor DoS
Password hanya minimum 10 karakter, tanpa maksimum (`auth.go:23-31`):
body 1MB berisi password raksasa tetap di-Argon2 pada register/login/reset
sebelum validasi duplikat, dan change/reset memverifikasi+meng-hash sambil
memegang lock baris user (`auth_recovery.go:320-339,383-400`). Tidak ada
cek password bocor/umum dan tidak ada lockout akun di luar rate limit
M1. Dummy hash untuk timing di-cache sekali per proses dari config server
pertama (`auth.go:363-374`) — benar untuk satu server, rapuh untuk test/
multi-config.

### M12. Observability dan performa query admin/quota
Tidak ada metrics, alert (biaya provider, kegagalan backup/outbox), access
log terstruktur, atau tracing; log hanya error internal + beberapa event
voice (`server.go:382` dan grep `s.log`). Overview admin menjalankan
agregat multi-subquery + deret harian + recent users tiap request tanpa
cache (`admin_overview.go:71-211`); pencarian users `ILIKE '%q%'` tanpa
index trigram dan offset tak terbatas (`admin_overview.go:213-319`);
`quotaOf` menjumlah seluruh ledger entitlement tiap panggilan
(`quota.go:141-154`). Pada skala sekarang tidak masalah; pada skala publik
ini jalur lambat pertama. Health readiness mem-ping DB tanpa auth
(`server.go:290-298`) — wajar untuk orchestrator, tapi juga oracle
ketersediaan DB.

### M13. CSP/HSTS bergantung jalur deploy; learner tanpa CSP
CSP admin hanya ada bila di-serve lewat `deploy/nginx.conf`; `dist/`
statis yang di-serve host lain (sesuai README admin) tidak membawa CSP
sama sekali, dan `index.html` admin tidak punya meta CSP. Di nginx pun
location `/admin/` kehilangan `X-Frame-Options` dan `Permissions-Policy`
level server karena aturan pewarisan `add_header` (hanya nosniff/referrer/
cache yang ditambahkan ulang, `nginx.conf:50-63`), dan HTML admin/learner
tidak mendapat HSTS (HSTS hanya dari API, `server.go:313-315`). Aplikasi
learner di `/` tidak punya CSP. `X-Forwarded-Proto` dipercaya nginx dari
siapa pun yang bisa menjangkaunya (`nginx.conf:9-13`) — aman selama bind
localhost di belakang TLS proxy, rapuh bila `HTTP_BIND=0.0.0.0` terekspos.

### M14. Consent dan retensi voice/text belum selaras penuh
Voice hanya mensyaratkan consent `recording`, bukan `ai_processing`
(`voice.go:327-336` vs text `text_tutor.go:303-362`), padahal audio+transkrip
dikirim ke provider AI yang sama. Segment transkrip dibangun di memori
tanpa batas ukuran sampai final/turn-complete (`voice_stream.go:571-613`)
— provider yang berulah bisa membengkakkan memori sesi. Token stream
dikonsumsi sebelum provider dibuka, jadi kegagalan provider membakar sesi
(settle 0, pengguna harus buat sesi baru; `voice_stream.go:205-240,346-367`).
Tidak ada reconnect/resume sesi voice (sudah diketahui, doc 41 Tahap 6).

### M15. Bootstrap admin dan admin terakhir
`EnsureAdmin` mempromosikan pengguna lama menjadi admin **tanpa** mengubah
password-nya dan tanpa audit log (`store.go:387-410`): operator yang
menjalankan `create-admin` dengan password baru bisa mengira password itu
berlaku padahal password lama pengguna yang berlaku. Email admin tidak
divalidasi formatnya. Admin juga bisa menghapus akunnya sendiri lewat
`DELETE /v1/me` tanpa guard admin-terakhir (`privacy.go:382-501`), mengunci
panel sampai operator turun tangan via CLI.

### M16. Reservasi generik pronunciation/TTS mendebit quota voice tanpa layanan
`POST /v1/voice/reservations` menerima capability
`pronunciation_assessment` dan `tts_material` (`quota.go:337-360`) lalu
mereservasi detik voice + budget provider untuk baris yang adapter-nya
belum dibangun dan enabled sejak seed (H7), tanpa cek consent, adapter,
atau API key (bandingkan routing voice live `voice.go:464-520`). Pengguna
bisa menahan budget capability itu dan mengunci dirinya dari sesi voice
(satu reservasi aktif), dan settle klien untuk capability tanpa layanan
nyata menggerus quota. Endpoint generik ini sebaiknya hanya untuk
capability yang benar-benar melayani, atau dimatikan sampai adapter ada.

### M17. Kontrak dan CI belum menjaga permukaan ini
`openapi.yaml` hanya ringkasan per path tanpa skema request/response,
sehingga drift kontrak tidak tertangkap mesin (93 path vs 103 route
terdaftar termasuk varian method). CI hanya berjalan untuk perubahan
`services/api/**`, tanpa admin/mobile, govulncheck, secret scan, atau
npm audit (`.github/workflows/api.yml`), dan action tidak di-pin SHA.
Tes admin hanya 11 tes logika murni; tidak ada tes komponen/hook/client
refresh. (Doc 41 Tahap 11 sudah mengantrekan ini.)

## Low

- **L1. Overflow/batas angka admin.** Priority/cost/budget provider tanpa
  batas atas (`admin.go:104-122`); `(spent+reserved)*100 >= budget*80`
  (`admin.go:57`) dan `reserve*cost` bisa overflow int64 pada nilai ekstrem
  buatan admin. Model regex mengizinkan `/` dan segmen `..`
  (`admin.go:96`) yang kemudian terinterpolasi ke URL provider text
  (`text_tutor.go:395`) — hanya admin yang bisa mengisinya.
- **L2. Validasi longgar tersebar.** `uiLanguage` profil disimpan tanpa
  validasi/batas (`profile.go:291-293`, validatePatch tidak memeriksanya);
  reason grant/revoke/cancel tanpa batas panjang; `q` pencarian users dan
  offset tanpa batas (`admin_overview.go:273-319`); Idempotency-Key di
  semua endpoint tanpa batas panjang/format.
- **L3. Inkonsistensi status.** Revoke plan pengguna tak dikenal menjawab
  200 `revoked:0` + audit (`admin.go:422-457`) sedangkan grant 404;
  replay idempotent voice untuk sesi selesai menjawab 200 berbentuk
  "session created" tanpa status (`voice.go:313-326`); cursor pagination
  dengan id bukan UUID jatuh ke 404 lewat pemetaan error Postgres
  (`server.go:389-395`), bukan 400.
- **L4. `streamUrl` dibangun dari header Host** (`voice.go:582-601`):
  klien yang memercayai URL balasan bisa diarahkan ke host lain bila Host
  bisa dimanipulasi di depan proxy; token stream ikut terkirim ke sana.
- **L5. LoadFile kurikulum membaca seluruh file sebelum cek 8MB**
  (`curriculum.go:230-252`): file raksasa di direktori kurikulum dibaca
  penuh ke memori oleh status/validate/import admin sebelum ditolak Parse.
- **L6. Oracle keberadaan sepele.** `markNotificationRead` dan
  `deleteBookmark` menjawab sukses untuk id tak dikenal/milik orang lain
  (`bootstrap.go:531-541,927-935`); stream voice membedakan 404 sesi tak
  ada vs 401 token salah (`voice_stream.go:184-199`). UUIDv7 tidak bisa
  ditebak praktis, jadi dampaknya minimal.
- **L7. Klaim/label yang bisa menyesatkan.** `assessmentsLimit:0` +
  `assessmentsUnlimited:false` (`progress.go:595-598`) ambigu; overview
  `activeUsersToday` menghitung baris daily_activity (benar selama PK
  user+tanggal) tapi label biaya adalah estimasi yang di UI harus selalu
  disebut estimasi; seed provider tanpa adapter tampil enabled (H7).
- **L8. Skema DB longgar.** `audit_log.actor_id`, `provider_configs.
  updated_by`, `curriculum_imports.actor_id` tanpa FK; entitlements tanpa
  CHECK `ends_at>starts_at`; plans tanpa CHECK currency/interval;
  quota_ledger/reservations tanpa CHECK detik non-negatif — integritas
  sepenuhnya bergantung kode aplikasi (`migrations/0001_init.sql:42-189`).

## Urutan perbaikan yang disarankan (mengikuti doc 41, bukan rencana baru)

1. Sebelum publik apa pun: H1 age gate, H2 verifikasi email untuk fitur
   berbiaya + anti-enumerasi + anti-Sybil, H8 fail-closed config.
2. Sebelum admin terekspos: H3 step-up/MFA + idle timeout, M2 audit
   append-only + IP/UA + audit login/pembacaan admin.
3. Cacat logika cepat: H4 batas absolut sesi reserved, H5 grant
   idempotent + pemetaan plan UI, M16 matikan reservasi capability tanpa
   adapter, M10 matikan webhook sampai ada pengirim sah.
4. Uang: H6 gateway Rp49 ribu + H7 biaya token nyata sebagai pagar.
5. Sisanya mengikuti antrean doc 41 Tahap 3–11 (retensi M5, kurikulum
   workflow M3, SMTP M4, observability M12, CI M17).
