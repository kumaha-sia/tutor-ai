# 40 — Audit Kesenjangan Menyeluruh LERIVO

Tanggal: 25 Desember 2026. Metode: BMad banyak agent (Analyst/PM produk-konten-analitik,
Architect voice-auth-pembayaran, Security/DevOps admin-keamanan-deploy-CI,
QA/Frontend mobile-web-iOS-Android-notifikasi-legal, PM/Scrum rekonsiliasi keputusan),
read-only terhadap `docs/implementation-pack/` (19 dokumen), `docs/KEPUTUSAN_TERBUKA.md`,
`docs/SECURITY_GATE.md`, `docs/bmad/01–39` + per-fitur 01–15, dan kode nyata
`apps/mobile`, `apps/admin`, `services/api` di HEAD lokal `18dbcf1`.
Tidak ada kode diubah, tidak ada deploy. "Terbukti" = implementasi nyata di kode +
laporan QA repo, bukan verifikasi ulang hari ini.

## Vonis satu kalimat

Mesin produknya sudah jauh dan jujur (tidak ada mock disajikan sebagai fitur), tetapi
**isinya masih starter A1, belum bisa dijual, belum ada rumah produksi, dan keputusan
produk pemblokir (segmen/usia, MVP cutline, konten) masih kosong** — yang kurang
bukan fitur tambahan, melainkan isi, gerbang pihak ketiga, dan keputusan Juragan.

## Yang sudah selesai terbukti (ringkas)

- Mobile/web: 64 layar playful premium violet-coral, default light, terhubung API nyata,
  audit per fitur 15 fitur (±96 temuan diperbaiki), gerbang kualitas VM bersih.
- Backend Go + PostgreSQL: auth lengkap (Argon2id, refresh rotasi + reuse detection),
  onboarding, lesson server-graded, assessment 4 tipe, progress/skill server,
  entitlement + quota ledger atomik, consent, ekspor data, hard delete, support.
- Voice: Gemini Live nyata lewat Go WebSocket proxy (terbukti sesi asli dari VM),
  reservasi/heartbeat/cutoff/settle server, cost guard + kill switch, modul audio
  native Android Kotlin. Text tutor + writing feedback di belakang config/consent/quota.
- Admin dashboard dark premium (React+Vite+TS, clean architecture modular):
  overview KPI jujur, 5 provider termasuk `gemini_text`, key write-only terenkripsi,
  users grant/revoke, audit, support. QA adversarial 94 probe.
- Email: outbox + pengirim SMTP sudah terbangun penuh — yang belum ada kredensialnya.
- Keamanan fondasi: fail-fast produksi, key server-only, rate limit, header keamanan,
  CORS exact-match, anti-enumerasi login/forgot.

## Kesenjangan per area

### Kritis (memblokir rilis berbayar/publik)

1. **Konten starter.** Nyata di API: 1 course A1, 7 lesson (30 MCQ + 1 writing),
   12 kata, 6 scenario tutor, 4 tipe assessment berbagi 10 soal yang sama,
   4 frasa pronunciation, legal 0.1-draft. Placement bisa melabeli sampai B2,
   tetapi materi di atas A1 tidak ada. Seed demo mobile (7 course) 7× lebih besar
   dari isi API nyata — demo terlabel, tetap berisiko menyesatkan penilaian.
2. **Tidak ada jalur produksi konten.** Tidak ada endpoint admin konten, workflow
   Draft→Review→Approved→Published, role Author/Reviewer/Publisher, bulk import,
   rollback (pack 05/13). Konten diubah lewat edit seed/migrasi + deploy.
3. **Tidak ada cara membayar.** Nol IAP/checkout/webhook store/refund/proration/trial/
   restore; Premium hanya grant manual admin; harga hanya USD, belum IDR.
4. **Segmen & usia belum diputuskan (#1), tanpa age gate.** Produk merekam suara +
   transkrip + learner memory, target pengguna muda, onboarding tidak menanyakan
   usia. Menentukan rezim privasi, legal final, rating store.
5. **Tidak ada backup DB + restore drill.** Volume Postgres satu mesin dengan aplikasi.
6. **InstaBox menjalankan build lama pra-audit** (terbukti rentan di doc 28) sementara
   perbaikan hanya di VM/lokal; deploy terblokir izin jaringan SSH. InstaBox juga
   bukan produksi: pause idle 30 menit, mesin bersama, tanpa domain/TLS sendiri.
7. **SECURITY_GATE belum pernah dilalui:** seluruh item belum tercentang/bertanda bukti,
   meski sebagian isinya sudah terpenuhi kode.
8. **MVP cutline (#2) belum diputuskan** tetapi produk sudah dibangun lebar — tidak ada
   definisi "rilis pertama selesai" yang bisa diuji.

### Tinggi

9. **Learning engine belum adaptif** (pack 06): tanpa mastery/confidence, spaced
   repetition, learning plan, rekomendasi reason-code; satu placement 10 soal langsung
   menggerakkan level; goal/topik onboarding tidak terbukti memengaruhi jalur.
10. **Feedback speaking lemah:** tanpa post-session feedback/koreksi/ekstraksi vocab,
    Azure pronunciation hanya baris seed (skor lokal kemiripan kata, berlabel jujur),
    Cartesia TTS materi tidak ada, OpenAI fallback hanya baris seed (adapter belum ada,
    key dimasukkan pun tidak mengubah apa pun), learner memory belum diinjeksi ke tutor.
11. **Analitik produk tidak ada:** tanpa event taxonomy/funnel/retensi/cohort/crash
    reporting; consent analytics bisa ON tetapi tidak ada yang direkam. Bahan mentah
    server-side sudah ada (activity events, ledger) — bisa dibangun tanpa SDK pihak ketiga.
12. **Push notification nol:** tanpa FCM/APNs/device token; reminder hanya muncul saat
    inbox dibuka dan jam reminder pilihan pengguna tidak dihormati penjadwalannya.
13. **Kredensial produksi belum masuk:** key Gemini di admin InstaBox (voice/teks/writing
    503 jujur di sana; jalur key terenkripsi → sesi asli belum terbukti end-to-end),
    SMTP produksi (verifikasi/reset mandiri mati, kode manual operator).
14. **iOS nol:** tanpa modul audio, bundle ID, privacy manifest, build pipeline;
    voice iOS ditolak jujur. Android: APK v5 basi (sebelum audit per fitur) dan belum
    terbukti di HP fisik; signing masih debug keystore, `com.lerivo.app` asumsi,
    tanpa AAB/store pipeline, izin manifest berlebih.
15. **Admin bukan pack 13:** satu role `admin` all-powerful tanpa MFA/step-up, audit log
    tidak append-only di DB, support summary ter-mask tidak ada, admin belum ter-deploy
    dan belum ada jalur serve/CSP-nya. Temuan keamanan tertinggi: override `?api=` di
    build produksi admin = vektor phishing kredensial admin, harus mati/allowlist.
16. **Deploy tidak reproduksibel dari repo:** tanpa Dockerfile/compose/unit/skrip
    deploy-rollback/runbook; prosedur hidup di mesin InstaBox. Tanpa staging, load test,
    observability (metrics/alert/log terstruktur), alert biaya provider.
17. **CI sempit dan belum terbukti hijau di GitHub:** hanya API; admin/mobile tidak
    ter-CI; tanpa govulncheck/secret scan/contract test; biner hanya lokal.

### Sedang

18. LiveKit belum dibangun (deviasi sadar terdokumentasi, pemicu di doc 09 §11);
    tanpa reconnect/resume sesi voice. Biaya sesi estimasi durasi, belum direkonsiliasi
    ke token usage nyata — margin $4.99/300 menit belum terverifikasi produksi.
19. Bahasa UI (#7) belum diputuskan dan tercampur: i18n ±13 key, UI Inggris,
    legal Indonesia. Retensi transkrip (#10): UI dan perilaku nyata tidak selaras,
    default "simpan sampai hapus akun" belum pernah dikunci resmi.
20. Social login belum ada (konsekuensi Sign in with Apple bila dibangun di iOS);
    register 409 memungkinkan enumerasi email; SMTP tanpa implicit TLS 465.
21. Web refresh token di `localStorage`; admin token di `sessionStorage`;
    rate limiter + registry voice in-memory (salah diam-diam bila multi-instance);
    tanpa rotasi kunci JWT/AES; secret di `.env` mesin bersama.
22. Dokumen register basi di dua arah: `SCOPE_CONTRACT` melarang web learner yang kini
    hidup; `BASE_KNOWLEDGE`/`README` membeku 23 Des; `KEPUTUSAN_TERBUKA` #5 quota sudah
    terimplementasi tapi masih "terbuka", sebaliknya LiveKit/OpenAI/Azure/Cartesia
    "terkunci" tanpa catatan belum dibangun; pembayaran/email/push/rumah produksi
    belum masuk register keputusan sama sekali.
23. Nilai free vs pro tipis (menit voice + 2 scenario); exercise type sempit
    (MCQ + 1 writing, tanpa listening/reading/speaking lesson, tanpa aset audio);
    milestone cepat habis; offline tanpa unduh lesson.

## Butuh keputusan / kredensial Juragan

Keputusan (urutan dampak): (1) segmen & usia minimum + retensi transkrip;
(2) MVP cutline rilis pertama termasuk Android/web dulu vs iOS;
(3) scope kurikulum rilis pertama + siapa menulis/memvalidasi + lisensi + budget;
(4) kanal pembayaran (IAP store vs gateway web vs RevenueCat) + harga IDR;
(5) bahasa UI final; (6) rumah produksi + domain + RPO/RTO backup;
(7) identitas rilis (`com.lerivo.app`, entitas legal, akun store);
(8) prioritas adapter berikutnya (OpenAI fallback / Azure / Cartesia);
(9) analitik server-side vs SDK; pembeda Pro selain menit.

Kredensial/akses (jangan lewat chat): key Gemini produksi via admin,
SMTP + domain SPF/DKIM, izin jaringan SSH untuk deploy (atau matikan URL build lama),
push git biasa dari mesin Juragan agar workflow CI + admin sampai remote,
uji APK v6 di HP fisik. Key OpenAI/Azure/Cartesia belum berguna sebelum adapternya ada.

## Antrean pengerjaan yang disarankan

1. Sesi keputusan Juragan: segmen/usia + retensi + cutline (mengunci legal, konten, store).
2. Amankan yang hidup: deploy hasil audit ke InstaBox atau matikan URL build lama;
   backup terjadwal + restore drill; artefak deploy di repo; matikan `?api=` produksi admin.
3. Masukkan key Gemini + SMTP → fitur yang kodenya selesai langsung hidup; ukur biaya
   nyata per menit untuk mengunci quota/harga.
4. Scope kurikulum → authoring/import konten minimal dulu, baru produksi konten massal.
5. Pembayaran sesuai kanal pilihan; analitik server-side dasar sebelum pengguna publik.
6. APK v6 uji HP fisik; CI admin+mobile+scan; buktikan satu run CI hijau.
7. Gelombang berikut sesuai cutline: push, iOS, adapter Azure/OpenAI/Cartesia, LiveKit
   bila pemicunya tercapai, adaptive engine/SRS setelah konten cukup.
8. Segarkan dokumen register (KEPUTUSAN_TERBUKA, SCOPE_CONTRACT, BASE_KNOWLEDGE, README)
   supaya tidak jadi sumber kebenaran palsu.

## State

Lokal `18dbcf1`; remote tercatat `c4ccef5` (snapshot teks sampai audit per fitur;
commit admin belum tercatat ter-push di dokumen); InstaBox build lama pra-audit.
Tiga state ini berbeda dan harus terus disebut terpisah. Biner hanya lokal.
