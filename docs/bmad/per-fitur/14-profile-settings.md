# Per-fitur 14 — Profile & settings (24 Des 2026, malam WIB)

Stack VM (API 18190, web 18191, PG), Chromium 390×844 + 1440×900,
light + dark. Tidak deploy, tidak push, screenshot untracked.
Ditelusuri ujung-ke-ujung backend+DB: Profile overview, Edit
profile (nama kosong, email invalid, ganti email, locale),
Learning preferences (goal/topik/accent/correction/difficulty +
refresh), Appearance (light/dark/system + refresh + tersimpan di
server), Language & accessibility (Bahasa Indonesia, teks 130%),
Privacy & data (3 consent toggle + refresh, ekspor password
salah/benar + download file nyata + ekspor kedua 429), Session &
security (daftar device, ganti password salah/mismatch/benar,
login lama 401 login baru 200), Sign out (dialog, refresh tetap
keluar), Delete account (ketik DELETE + password salah/benar,
login sesudah hapus 401), offline reload Profile (snapshot +
banner jujur).

## Temuan & perbaikan (0 tinggi, 3 sedang, 5 rendah)

### PF14-S1 (sedang) Ganti email diam-diam tidak terjadi
Simpan profil dengan email baru menampilkan "Profile saved."
padahal email tidak berubah (belum ada alur re-verifikasi);
toast jujur di AppContext tertimpa toast layar. Perbaikan:
`updateUser` mengembalikan flag emailChanged, layar menampilkan
satu toast jujur "Profile saved. Email change is not available
yet — your sign-in email stays the same." Hint field diselaraskan.

### PF14-S2 (sedang) Daftar device basi sesudah ganti password
Toast bilang "Other sessions were signed out" tapi daftar Devices
tetap menampilkan sesi lain + tombol Revoke. Perbaikan: refresh
bootstrap sesudah ganti password; terbukti daftar jadi
"No other devices."

### PF14-S3 (sedang) Copy 429 ekspor salah sesudah download dipakai
Ekspor kedua hari yang sama: "your previous download link below
is still available" padahal link sekali-pakai sudah diunduh dan
tidak ada link di bawah. Perbaikan copy: "try again tomorrow.
An unused download link stays valid until it expires." Error
ekspor juga tampil 3× (banner+field+toast); toast dibuang.

### PF14-R1..R5 (rendah)
- R1 Badge "Est. Not placed yet (provisional)" dan preview
  Appearance "Level Not placed yet (provisional)" + badge "Not".
  Kini "Level not placed yet" + badge "Not placed".
- R2 Baris Subscription slug mentah "premium · cancelled"
  (temuan PF13-R4) dan badge plan "Pro". Kini nama plan +
  "cancelled, access until period end" / "active", badge Premium.
- R3 "1 topics" → "1 topic"; Goal menampilkan nama goal, bukan
  "N selected".
- R4 Klaim Bahasa Indonesia "Navigation and key headings"
  berlebihan (hanya label tab yang berubah). Copy diselaraskan.
- R5 Error hapus akun bertele-tele ("Account not deleted: Email
  or password is incorrect. Check both and try again. Check your
  password and try again.") → "Account not deleted. <detail>".
  Cancel deletion kini juga mengosongkan field password.

## Design (screenshot dilihat sendiri)

390 light: hero gradien violet-coral + Leri 3D, kartu menu ikon
pastel, terbaca dan tidak sempit. 1440 dark: navy ink, overflow
0. Privacy kartu consent + banner audio jujur. Default LIGHT
terkonfirmasi walau sistem dark; tema tersimpan server-side dan
pulih sesudah refresh.

## Bukti

- Screenshot (untracked): `14-profile-390-light`,
  `14-edit-390-light`, `14-learnprefs-390-light`,
  `14-appearance-390-light/dark`, `14-appearance-refresh-dark`,
  `14-appearance-system`, `14-langa11y-390-light`,
  `14-langa11y-id`, `14-langa11y-130`, `14-privacy-390-light`,
  `14-export-dialog-390-light`, `14-export-ready-390-light`,
  `14-session-390-light`, `14-signoutdelete-390-light`,
  `14-delete-wrong-390-light`, `14-after-delete-390-light`,
  `14-after-signout-390-light`, `14-profile-offline-390-light`,
  `14-profile-1440-dark`, `14fix-profile-390-light`,
  `14fix-email-toast-390-light`, `14fix-session-390-light`.
- Verifikasi ulang sesudah rebuild: toast email jujur tampil;
  preview Appearance bersih; "1 topic"; device lain hilang
  sesudah ganti password; nol pageerror.
- Tes regresi: mobile `tests/pf14Profile.test.ts` 4 tes +
  ekspektasi qa34 diselaraskan; `tsc` hijau; `npm test` penuh
  hijau 25 suite. Tidak ada perubahan server di fitur ini.

## Sisa jujur

- Ganti email belum tersedia (butuh email produksi untuk
  re-verifikasi); dinyatakan di hint + toast, email tidak berubah.
- Bahasa Indonesia baru label tab; sisa UI Inggris, dinyatakan
  apa adanya.
- Push notification belum terhubung (pengaturan tersimpan saja) —
  dibahas di fitur 15.
- Device web tampil generik "Web browser (web)" tanpa nama
  perangkat yang membedakan.
