# 51 — Hasil audit + perbaikan menyeluruh (doc 46–50) + QA integrasi antar-area

Tanggal: 26 Des 2026 (WIB). State: working tree lokal di atas `a58d9d2`,
**belum commit, belum push, belum deploy**. InstaBox masih build lama
pra-audit (doc 42/49 T-1) — tidak berubah oleh pekerjaan ini.

## Jumlah temuan

| Doc | Area | Critical/Kritis | High/Tinggi | Medium/Sedang | Low/Rendah | Total |
|---|---|---|---|---|---|---|
| 46 | Learner + design | 0 | 6 | 16 | 10 | 32 |
| 47 | Backend + admin + keamanan | 0 | 8 | 17 | 8 | 33 |
| 48 | Kurikulum A1–C1 | — | 6 | 6 | 3 | 15 |
| 49 | Keputusan terkunci + rencana | 3 | 4 | 5 | 2 | 14 |
| 50 | Kode, tes, deploy | 0 | 3 | 9 | 6 | 18 |
| **Total** | | | | | | **112** |

Perbaikan paralel menyentuh 69 file tracked (+ file baru: doc 46–51,
`audit47_test.go`, migrasi `0020_audit47_fixes.sql`, tes audit46 mobile,
timeout admin, `.gitignore` root), ±2.943 baris tambah / 1.064 hapus.
Angka "diperbaiki" di bawah adalah yang **terbukti di QA ini**, bukan
klaim 112/112 selesai — sisa jujur ada di bagian tersendiri.

## Diperbaiki per area (terverifikasi)

### Learner + design (46)
- Learning Path/next-lesson sadar course+level (semua 12 lesson, bukan
  8 dari course pertama), label hasil `level-*` tidak lagi menampilkan
  estimasi generik yang salah, copy katalog/vocab jujur (arti tidak
  ditampilkan lalu disuruh menebak), dark mode opsi jawaban terbaca
  (token tema), kontrol kosmetik/toast sukses palsu dirapikan,
  menit belajar dari waktu nyata, i18n permukaan utama diperluas
  ID/EN (belum penuh — lihat sisa).
- Tes: `apps/mobile/tests/audit46Learner.test.ts` (13 tes, termasuk
  QA51 di bawah), terdaftar di `npm test`.

### Backend + admin + keamanan (47)
- **Age gate 16+** di backend (wajib `dateOfBirth`, <16 ditolak 400)
  + migrasi 0020; verifikasi email/anti-enumerasi, replay voice
  dibatasi, grant plan idempotent + durasi benar, harga IDR (di
  bawah), fail-closed config (`ARGON_FAST`/APP_ENV), rate limit,
  audit log IP/UA, retensi/purge, fetch admin ber-timeout, form
  provider sinkron ke server tanpa menimpa edit lokal.
- Tes: `audit47_test.go` (age gate unit+register, harga IDR,
  estimatedLevel, grant, voice replay, provider guards, retensi,
  rate limit) — semua PASS dengan DB nyata.

### Kurikulum (48)
- `estimatedLevel` relatif terhadap level assessment (A1 100% → A1,
  bukan B2/C1; C1 100% → C1), distraktor B1–C1 ditulis ulang di
  kelima JSON (472 baris berubah), validator diperketat dan
  **`curriculum validate` jalan tanpa database**.
- CLI terbukti: 5 level valid, per level 4 modul / 12 lesson /
  60 soal lesson / 60 vocab / 20 pronunciation / 20 soal assessment.

### Keputusan + rencana (49)
- Harga terkunci Rp49 ribu kini nyata di kode (seed + migrasi +
  label), age gate 16+ nyata, register dokumen disegarkan
  (README, SCOPE_CONTRACT, KEPUTUSAN_TERBUKA).
- Yang **tidak** berubah: deploy InstaBox (T-1), gateway pembayaran,
  adapter OpenAI/Azure/Cartesia, i18n penuh — lihat sisa.

### Kode, tes, deploy (50)
- CI diperluas: job `api` (gofmt+vet+go test ber-Postgres tanpa skip
  diam-diam), `admin`, `mobile` (termasuk expo export web),
  `content-deploy` (validasi kurikulum + sintaks shell + compose
  config). `.gitignore` root ditambah, tsconfig admin mencakup tes,
  OpenAPI dilengkapi (termasuk catatan `dateOfBirth` wajib, QA51).

## QA integrasi antar-area (doc ini)

Bukti jalan 26 Des 2026 di VM, working tree yang sama:

| Cek | Hasil |
|---|---|
| Register mobile mengirim `dateOfBirth` | ✅ `auth.tsx` validasi `dateOfBirthError` + `api.ts` mengirim `dateOfBirth` di body; backend `auth.go` mewajibkan (kosong/invalid/<16 → 400 field `dateOfBirth`) |
| Age gate <16 ditolak, tepat 16 diterima | ✅ `TestAudit47RegisterAgeGate` + unit (termasuk 29 Feb/tanggal mustahil) PASS; mobile `ageOnDate`/`dateOfBirthError` dites |
| Harga IDR Rp49.000 di API | ✅ seed+migrasi 0020: premium 49000 IDR `Rp49.000`, annual 399000 `Rp399.000`, free `Rp0`; `TestAudit47PriceLabelIDR`, `TestPF13AnnualQuotaWindowAndPrices` PASS |
| Harga IDR di mobile | ✅ plan API memakai `priceLabel` server; **bug integrasi ditemukan & diperbaiki QA51** (di bawah) |
| Harga di admin | ⚠️ Admin tidak menampilkan harga plan sama sekali (hanya badge plan + grant/revoke) — tidak ada angka salah, tapi juga tidak ada Rp49.000 untuk dicek; dicatat apa adanya |
| `estimatedLevel` A1/C1 | ✅ `level-a1` 100→A1, 69→Pre-A1; `level-c1` 100→C1, 60→B2; placement tetap peta absolut; mobile label `level-*` tidak menampilkan estimasi generik |
| Curriculum validate CLI tanpa DB | ✅ `env -u DATABASE_URL -u TEST_DATABASE_URL go run ./cmd/api curriculum validate` exit 0, 5 level valid |
| Go suite | ✅ `go vet` bersih; `go test -p 1 ./... -count=1` dengan Postgres lokal sementara: semua paket ok (curriculum, httpapi 28,4 dtk, platform, voiceprovider) |
| Mobile | ✅ `tsc --noEmit` bersih; `npm test` penuh hijau (termasuk audit46 13/13) |
| Admin | ✅ `npm test` 17/17, `typecheck` bersih, `build` sukses (vite, 67 modul) |

### Bug integrasi kecil ditemukan QA51 — sudah diperbaiki
Perbaikan harga IDR (47) dan seed demo mobile (46) berjalan paralel
dan tidak bertemu:
1. Seed demo mobile masih `$4.99`/`$39.99` USD dan invoice preview
   di `AppContext` masih `$4.99` — demo menampilkan harga lama yang
   sudah dipensiunkan keputusan. → Seed+invoice kini
   Rp49.000/Rp399.000, `amountMinor` 49000/399000, currency IDR;
   tes qa29FixB disesuaikan.
2. `money()` di checkout mobile mengasumsikan USD (`$minor/100`):
   plan IDR 49000 akan tampil **$490.00**. → Helper baru
   `formatPlanMoney(currency, amountMinor)` di `domain/format.ts`
   (IDR = rupiah utuh berkelompok `Rp49.000`, sama persis label API),
   dipakai checkout; tes regresi di audit46Learner.
3. OpenAPI register belum menyebut `dateOfBirth` wajib 16+ padahal
   backend mewajibkannya. → Summary dilengkapi.

Tidak ditemukan regresi besar antar-area selain itu; tidak ada
ComingSoon/"Segera" di src mobile/admin, tidak ada harga USD tersisa
di src FE (USD di admin hanya biaya/budget provider — memang mata
uang tagihan provider, bukan harga learner).

## Sisa jujur (belum selesai, bukan disembunyikan)

- **Deploy**: InstaBox masih build lama publik (49 T-1); semua
  perbaikan ini lokal belum commit/push/deploy. CI baru belum pernah
  jalan di GitHub untuk working tree ini.
- **Pembayaran**: belum ada gateway; checkout jujur "not available
  yet", Premium hanya grant manual admin. Harga tahunan Rp399.000
  adalah angka kerja di seed/migrasi, belum dikunci Juragan.
- **Provider**: hanya Gemini adapter nyata; OpenAI fallback, Azure
  pronunciation, Cartesia TTS, LiveKit belum dibangun (label jujur
  di admin). Biaya token nyata belum jadi pagar biaya.
- **Keamanan rilis**: MFA/step-up admin, audit append-only penuh,
  SECURITY_GATE item-per-item, backup off-site+alert, pin digest
  image — belum.
- **Kurikulum**: 12 lesson/level tetap tipis vs label CEFR;
  listening tanpa aset audio, speaking/writing belum terhubung skor
  produksi, belum validasi CEFR eksternal; workflow
  Draft→Review→Publish belum ada (impor langsung terbit).
- **i18n**: permukaan utama ID/EN, belum 64 layar + pesan server +
  legal final dua bahasa.
- **Tes**: belum ada tes render/e2e FE; sebagian asersi masih
  string-source; god-file mobile/httpapi belum dipecah; lint belum
  ada. QA ini tidak menguji HP fisik, voice live, atau klik-through
  API mode di browser.

## Antrean berikutnya (mengikuti doc 41/49, tidak berubah)

1. Commit + push working tree ini (keputusan Juragan), lalu tutup
   Tahap 0 di mesin: deploy ke InstaBox / matikan URL lama
   (butuh izin jaringan), buktikan URL publik = build baru.
2. Tahap 2 kredensial: key Gemini via admin di mesin deploy, SMTP +
   domain, ukur biaya nyata/menit → kunci quota + harga tahunan.
3. Keputusan retensi transkrip (#10) + legal 16+/retensi final.
4. Tahap 7 pembayaran gateway lokal Rp49 ribu (webhook terverifikasi,
   refund/rekonsiliasi) sesudah angka biaya Tahap 2.
5. Provider berurutan nilai: Azure pronunciation → OpenAI fallback →
   Cartesia; lalu learning engine adaptif, i18n penuh, dan gerbang
   rilis (MFA admin, SECURITY_GATE, CI hijau terbukti, AAB + HP fisik)
   sebelum VPS + domain.
