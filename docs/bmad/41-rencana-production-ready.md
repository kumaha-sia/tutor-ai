# 41 — Rencana Production-Ready Lengkap LERIVO

Tanggal: 26 Desember 2026. Dasar: audit kesenjangan menyeluruh
`docs/bmad/40-audit-kesenjangan-menyeluruh.md` dan sesi keputusan Juragan
25–26 Desember 2026 (tercatat di `docs/KEPUTUSAN_TERBUKA.md` bagian Terkunci).

## Keputusan yang mengunci rencana ini

1. **Segmen remaja dan dewasa muda 16+** — age gate, legal/privasi, dan rating
   store mengikuti 16+; tidak ada rezim data anak di bawah 16.
2. **Semuanya lengkap dan production ready, bukan sekadar MVP** — tidak ada
   cutline rilis ramping; semua antrean di bawah selesai sebelum rilis publik.
3. **Kurikulum A1 sampai C1 lengkap** — materi nyata di tiap level, bukan
   starter A1.
4. **Pembayaran payment gateway lokal Rp49 ribu/bulan** — checkout gateway
   diarahkan lewat web (aturan Play/App Store mewajibkan IAP untuk langganan
   digital di dalam aplikasi); jalur final store diputuskan saat rilis store.
5. **UI dua bahasa Indonesia/Inggris bisa diganti** — i18n lengkap, bukan
   sebagian key.
6. **Rumah produksi VPS sendiri + domain, nanti saat rilis** — selama tahap
   develop tetap memakai InstaBox sebagai rumah tes (koreksi Juragan
   26 Des 2026); VPS bukan pekerjaan sekarang.

Yang sudah selesai terbukti tidak diulang di sini: 64 layar + web + admin dark
premium, backend Go lengkap, voice Gemini Live nyata, quota/cost guard, auth,
consent/ekspor/hapus akun, pengirim SMTP (tinggal kredensial), audit per fitur
dan gerbang kualitas VM bersih (doc 40).

## Antrean pengerjaan berurutan

Urutan mengikuti ketergantungan: amankan yang hidup dulu, hidupkan yang
kodenya sudah selesai, bangun isi, baru kanal uang dan platform, terakhir
gerbang rilis. Setiap tahap selesai terbukti (tes + QA adversarial di VM,
screenshot bila UI) sebelum tahap berikutnya dianggap beres; tidak ada
placeholder/mock disajikan sebagai fitur.

### Tahap 0 — Amankan yang hidup

- Deploy hasil audit per fitur ke InstaBox atau matikan URL build lama
  pra-audit; jangan biarkan build rentan tetap publik.
- Matikan/allowlist override `?api=` di build produksi admin (vektor phishing
  kredensial admin, doc 40 #15).
- Artefak deploy reproduksibel di repo: Dockerfile/compose/unit systemd,
  skrip deploy + rollback, runbook. Prosedur tidak lagi hidup hanya di mesin.
- Backup DB terjadwal + restore drill terbukti ke database kosong.
- Segarkan dokumen register yang basi (`SCOPE_CONTRACT`, `BASE_KNOWLEDGE`,
  `README`, status #5 quota di `KEPUTUSAN_TERBUKA`) supaya tidak jadi sumber
  kebenaran palsu.

### Tahap 1 — Develop tetap di InstaBox; VPS + domain nanti saat rilis

Selama tahap develop, InstaBox tetap rumah tesnya — tidak ada provisioning
VPS sekarang. Yang dikerjakan di tahap ini hanya yang membuat pindah nanti
mudah dan aman:

- Deploy backend + web learner + admin hasil audit ke InstaBox dari artefak
  Tahap 0 (menggantikan build lama), CORS exact-match origin tes.
- Observability dasar yang ikut pindah nanti: log terstruktur, metrics,
  alert (termasuk alert biaya provider dan kegagalan backup).
- Load test dasar dan batas multi-instance yang jujur (rate limiter dan
  registry voice in-memory harus sadar instance atau dipindah keluar proses).
- Rotasi kunci JWT/AES direncanakan dan teruji.
- **Menjelang rilis publik (bukan sekarang):** provisioning VPS + domain,
  TLS, firewall (hanya 80/443 publik), staging terpisah dari produksi,
  secret tidak lagi di `.env` mesin bersama, migrasi data dari InstaBox,
  dan verifikasi produksi penuh sebelum domain diarahkan ke pengguna.

### Tahap 2 — Hidupkan kredensial yang kodenya sudah selesai

- Key Gemini dimasukkan lewat admin dashboard (write-only terenkripsi),
  bukan script manual; buktikan jalur key terenkripsi → sesi voice asli
  end-to-end di InstaBox (rumah develop), lalu diulang saat pindah VPS.
- SMTP + domain SPF/DKIM (termasuk implicit TLS 465); verifikasi
  email dan reset password mandiri hidup, kode manual operator pensiun.
- Ukur biaya voice nyata per menit dari token usage (bukan estimasi durasi)
  untuk mengunci quota Premium dan free tier terhadap harga Rp49 ribu/bulan.

### Tahap 3 — Age gate, legal, dan retensi 16+

- Age gate 16+ di onboarding; di bawah 16 ditolak jujur sebelum akun dibuat.
- Keputusan retensi audio/transkrip (item #10) dikunci, lalu UI, consent, dan
  perilaku server diselaraskan persis; legal final (privacy/terms) versi
  produksi menggantikan draft 0.1, dua bahasa.
- Register 409 anti-enumerasi email; token web/admin ditinjau ulang
  (`localStorage`/`sessionStorage`) terhadap CSP produksi.

### Tahap 4 — Jalur produksi konten, lalu kurikulum A1–C1

- Authoring konten di admin: workflow Draft → Review → Approved → Published,
  role Author/Reviewer/Publisher, bulk import, rollback versi konten.
  Konten tidak lagi diubah lewat seed/migrasi + deploy.
- Keputusan item #3 yang tersisa diambil sebelum produksi massal: jumlah
  lesson per level, siapa menulis/memvalidasi, lisensi materi/audio, budget.
- Produksi kurikulum A1–C1 lengkap: course/modul/lesson tiap level, exercise
  type diperluas (listening, reading, speaking lesson, writing), aset audio
  materi, vocabulary jauh di atas 12 kata, scenario tutor dan frasa
  pronunciation per level, assessment tiap level dengan bank soal sendiri
  (tidak berbagi 10 soal yang sama). Placement yang melabeli sampai C1 harus
  punya materi di level itu.
- Seed demo mobile diselaraskan dengan isi API nyata agar tidak menyesatkan.

### Tahap 5 — Learning engine adaptif

- Mastery/confidence per skill, spaced repetition vocabulary, learning plan
  dan rekomendasi dengan reason-code; goal/topik onboarding benar-benar
  memengaruhi jalur.
- Placement tidak lagi satu tes 10 soal yang langsung menggerakkan level
  tanpa bukti lanjutan; milestone diperpanjang mengikuti kurikulum A1–C1.
- Offline: unduh lesson untuk belajar tanpa koneksi.

### Tahap 6 — Voice dan provider lengkap

- Adapter Azure Pronunciation Assessment (skor nyata menggantikan kemiripan
  kata lokal), Cartesia TTS materi dengan cache audio, OpenAI Realtime mini
  sebagai fallback nyata — label "adapter belum dibangun" hilang satu per satu
  hanya saat adapternya terbukti.
- Post-session feedback voice: koreksi, ekstraksi vocabulary, ringkasan sesi;
  learner memory diinjeksi ke tutor (keputusan orchestration item #6 dikunci
  di tahap ini).
- Reconnect/resume sesi voice; LiveKit dibangun bila pemicu doc 09 §11
  tercapai, bukan karena jadwal.
- Quota tengah sesi (item #5) ditutup sebagai keputusan tertulis sesuai
  implementasi reservasi/heartbeat/cutoff yang sudah jalan.

### Tahap 7 — Pembayaran gateway lokal Rp49 ribu/bulan

- Integrasi payment gateway lokal: checkout web (QRIS/e-wallet/VA/kartu),
  webhook terverifikasi tanda tangan, aktivasi/perpanjangan Premium otomatis,
  gagal bayar, refund, dan rekonsiliasi; harga tampil IDR Rp49 ribu/bulan,
  harga tahunan diputuskan dari biaya nyata Tahap 2.
- Di aplikasi: status Premium tampil, pembelian diarahkan ke web sesuai
  aturan store; keputusan final IAP vs gateway saat rilis store dicatat
  sebelum submit store.
- Nilai Pro diperjelas selain menit voice (scenario, feedback, konten) agar
  free vs pro tidak tipis.

### Tahap 8 — UI dua bahasa lengkap

- i18n Indonesia + Inggris untuk seluruh copy mobile/web (64 layar, pesan
  server, legal), pemilih bahasa di pengaturan dan onboarding, pilihan
  tersimpan per pengguna; tidak ada lagi campuran bahasa atau key hilang.
- QA visual kedua bahasa (teks panjang Indonesia tidak memotong layout).

### Tahap 9 — Notifikasi dan analitik

- Push notification FCM/APNs + device token; reminder menghormati jam pilihan
  pengguna; inbox tetap sumber kebenaran.
- Analitik produk server-side (event taxonomy, funnel, retensi, cohort) dari
  activity events dan ledger yang sudah ada, tanpa SDK pihak ketiga kecuali
  diputuskan lain; crash reporting mobile.
- Social login diputuskan sadar konsekuensinya (Sign in with Apple wajib bila
  ada social login lain di iOS).

### Tahap 10 — Platform: Android dan iOS rilis

- Android: APK/AAB baru dari kode terkini (bukan v5 basi), signing keystore
  produksi, `com.lerivo.app` dikonfirmasi sebagai identitas rilis, izin
  manifest diminimalkan, terbukti di HP fisik (voice native, AEC, barge-in,
  izin mic ditolak/dicabut, background/Bluetooth).
- iOS: modul audio native, bundle ID, privacy manifest, build pipeline,
  voice terbukti di perangkat iOS.
- Admin produksi: MFA/step-up, role tidak lagi satu `admin` all-powerful,
  audit log append-only di DB, jalur serve + CSP admin (InstaBox saat develop, VPS saat rilis).

### Tahap 11 — CI dan gerbang rilis

- CI mencakup API + admin + mobile, govulncheck, secret scan, contract test;
  satu run CI hijau terbukti di GitHub (biner dan workflow sampai remote lewat
  push git biasa dari mesin Juragan).
- `docs/SECURITY_GATE.md` dilalui item per item dengan bukti, bukan centang
  kosong; pentest/peninjauan keamanan sebelum publik.
- QA adversarial putaran penuh terakhir di staging (VPS menjelang rilis) (semua fitur,
  dua bahasa, Android + iOS + web), lalu rilis publik.

## Yang masih butuh Juragan di tengah jalan

- Kredensial lewat jalur aman, bukan chat: key Gemini (admin), SMTP + domain,
  akun payment gateway, akun store + entitas legal; VPS + domain produksi
  baru dibutuhkan menjelang rilis, bukan selama develop di InstaBox.
- Keputusan tersisa: penulis/validator + lisensi + budget konten (#3),
  retensi transkrip (#10), orchestration voice (#6), harga tahunan, identitas
  rilis final, jalur pembayaran di store.
- Uji perangkat fisik Android (dan iOS bila ada) pada Tahap 10.

## Definisi selesai

LERIVO production ready bila seluruh Tahap 0–11 terbukti: kurikulum A1–C1
nyata, voice + provider lengkap, pembayaran gateway hidup, UI dua bahasa,
push dan analitik jalan, Android + iOS terbukti di perangkat, pindah dari
InstaBox ke VPS + domain saat rilis dengan backup teruji, dan SECURITY_GATE
lulus berbukti. Sebelum itu,
status jujurnya tetap: mesin jauh dan jujur, isi dan gerbang rilis belum
lengkap.
