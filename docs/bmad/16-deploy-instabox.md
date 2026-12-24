# 16 — Deploy backend ke InstaBox + APK menunjuk ke sana

Tanggal: 24 Desember 2026. Keputusan Juragan: backend ditaruh dulu di
InstaBox supaya APK bisa dicoba dari HP fisik; aplikasi yang tidak
digunakan di mesin dibersihkan.

## Inventaris mesin (sebelum deploy)

- Mesin dipakai aktif: stack Postiz (app + Temporal + Elasticsearch +
  PostgreSQL + Redis, container up 8 minggu, port 4007 terpublish
  publik), Hermes agent gateway, youtube-agent (port 3456 terpublish
  publik), Chromium. Semua itu **tidak disentuh** — jelas terpakai,
  bukan sampah.
- Disk `/data` 86% terpakai (2,9 GiB bebas). Yang dibersihkan hanya
  cache yang jelas sekali pakai: `~/.cache/*` (±1,3 GiB) dan
  `~/.npm/_cacache` (±214 MiB). Sesudahnya 4,4 GiB bebas.
- Docker tersedia, image `postgres:17-alpine` sudah ada di mesin,
  `instabox-port` tersedia, Go terpasang di mesin.

## Yang dideploy

- Binary `lerivo-api` + `lerivo-seed` (Go, static linux/amd64, dibangun
  dari `services/api` HEAD saat deploy) di `/data/workspace/lerivo/bin/`.
- PostgreSQL 17 container `lerivo-postgres` (image yang sudah ada,
  volume `lerivo-postgres-data`, hanya `127.0.0.1:55433`).
- Env produksi di `/data/workspace/lerivo/.env` (chmod 600, dibuat di
  mesin: password DB, JWT seed, master key enkripsi, webhook secret,
  password admin bootstrap — tidak ada secret di chat/repo).
  `APP_ENV=production`; `DATABASE_URL` memakai `sslmode=prefer`
  (DB lokal satu mesin, production menolak `sslmode=disable`).
- Migrasi + seed dijalankan (`seed ok`, bootstrap admin
  `admin@lerivo.local` dibuat; password-nya hanya di `.env` mesin).
- Service systemd user `lerivo-api` (enabled, restart on-failure),
  listen `127.0.0.1:18080`.
- Port dipublish publik: `instabox-port publish 18080 --name lerivo-api
  --public` →
  **https://18080-agqxm4k3iv3m3anz3jm76ktf4u.instabox.tech**

## Bukti uji dari luar mesin

- `GET /v1/health` → `{"status":"ok"}`
- `POST /v1/auth/register` → 201 + access token
- `GET /v1/courses` (Bearer) → katalog seed A1 tampil
- `POST /v1/me/consents` `kind=recording` → 200, policy `recording-v1`
- `POST /v1/voice/sessions` → **503 jujur**: provider belum
  dikonfigurasi admin, karena API key Gemini belum ada di
  `provider_configs`.

## API key Gemini: jalur yang disiapkan

Key Gemini Juragan tersimpan di Secure Vault connector Muse dan
**tidak bisa dipindahkan** ke mesin ini (tidak ada cara membacanya
keluar). Production juga mengabaikan `GEMINI_API_KEY` env dengan
sengaja. Jalur resminya tetap konfigurasi admin terenkripsi, dan
skripnya sudah disiapkan di mesin:

```bash
ssh ke mesin InstaBox
/data/workspace/lerivo/set-gemini-key.sh
# paste API key Gemini (ketikan tersembunyi), Enter
```

Skrip login sebagai admin (kredensial dibaca dari `.env` mesin),
lalu `PUT /v1/admin/providers/realtime_conversation/gemini_live/api-key`;
key tersimpan terenkripsi AES-256-GCM di DB, tidak ditulis ke file
atau log. Login admin skrip ini sudah dibuktikan jalan. Sesudah key
masuk, sesi voice dari APK bisa dimulai (model
`gemini-2.5-flash-native-audio-latest`, voice `Kore`, pagar biaya
harian dari seed sudah terpasang).

## APK

APK preview di-rebuild dengan
`EXPO_PUBLIC_API_URL=https://18080-agqxm4k3iv3m3anz3jm76ktf4u.instabox.tech/v1`
ter-embed di bundle, menggantikan APK lama yang offline jujur.
File: `apps/mobile/dist/lerivo-preview.apk` (biner lokal, gitignore).

## Gap jujur

- InstaBox gratis: mesin pause sesudah idle 30 menit dan satu run
  maksimal 2–8 jam. Kunjungan ke URL publik membangunkan mesin yang
  pause karena idle, tapi ini rumah pengujian, bukan produksi 24 jam.
- Sesi voice live dari HP belum terbukti sampai key Gemini dimasukkan
  dan Juragan mencobanya di perangkat fisik (AEC, barge-in, latensi
  jaringan nyata — gap doc 15 tetap berlaku).
- URL publik berubah bila port di-unpublish/publish ulang di mesin
  lain; APK harus di-rebuild bila URL berganti.
- Backup DB belum ada; volume Postgres di mesin yang sama.
