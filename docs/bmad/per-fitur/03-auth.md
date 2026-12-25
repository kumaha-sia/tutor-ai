# Per-fitur 03 — Auth: register / login / reset (24 Des 2026, malam WIB)

Stack VM sama (API 18190, web API-mode 18191, DB segar; API di-rebuild
setelah perbaikan server). Chromium 390×844 + 1440×900, light + dark
(dark dibuktikan: pilih Dark saat signed-in → sign out → Welcome &
Onboarding dark). Tidak deploy, tidak push.

## Yang ditelusuri
Register: kosong, nama 1 huruf, email rusak, password pendek, confirm
mismatch, nama emoji+spasi, email KAPITAL+spasi, klik ganda submit,
duplikat, draft refresh (nama/email pulih, password tidak disimpan),
nama 150 emoji, email 262 char, password 10 spasi. Alur penuh
onboarding→register→server (onboarding + reminder 21:00 + marketing
consent terverifikasi via API). Login: kosong, salah, email tak
dikenal (pesan sama, tidak bocor), benar via Enter + kapital/spasi,
eye toggle, offline + pulih, refresh signed-in, token refresh rusak,
sign out. Forgot/reset: jujur email belum setup, kode salah, kode
operator asli (`adminctl issue-reset-code`) → password baru bekerja,
password lama ditolak, kode dipakai ulang ditolak. Social sign-in
jujur tidak tersedia. 1440 tanpa overflow.

## Temuan & perbaikan (0 kritis, 0 tinggi, 1 sedang, 3 rendah)

### PF03-S1 (sedang) Password 10 spasi diterima dan dinilai "Good"
Register API+UI menerima password seluruhnya whitespace; meter
kekuatan menghitung spasi sebagai simbol sehingga 10 spasi = "Good".
Perbaikan client+server: `passwordError`/`newPasswordError` menolak
all-whitespace di register, reset, dan change-password (helper server
bersama); meter tidak lagi menghitung spasi sebagai simbol (10 spasi
kini "Weak"). Passphrase berspasi tetap sah (terbukti 201).

### PF03-R1 (rendah) Email >254 char diterima
Email 262 char lolos register (di atas batas RFC 5321). Client
`emailError` dan server register kini menolak >254 dengan pesan jelas.

### PF03-R2 (rendah) Nama register tanpa cap di client
Nama 150 emoji baru ditolak server setelah submit (pesan tampil benar
di banner+field), padahal Edit profile sudah cap 100 code point.
Register kini memakai `capProfileNameInput` yang sama.

### PF03-R3 (rendah, regresi PF01) Chip Welcome terpotong di 390
Ikon baru di chip fitur membuat baris melebihi lebar ("Daily g…"
terpotong, terlihat di dark). Baris kini `flexWrap: 'wrap'`.

Catatan fixture: tes lama `clientFixes` memakai goal id tak nyata
`'career'`; setelah validasi draft PF02 fixture itu gagal — dibetulkan
ke id nyata `'work'` (perilaku produk yang benar, fixture yang salah).

## Design (screenshot dilihat sendiri)
Sign in/Create/Forgot/Reset/Social konsisten playful premium: Leri 3D,
kartu peach/soft, field besar radius penuh, eye toggle, banner jujur
(email belum setup, social belum tersedia, verifikasi belum setup).
Dark Welcome/Onboarding navy-violet-coral terbaca baik. Tidak flat,
tidak sempit, tidak ada kartu kosong/kontrol palsu.

## Bukti
- Screenshot (untracked) `apps/mobile/docs/screenshots/per-fitur/`:
  `03-auth-create-390-light`, `-create-errors`, `-after-register-home`,
  `-duplicate`, `-signin-390-light`, `-signin-wrong`, `-social-390-light`,
  `-forgot-390-light`, `-forgot-submitted`, `-reset-390-light`,
  `-reset-done`, `-signin-offline`, `-signin-1440-light`,
  `-create-1440-light`, `-appearance-dark`, `-signout-confirm-dark`,
  `-corrupt-token`, `-extreme-name`, `-extreme-fix`, `-brute-lock`,
  `01-welcome-390-dark`, `02-onboarding-1-goal-390-dark`.
- API: onboarding server `completed:true, goals:[work],
  experience:intermediate, dailyMinutes:20, interests:[Career,
  Technology], notifications:enabled, microphone:allowed`;
  preferences `reminderTime:21:00, reminders:true,
  marketingConsent:true`. Reset kode operator berhasil; reuse →
  400 INVALID_CODE. Token rusak → banner "Session ended", token
  dibersihkan. Pasca-perbaikan: whitespace password 400 "only
  spaces", email panjang 400, passphrase 201.
- Tes regresi: mobile `tests/pf03Auth.test.ts` 5 tes; Go
  `pf03_test.go` 1 tes (register whitespace/long-email/passphrase).
  `go test ./...` hijau (httpapi 21,1 dtk), `tsc --noEmit` hijau,
  `npm test` penuh hijau 105 tes (termasuk pf01/pf02/pf03).

## Sisa jujur
- Email produksi belum ada: verify/forgot/reset jalur kode manual
  operator, UI menyatakannya di semua layar terkait; layar VerifyEmail
  tidak terjangkau selama `verificationRequired=false`.
- Social sign-in (Google/Apple) belum terhubung; layar menjelaskan
  dan mengarah ke email, tanpa tombol palsu.
- Lockout brute-force server ada (retryAfter → tombol hitung mundur);
  di putaran ini pesan lock persisnya tidak tertangkap bersih di UI
  (akun pulih sebelum teramati) — tidak diklaim terbukti di sini.
- Perangkat fisik/iOS, autofill native, dan prompt biometrik tidak diuji.
