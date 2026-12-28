# Runbook Insiden — LERIVO

Dokumen ini menutup SECURITY_GATE item 22 (docs/bmad/78). Prinsip
utama: **contain dulu (kill switch), investigasi kemudian**. Biaya
provider dan uang pengguna bergerak per menit; akar masalah bisa
dicari sesudah keran ditutup.

## 1. Kontak & eskalasi (diisi Juragan)

| Peran | Nama | Kontak |
|---|---|---|
| Operator utama | _diisi Juragan_ | _WA/email_ |
| Operator cadangan | _diisi Juragan_ | _WA/email_ |
| Pemilik akun Midtrans | _diisi Juragan_ | dashboard Midtrans |
| Pemilik akun provider AI (Google/OpenAI/Azure/Cartesia/Deepgram) | _diisi Juragan_ | konsol masing-masing |
| Hosting (InstaBox sekarang, VPS saat rilis) | _diisi Juragan_ | panel hosting |
| Registrar domain/DNS, SMTP | _diisi Juragan_ | panel masing-masing |

Akses darurat yang harus selalu bisa dijangkau operator:
admin `/admin/` (login + MFA bila aktif), SSH host deploy,
`deploy/.env` (chmod 600) di host, dan backup
`ENCRYPTION_MASTER_KEY` + `JWT_PRIVATE_KEY` **terpisah** dari dump
database (dump tanpa master key tidak bisa membuka kunci provider;
master key tanpa dump tidak berguna — keduanya jangan satu tempat).

## 2. Triase 5 menit

1. `GET /healthz` (proses hidup) dan `GET /v1/health` (database
   terjangkau) di origin publik.
2. Admin → Ringkasan: banner alert (budget, webhook, kegagalan AI,
   token reuse) menunjukkan sinyal yang sedang menyala.
3. Admin → Audit: aksi terakhir (`provider.update`,
   `payment_gateway.update`, `auth.token_reuse_detected`,
   `payment.webhook_invalid_signature`).
4. Log container api (`docker compose logs api` di host deploy).

Severity:
- **SEV1** — biaya bocor, data pengguna, atau uang: kill switch
  kemampuan terkait sekarang, baru investigasi.
- **SEV2** — fitur inti mati (voice/login/pembayaran): contain bila
  ada risiko biaya, komunikasikan ke pengguna.
- **SEV3** — degradasi sebagian: catat, perbaiki terjadwal.

## 3. Kill switch per kemampuan

Semua dari admin, semua teraudit, tidak perlu deploy:

| Kemampuan | Cara mematikan | Efek |
|---|---|---|
| Voice (semua) | Providers → nonaktifkan semua provider `realtime_conversation` | Sesi live diputus, reservasi aktif di-cutoff, sesi baru 503 |
| Satu provider bermasalah | Nonaktifkan provider itu saja | Sesi provider itu diputus; fallback prioritas berikutnya jalan |
| Tutor teks / pronunciation / TTS | Nonaktifkan provider kemampuannya (`text_generation`/`pronunciation_assessment`/`tts_material`) | Request berikutnya 503 (yang sedang jalan selesai) |
| Push | Nonaktifkan `expo_push` + `fcm` | Delivery `skipped`, inbox in-app tetap jalan |
| Pembayaran | Payments → gateway `enabled: false` | Checkout baru 503. Webhook settlement yang sudah in-flight **tetap diproses** (uang masuk tetap memberi akses). Refund admin ikut terblokir selama gateway mati |

Verifikasi tiap langkah: respons admin menunjukkan
`killedActiveSessions` (voice), baris audit `provider.update` /
`payment_gateway.update` muncul, dan satu request learner percobaan
menolak 503. Catatan: tidak ada endpoint hapus API key — key lama
hanya tertimpa saat key baru dimasukkan; tanpa pengganti, biarkan
provider nonaktif.

## 4. Cabut & rotasi kredensial

Urutan selalu: **cabut di sumbernya dulu**, baru ganti di LERIVO.

- **Provider AI** (Gemini/OpenAI/Azure/Cartesia/Deepgram): cabut key
  di konsol provider → nonaktifkan provider di admin → buat key baru
  → masukkan lewat Providers → API key (write-only, teraudit
  `provider.api_key.rotate` tanpa nilai key) → aktifkan → smoke test
  satu sesi/request → pantau biaya hari ini di Ringkasan.
- **Midtrans**: rotasi Server Key/Signature Secret di dashboard
  Midtrans → isi di admin Payments (field kosong = tidak diubah,
  tidak bisa dikosongkan) → uji satu checkout sandbox/settlement
  kecil → pastikan webhook terverifikasi (tidak ada alert
  `payment_webhook_invalid_signature` baru). Ingat: signature secret
  kosong memakai Server Key sebagai fallback.
- **JWT_PRIVATE_KEY**: generate seed baru `openssl rand -base64 32`
  → ganti di `deploy/.env` → redeploy/restart api. Efek: semua
  access token (TTL 15 menit) mati seketika; refresh token di
  database tetap hidup sehingga pengguna bisa refresh tanpa login
  ulang. Bila sesi diduga kompromi, cabut semua sesi via SQL di host
  (belum ada tombol admin untuk ini):
  `UPDATE auth_sessions SET revoked_at=now() WHERE revoked_at IS NULL;`
  `UPDATE refresh_tokens SET revoked_at=now() WHERE revoked_at IS NULL;`
- **ENCRYPTION_MASTER_KEY — JANGAN diganti sendirian.** Satu kunci
  ini melindungi kunci provider, kunci Midtrans, token push, secret
  MFA admin, dan payload email antre; menggantinya tanpa re-enkripsi
  membuat semuanya tak terbaca. Bila master key bocor, jalur darurat:
  matikan semua provider + pembayaran → rotasi tiap key di sumbernya
  → ganti master key → masukkan ulang semua key provider/Midtrans →
  enroll ulang MFA admin → perangkat push mendaftar ulang → email
  antre dan kode auth lama dianggap hangus. Tooling re-enkripsi
  untuk rotasi normal adalah pekerjaan terpisah yang belum dibangun.
- **WEBHOOK_SECRET** (webhook usage voice, belum ada pengirim live):
  ganti di `deploy/.env`, restart, samakan di pengirim. Ini berbeda
  dari signature secret Midtrans di database.
- **`deploy/.env` bocor** = semua di atas bocor: perlakukan sebagai
  SEV1, rotasi JWT + webhook secret + password Postgres + SMTP, dan
  jalankan jalur master key di atas.

## 5. Komunikasi

Urutan: (1) operator/Juragan, (2) support provider/gateway bila
sumbernya di mereka, (3) pengguna terdampak, (4) postmortem tertulis
di `docs/bmad/` sesudah pulih. Belum ada fitur pengumuman in-app —
kanal pengguna adalah email/support di luar aplikasi. Jangan
menjanjikan waktu pulih sebelum containment terbukti.

Template singkat (sesuaikan):
- Voice mati: "Fitur bicara sedang kami perbaiki. Pelajaran teks
  tetap bisa dipakai; kuota bicaramu tidak berkurang selama gangguan."
- Pembayaran mati: "Pembayaran Premium sedang tidak tersedia
  sementara. Akun dan progresmu aman; coba lagi beberapa saat."
- Maintenance: "LERIVO sedang pemeliharaan singkat. Progres dan
  streak-mu aman."

## 6. Rollback & backup

Detail perintah di `deploy/README.md`; pemicu keputusannya:
- Regresi sesudah deploy → `deploy/rollback.sh` (image saja,
  migrasi database tidak ikut mundur — migrasi memang forward-only).
- Skema/data rusak → restore dari backup terakhir, sadar data sejak
  backup hilang; dua pengaman wajib (`--force-clean` +
  `ALLOW_RESTORE_OVER_PROD=1`), stop api+web dulu, lalu
  `deploy/deploy.sh` + healthcheck + verifikasi login admin.
- Backup harian 02:30 via `deploy/systemd/lerivo-backup.timer`;
  drill restore bulanan; salin `deploy/backups/` ke luar host secara
  manual sampai off-site otomatis dibangun (sisa Tahap 1).

## 7. Skenario siap-jalan

1. **Key provider bocor / biaya melonjak** — alert budget/spike di
   Ringkasan → kill switch kemampuan itu → cabut key di konsol →
   rotasi (§4) → aktifkan lagi → pantau biaya 1 jam.
2. **Webhook pembayaran gagal massal** — alert
   `payment_webhook_invalid_signature`/`payment_pending_stale` →
   cek signature secret di Midtrans vs admin Payments (rotasi tanpa
   update adalah penyebab tersering) → perbaiki → order pending basi
   akan settle saat webhook berikutnya masuk; yang tidak, tangani
   manual dari halaman Payments.
3. **Order pending menumpuk** — alert pending basi → cek status di
   dashboard Midtrans → bila uang masuk tapi webhook hilang, jangan
   grant manual sebelum bukti settlement; catat di audit.
4. **Database/host mati** — health gagal → cek host/container →
   restart stack → bila data rusak, jalur restore (§6).
5. **Akun admin kompromi** — ganti password admin, reset MFA via
   `adminctl reset-mfa` di host, cabut semua sesi (§4), periksa
   audit log untuk `provider.api_key.rotate`/`grant-plan` asing,
   rotasi key provider bila ada keraguan.
6. **Deploy buruk** — rollback image (§6), verifikasi health +
   login admin + satu alur learner, baru investigasi.

## Batas jujur dokumen ini

Alert di Ringkasan bersifat pasif (terlihat saat dashboard dibuka),
bukan paging ke HP; kegagalan backup dan error HTTP umum belum
teralert; rotasi master key belum punya tooling; force-logout massal
belum punya tombol admin. Semua tercatat sebagai sisa di
docs/bmad/78, bukan diklaim selesai.
