# 37 — Penutup gerbang kualitas LERIVO (24 Des 2026, malam WIB)

Peran: Dev+QA penutup gerbang. Putaran 4 (doc 36) dinyatakan
**BERSIH** kecuali 2 rendah kosmetik; dokumen ini mencatat
perbaikan akar keduanya, bukti di stack VM segar, dan rangkuman
seluruh gerbang adversarial putaran 1–4. **Tidak deploy
InstaBox.**

## Hasil akhir gerbang

| Putaran | Dokumen QA | Temuan | Vonis | Perbaikan |
|---|---|---|---|---|
| 1 | doc 29 | 47 (1 kritis, 9 tinggi, 22 sedang, 15 rendah; termasuk 17 design) | tidak bersih | doc 30 batch A (kritis+tinggi), doc 31 batch B (37/37 sisa) |
| 2 | doc 32 | 12 (1 tinggi, 4 sedang, 7 rendah) | tidak bersih | doc 33 |
| 3 | doc 34 | 4 (1 sedang, 3 rendah) | tidak bersih | doc 35 |
| 4 | doc 36 | 0 di atas rendah kosmetik; 2 rendah kosmetik (Q36-R1/R2) | **bersih** | doc 37 ini (keduanya diperbaiki) |

**Total 65 temuan ditemukan dan 65 diperbaiki** (47+12+4+2),
tanpa regresi kambuh yang ditemukan putaran berikutnya. Trennya
turun monoton 47 → 12 → 4 → 2 kosmetik, dan putaran 4 menguji
ulang seluruh klaim putaran 1–3 di stack segar (65 rute ×
2 viewport × 2 tema = 260 capture, alur API-mode penuh, ±370
probe API) tanpa satu pun kambuh.

## Perbaikan 2 kosmetik doc 36 (akar masalah)

### Q36-R1 — Nama emoji terpotong surrogate jadi �

Akar: field nama memakai `maxLength={100}` bawaan React Native
yang menghitung **unit UTF-16**, sedangkan server membatasi
**100 rune** dan hint UI sudah menghitung code point. Nama
1 huruf + emoji beruntun terpotong di tengah pasangan surrogate
dan tersimpan berakhir �; 60 emoji utuh (120 unit) yang diterima
server justru tidak muat di UI.

Perbaikan:

- `capCodePoints`/`capProfileNameInput` baru di
  `apps/mobile/src/domain/format.ts`: potong per code point
  (sama dengan rune server), surrogate yatim dari input yang
  sudah rusak dibuang, bukan disimpan.
- Edit profile melepas `maxLength` native dan memakai cap
  code-point di `onChangeText`; hint `n/100` kini konsisten
  dengan yang benar-benar bisa diketik.
- Kelas yang sama ditutup sekalian: inisial avatar tidak lagi
  `w[0]` (unit UTF-16) melainkan `avatarInitials()` per code
  point — dipakai Edit profile dan `AppContext.signIn`.

### Q36-R2 — Banner support >4000 char bilang "required"

Akar: satu pesan gabungan `"Message is required, max 4000
characters"` untuk dua kesalahan berbeda (kosong vs kegedean),
dan UI tidak memvalidasi sebelum kirim sehingga banner server
itu yang tampil untuk pesan yang jelas terisi.

Perbaikan:

- Server (`privacy.go`): kosong → `"Message is required"`;
  >4000 rune → `"Message is too long (max 4000 characters)"`.
  Kelas yang sama di pesan teks tutor (`text_tutor.go`, max
  2000) dipisah dengan pola identik — tidak ada lagi wording
  gabungan "required, max …" di codebase.
- UI Help & support: `supportMessageError()` memvalidasi per
  code point (sama dengan rune server) sebelum kirim, error
  tampil di field-nya dengan wording yang benar, hitungan
  `n/4000` tampil, tombol Send nonaktif selama kegedean, dan
  pesan pengguna tidak hilang.

## Bukti stack VM segar (doc 29 §Stack)

Stack dibangun ulang dari `~/workspace/tools/qa29-run` dengan
**DB segar** (pgdata lama diarsipkan): PostgreSQL 55450, API Go
build working tree ini port 18190 (migrate+seed+admin
bootstrap, health ok), export web API-mode 18191 dan demo-mode
18192. Skrip + log + screenshot di
`~/workspace/tools/qa29-run/qa37/` (di luar repo). Hasil
`verify.mjs` **ALL PASS** (18 cek, nol pageerror):

- API: support kosong → 400 "Message is required"; 4001 char →
  400 "Message is too long (max 4000 characters)" tanpa kata
  required; 4000 emoji persis → 201. PATCH nama 60 rune emoji
  → tersimpan utuh tanpa �; 101 rune → 400 "Name is too long".
- UI (Chromium 390×844, login nyata): reproduksi persis doc 36
  — nama `A` + 120 emoji ter-cap **100 code point** (199 unit
  UTF-16), hint 100/100, tanpa �/surrogate yatim, Save →
  server menyimpan `A` + 99 emoji utuh. Support 4500 char →
  error field "Message is too long (max 4000 characters)",
  tidak ada "required" palsu, pesan utuh tidak hilang;
  dipendekkan → terkirim, "Message received".

## Tes regresi yang ditambah

Gerbang ini menambah, per putaran, tes yang mengunci setiap
kelas temuan (semua ikut suite reguler):

| Putaran | Mobile (`apps/mobile/tests/`) | Go (`services/api/internal/httpapi/`) |
|---|---|---|
| 1 | `qa29FixA` 12 + `qa29FixB` 14 | `qa29_fix_a` 3 + `qa29_fix_b` 6 |
| 2 | `qa32Fix` 7 | `qa32` 2 |
| 3 | `qa34Fix` 8 | `qa34` 2 |
| 4 (doc ini) | `qa36Fix` 5 (cap code-point, tanpa maxLength native, inisial emoji, wording support kosong vs kegedean + batas 4000 emoji, validasi UI) | `qa36` 2 (wording support + batas rune; nama emoji rune bukan UTF-16) |

Total tes regresi gerbang: **46 mobile + 15 Go**. `npm test`
kini menjalankan `test:qa36` juga.

## Bukti suite akhir

- `go test ./...` dengan `TEST_DATABASE_URL` stack VM:
  **hijau** (httpapi 20,2 dtk, platform, voiceprovider).
- `npx tsc --noEmit` strict: **hijau**.
- `npm test`: **hijau, 84 tes** (79 sebelumnya + 5 qa36), 0 gagal.

## Sisa batas jujur (bukan temuan, tidak berubah)

Key Gemini belum masuk ke konfigurasi admin (text/voice/writing
sesudah consent → 503 jujur, kuota tidak terpotong), email
produksi belum ada (verify/forgot/reset jalur operator manual,
UI mengatakannya), pembayaran/IAP belum ada (checkout jujur
tidak tersedia), Azure pronunciation, Cartesia TTS, push
notification, social login, LiveKit, dan fallback OpenAI belum
terhubung, konten masih starter 1 kursus A1 6 lesson, legal
masih draft, modul audio native iOS belum ada, CI GitHub belum
terbukti jalan (verifikasi lokal adalah bukti CI yang ada),
perangkat fisik belum membuktikan build terakhir, dan InstaBox
masih menjalankan build sebelum gerbang ini (deploy bukan
bagian penutupan gerbang). Kuota voice habis di UI, token
kedaluwarsa alami 15 menit, dan deadline assessment 12 menit
nyata juga belum terbukti tuntas seperti dicatat doc 36. UI
yang menyesatkan di sekitar semua batas ini tidak ditemukan
di putaran 4.

## Stack & commit

Stack **dibersihkan** sesudah verifikasi: API 18190, web 18191,
demo 18192, PostgreSQL 55450 berhenti, port bersih terverifikasi.
Dokumen bmad 29–37 tercommit lokal; screenshot biner QA besar
(qa29/qa32/qa34/qa36 dan sejenisnya) **tidak** dicommit, tetap
lokal untracked. Snapshot teks di-push ke GitHub
`kumaha-sia/tutor-ai` dan diverifikasi terbaca kembali (remote
main dicatat di laporan penutupan). Tidak deploy InstaBox.
