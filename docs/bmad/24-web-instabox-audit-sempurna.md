# 24 — Versi web LERIVO di InstaBox: deploy, audit, penyempurnaan

Tanggal: 24 Desember 2026. Arahan Juragan: UI React Native bisa diakses
via web, sempurnakan dan tes di versi web dulu.

## Deploy web

- Export web terbaru (`expo export --platform web --clear`,
  `EXPO_PUBLIC_API_URL=https://18080-agqxm4k3iv3m3anz3jm76ktf4u.instabox.tech/v1`)
  di-deploy ke mesin InstaBox yang sama di `/data/workspace/lerivo/web`,
  disajikan static server Python (SPA fallback ke `index.html`,
  cache immutable untuk aset ber-hash, `no-cache` untuk index,
  CSP + `X-Content-Type-Options` + `Referrer-Policy` +
  `Permissions-Policy: microphone=(self)`) sebagai systemd user
  service `lerivo-web` di `127.0.0.1:18081`.
- Port dipublish publik:
  **https://18081-agqxm4k3iv3m3anz3jm76ktf4u.instabox.tech**
- Origin web ditambahkan ke `CORS_ALLOWED_ORIGINS` backend produksi
  dan `lerivo-api` direstart; preflight dari origin web terverifikasi
  `Access-Control-Allow-Origin` persis origin itu.

## Audit (BMad, banyak agent)

- QA visual menelusuri semua layar/alur di Chromium (84 screenshot,
  `apps/mobile/docs/screenshots/qa-web-audit/`): nol crash, nol 404,
  nol overflow horizontal di 390 dan 1440, ikon render, alur utama
  selesai ujung-ke-ujung. Catatan: Chromium VM tidak bisa tunnel ke
  URL publik, audit dari `dist-web` lokal yang identik byte-per-byte
  dengan deploy, API tetap backend InstaBox asli.
- Audit kode khusus web: deep-link `?screen=` inert di build API
  (demo-only), token web di `localStorage`, modul native tidak crash
  di web, mesin audio web getUserMedia nyata.

## Perbaikan batch 1 (kode web)

Kolom desktop terpusat maxWidth 560 (mobile web tak berubah, modal/
sheet ikut), race mic dispose saat sesi starting ditutup + timeout
WebSocket + error jujur AudioContext suspended, warm-up health +
retry GET backoff + copy server-bangun dibedakan, sesi kedaluwarsa
kembali ke Welcome, hover/fokus ring/Enter submit/Esc/OTP
autocomplete, import Ionicons+font subpath, gambar brand di-resize
(symbol 1,3 MB → 119 KB), meta web `lang=id`/theme/description,
ekspor data timeout + jeda revoke. Dist web 17,0 MB → 5,7 MB.

## Perbaikan batch 2 (temuan QA)

Social sign-in tak terkonfigurasi disembunyikan tanpa catatan dev;
campur bahasa ID/EN disamakan Inggris (pemetaan error klien +
pesan server backend); bubble text tutor tidak hilang saat 503;
grafik speaking progress hanya dari event voice nyata + label tren
jujur; lesson Next terblokir sebelum menjawab; difficulty A1 ada;
copy seed katalog diganti user-facing (seed + migrasi baris lama);
forgot password jujur sejak awal; state error voice bersih;
Learning Path ringkas tanpa sparkle menimpa teks; insight
lesson-complete sesuai lesson; label score jujur; vocabulary tanpa
durasi audio palsu; string dev Help dihapus; Enter mengirim pesan
text tutor; warning useNativeDriver web mati; URL hash history web
(Back browser + refresh mempertahankan layar, email tidak masuk URL,
layar voice/payment tidak bisa di-restore); notice sesi berakhir
persisten di Welcome.

## Verifikasi + deploy ulang

- `tsc --noEmit` strict bersih; unit voice 11/11, errors 9/9,
  startup 5/5, webHash 4/4.
- `go vet` bersih, `gofmt` bersih, `go test -count=1 ./...` hijau
  dengan PostgreSQL lokal (integrasi jalan, bukan dilewati).
- Playwright batch 2: 25/25 cek, screenshot
  `apps/mobile/docs/screenshots/qa-web-fix/` dan `qa-web-fix2/`.
- Backend + web hasil perbaikan di-deploy ulang ke InstaBox
  (binary baru + seed + restart kedua service). Bukti dari luar:
  health ok; web index 200 `lang="id"`, judul baru, JS 1,11 MB;
  register dari origin web OK, katalog 200 dengan copy baru,
  password salah → "Email or password is incorrect", progress 200,
  preflight CORS origin web OK.

## Batas jujur

- Voice mic web butuh izin browser; modul native Android tidak ada
  di web (mesin audio web yang dipakai). Sesi voice/text tutor tetap
  503 jujur sampai key Gemini dimasukkan admin di InstaBox.
- Refresh token web di `localStorage` (CSP memperkecil risiko;
  cookie HttpOnly pekerjaan arsitektur berikutnya).
- InstaBox gratis pause sesudah idle 30 menit, run maks 2–8 jam;
  rumah pengujian, bukan produksi 24 jam. Warm-up + retry membantu
  saat server bangun, kunjungan pertama bisa lambat.
- Screenshot PNG, APK, dan aset biner tetap lokal; snapshot
  konektor hanya teks.
