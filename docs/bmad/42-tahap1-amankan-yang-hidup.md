# 42 — Tahap 1: Amankan yang Hidup

Tanggal: 26 Desember 2026. Arahan Juragan: mulai tahap 1 rencana
production-ready (doc 41 tahap 0/1). BMad banyak agent: Dev implementasi +
QA independen adversarial.

## Selesai terbukti di VM

- **Override `?api=` admin mati di produksi.** Logika murni
  `apps/admin/src/infrastructure/api/apiBase.ts`: build produksi selalu
  same-origin, `?api=` tidak dibaca, override sessionStorage lama dibuang,
  kontrol ganti API disembunyikan di login. Dev hanya localhost, URL
  berkredensial/query/skema non-http ditolak. Bukti: `npm test` 8/8,
  `npm run build` hijau, bundle produksi grep `?api=` = 0 dan string UI
  override 0 kemunculan.
- **Artefak deploy reproduksibel `deploy/`**: Dockerfile api (Go
  multi-stage non-root + adminctl) dan web (admin `/admin/` + Expo web
  learner satu nginx, proxy `/v1/` + WebSocket voice), docker-compose
  (postgres+api internal, web bind localhost), skrip deploy/rollback/
  backup/restore, unit systemd + timer backup harian 02:30, runbook
  `deploy/README.md`. Skrip `set -euo pipefail`, secret tidak di argv/
  output, placeholder ditolak, backup pra-deploy, rollback tag image
  (DB forward-only dinyatakan eksplisit).
- **Backup + restore drill nyata**: PostgreSQL 17.12 lokal, DB dimigrasi+
  seed via binary API (53 tabel, 125 baris), `backup.sh` menghasilkan dump
  152K + sha256, `restore.sh` ke DB kosong terpisah, hitung baris per
  tabel src vs drill identik, API hidup di atas DB hasil restore
  (`/v1/health` ok). Pengaman terbukti: restore ke target berisi dan ke
  DB produksi ditolak, retensi 14 hari hanya menghapus pola sendiri.
- **QA independen menemukan + memperbaiki 4 bug artefak** sebelum deploy:
  trusted-proxy voice/rate-limit/HSTS di belakang nginx, CSP admin yang
  kalah location regex, tag `:latest` yang tak pernah dibuat, `url_decode`
  merusak password ber-`+`. Suite: admin 8/8 + build, `go test ./...`
  hijau dengan PostgreSQL lokal, mobile tsc hijau, `bash -n` 5/5.
- README root disegarkan ke status LERIVO terkini.
- URL publik lama dicek dari luar: API `18080-...` health 200, web
  `18081-...` 200 — masih build lama pra-audit.

## Blocker jujur: deploy ke InstaBox belum jalan

Akses SSH InstaBox yang diberikan Juragan di chat 24 Des tidak tersimpan
di repo/memory (sesuai aturan secret) dan tidak tersedia di sesi ini,
jadi deploy backend+web+admin hasil audit ke InstaBox, pemasangan timer
backup di mesin, dan verifikasi build baru di URL publik **belum bisa
dikerjakan** sampai Juragan memberikan lagi akses SSH lewat jalur aman
atau membuka izin jaringan `other_tcp` (kemarin terblokir gerbang
jaringan Muse). Artefak `deploy/` siap dipakai begitu akses ada;
bukti pertama yang wajib di mesin ber-Docker: `compose build/up`,
`nginx -t`, healthcheck, lalu publish port admin.

Gap lain yang dinyatakan: Docker/nginx tidak ada di VM sehingga image
build belum terbukti; backup masih semesin tanpa offsite/alert; CSP
learner belum ketat; tag image base masih floating.

## Percobaan deploy 26 Des 2026 dini hari

Akses SSH InstaBox ditemukan lagi dari riwayat chat 24 Des atas arahan
Juragan (tidak disimpan di repo/memory/dokumen ini). Percobaan SSH
langsung ditolak gerbang jaringan Muse sebelum sampai ke mesin:
banner proxy menyatakan protokol TCP lain (`other_tcp`) masih Deny dan
meminta diubah ke Ask di Muse settings → Permissions → Direct network
protocols. Jadi deploy backend+web+admin, pemasangan timer backup di
mesin, dan verifikasi build baru belum bisa jalan sampai izin itu
dibuka. URL publik lama terverifikasi hidup dari luar (API health 200,
web 200, masih build lama). Bundle sumber siap kirim dibuat di luar repo
(34 MB, sha256 tercatat di laporan sesi) agar deploy tinggal salin +
`deploy/deploy.sh` begitu gerbang dibuka.
