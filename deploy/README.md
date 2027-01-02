# Deploy LERIVO — runbook

Artefak deploy reproduksibel (doc 41 Tahap 0). Satu stack Docker Compose:
**postgres** (internal, tanpa port host) + **api** Go (internal) +
**web** nginx yang mempublish satu port: learner di `/`, landing
publik statis di `/landing/` (doc 84), admin di
`/admin/`, API di-proxy same-origin `/v1/` → api (termasuk WebSocket
voice). Admin produksi memang selalu same-origin — override `?api=`
hanya hidup di build dev admin (target localhost), build produksi
mengabaikannya dan membuang override tersimpan.

Selama tahap develop rumah tes tetap **InstaBox**; VPS + domain + TLS
baru menjelang rilis publik (doc 41 Tahap 1). Runbook ini yang dipakai
di kedua tempat; yang beda hanya reverse-proxy/TLS di depan port web.

Insiden (kill switch, rotasi kredensial, komunikasi): lihat
`docs/RUNBOOK_INSIDEN.md`. Dokumen ini fokus deploy/rollback/backup.

## Prasyarat

- Docker + Compose plugin, `curl`, git.
- Untuk backup/restore mode host: `postgresql-client` (`pg_dump`,
  `pg_restore`, `psql`). Mode compose tidak butuh itu.

## Pertama kali

```bash
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
# Isi semua CHANGE_ME. Generate secret:
#   openssl rand -base64 32   # JWT_PRIVATE_KEY (seed Ed25519)
#   openssl rand -base64 32   # ENCRYPTION_MASTER_KEY (AES-256)
#   openssl rand -hex 32      # WEBHOOK_SECRET, POSTGRES_PASSWORD (URL-safe)
deploy/deploy.sh
```

`deploy.sh`: build image ber-tag git SHA (`lerivo-api:<sha>`,
`lerivo-web:<sha>`), backup pra-deploy bila stack sudah jalan, naikkan
postgres, `migrate`, `seed` (idempoten), `curriculum import`
(kurikulum A1–C1 dari `content/curriculum/` di dalam image api,
`CURRICULUM_DIR=/app/content/curriculum`; idempoten + tervalidasi,
file invalid menggagalkan deploy; impor A1 mengarsipkan course
starter dari katalog learner — docs/bmad/44), naikkan semua, healthcheck
`/healthz` + `/v1/health`, tandai juga `:latest` (yang dipakai unit
systemd / `compose up` manual tanpa `IMAGE_TAG`), catat tag di
`deploy/.state/` untuk rollback. `rollback.sh` menyamakan `:latest`
dengan tag hasil rollback.

Akses lokal: learner `http://127.0.0.1:8080/`, landing
`http://127.0.0.1:8080/landing/`, admin
`http://127.0.0.1:8080/admin/` (port dari `HTTP_PORT`, bind default
`127.0.0.1`). **Jangan publish port ini langsung ke internet**: taruh
reverse-proxy ber-TLS di depannya (InstaBox/VPS) dan set
`CORS_ALLOWED_ORIGINS` ke origin publik persis bila ada klien beda
origin, serta `TRUSTED_PROXIES` ke IP/CIDR proxy TLS itu agar
rate-limit per-IP benar dan api mengeluarkan `streamUrl` voice
`wss://` (nginx meneruskan `X-Forwarded-Proto`; IP container nginx
172.28.0.10 di jaringan compose ber-subnet tetap sudah otomatis
dipercaya api — peer langsungnya memang selalu nginx).

## Deploy berikutnya / rollback

```bash
git pull            # atau checkout commit yang mau dideploy
deploy/deploy.sh
deploy/rollback.sh  # kembali ke image tag sebelumnya, tanpa rebuild
```

Rollback hanya mengganti image api+web. Migrasi DB forward-only dan
tidak di-rollback otomatis; bila rilis lama tidak kompatibel dengan
skema baru, restore backup pra-deploy secara sadar (di bawah) — itu
kehilangan data sejak backup, jadi keputusan manusia, bukan otomatis.

## Backup

```bash
deploy/backup.sh    # -> deploy/backups/lerivo-YYYYmmdd-HHMMSS.dump (+ .sha256)
```

Format custom `pg_dump`, diverifikasi `pg_restore --list`, `chmod 600`,
retensi `BACKUP_RETENTION_DAYS` (default 14) hanya untuk pola file
sendiri. Tanpa `DATABASE_URL` backup jalan di dalam container postgres;
dengan `DATABASE_URL` (mode host) URL diteruskan lewat env, tidak
pernah dicetak/di-argv. Jadwalkan harian:

- systemd: `deploy/systemd/lerivo-backup.{service,timer}` (02:30,
  `Persistent=true`), stack-nya `lerivo.service`. Sesuaikan
  `WorkingDirectory` (contoh `/opt/lerivo`), salin ke
  `/etc/systemd/system/`, `systemctl enable --now lerivo-backup.timer`.
- cron contoh: `30 2 * * * /opt/lerivo/deploy/backup.sh >>/var/log/lerivo-backup.log 2>&1`

Backup di mesin yang sama bukan backup bencana: salin `deploy/backups/`
ke penyimpanan lain (objek storage/arsip terenkripsi) dan backup
`ENCRYPTION_MASTER_KEY` + `JWT_PRIVATE_KEY` terpisah dari dump —
tanpa master key, provider key terenkripsi di dump tidak terbaca.

## Restore & drill

Drill (restore ke DB kosong **terpisah**, tidak menyentuh produksi):

```bash
# mode compose:
RESTORE_TARGET_DB=lerivo_drill deploy/restore.sh deploy/backups/lerivo-....dump
# mode host:
RESTORE_TARGET_DATABASE_URL=postgres://user:pass@host:5432/lerivo_drill \
  deploy/restore.sh deploy/backups/lerivo-....dump
```

Skrip memverifikasi checksum, membuat DB target bila belum ada, dan
**menolak** target yang sudah berisi tabel kecuali `--force-clean`.
Menimpa DB produksi butuh `--force-clean` **dan**
`ALLOW_RESTORE_OVER_PROD=1` — dua pengaman disengaja.

Restore produksi sungguhan: hentikan api (`compose stop api web`),
restore dengan dua pengaman di atas, `deploy/deploy.sh` (migrate+seed
idempoten di atas hasil restore), healthcheck, verifikasi login admin.

Drill terverifikasi di VM 26 Des 2026 (PostgreSQL 17 lokal, migrasi +
seed nyata): backup via `backup.sh` mode host, restore via `restore.sh`
ke DB kosong terpisah, jumlah tabel & baris per tabel sama persis.
Ulangi drill ini berkala (mis. bulanan) — backup yang belum pernah
di-restore belum terbukti.

## Catatan keamanan & batas jujur

- Secret hanya di `deploy/.env` (chmod 600, gitignored); skrip tidak
  mencetak secret/URL. Di mesin bersama (InstaBox) ini tetap kompromi
  tahap develop; produksi rilis memindahkannya (doc 41 Tahap 1).
- `sslmode=prefer` di DATABASE_URL compose: DB hanya di jaringan
  internal compose dan tidak dipublish. DB eksternal wajib
  `sslmode=verify-full` dengan DATABASE_URL penuh.
- Container api/web `read_only`, `no-new-privileges`, user non-root
  (api). Admin dilayani dengan CSP ketat same-origin; CSP learner
  belum seketat itu (antrean Tahap 3).
- Belum termasuk: TLS/domain (menjelang rilis), observability/alert
  kegagalan backup (Tahap 1), salinan backup off-site otomatis.
