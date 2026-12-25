# Per-fitur 01 — Welcome (24 Des 2026, malam WIB)

Stack VM segar: PostgreSQL 55450, API Go build working tree 18190
(migrate+seed+admin bootstrap, health ok), export web API-mode 18191.
Chromium headless (Playwright) 390×844 + 1440×900 + 320×700, light
default; dark pre-auth memang tidak terjangkau pengguna baru (default
light keputusan Juragan, tidak ada toggle di Welcome) — dark Welcome
dibuktikan lewat jalur sign-out di fitur 03. Tidak deploy, tidak push.

## Yang ditelusuri

Splash→Welcome, kedua CTA (Get started / I already have an account),
chip fitur, scroll sampai bawah, klik ganda CTA, back browser, refresh
di Welcome, deep-link `#/auth/Welcome`, hash sampah, API mati saat
fresh load + Retry setelah pulih, banner draft-restored + Start over,
tab keyboard (urutan + focus ring), overflow horizontal 320/390/1440.

## Temuan & perbaikan (0 kritis, 0 tinggi, 2 sedang, 1 rendah)

### PF01-S1 (sedang) Klik ganda "Get started" memilih goal onboarding diam-diam
Klik kedua tembus ke ChoiceRow pertama di layar Goal pada posisi yang
sama: goal terpilih + draft tersimpan tanpa pengguna memilih apa pun
(terbukti: banner "answers were restored" muncul setelah refresh
padahal pengguna tidak pernah menjawab). Perbaikan bersama (berlaku
semua layar): press-guard 350 ms pasca-pergantian layar —
`shouldBlockPressAfterScreenChange` di `domain/format.ts`, ditegakkan
di wrapper `components/pressable.tsx`, di-arm `App.tsx` tiap route
berubah. Tap sah setelah jendela tetap bekerja (terbukti di browser).

### PF01-S2 (sedang) Banner "Connection problem" tidak pernah hilang setelah Retry sukses (signed-out)
`retryBootstrap` jalur sukses tanpa sesi mempertahankan
`offline: s.offline`, jadi banner Retry tetap tampil selamanya walau
server sudah terjangkau dan sesi terkonfirmasi signed-out. Diperbaiki:
`offline: false` pada kedua jalur sukses restore (signed-out dan
verification-required).

### PF01-R1 (rendah) Chip dekoratif tampak seperti pilihan terpilih
"CEFR path" tampil gradient + checkmark persis Chip terpilih di
onboarding, tapi tidak bisa diklik/diubah — kontrol kosmetik palsu.
Diperbaiki: ketiganya kini tag fitur polos berikon (map/mic/flag),
tanpa gaya terpilih.

## Design (screenshot dilihat sendiri)
Playful premium violet-coral terpenuhi: 3D Leri besar, wordmark,
gradient CTA, kartu fitur berikon, tidak flat, tidak sempit, tidak ada
kartu kosong, label seperlunya. 1440: panel kiri brand + kolom konten
tengah, tidak melar. 320: judul membungkus rapi, CTA tetap utuh,
konten scroll di bawah footer sticky dengan chevron hint. Copy jujur
di API-mode ("Your account, synced"); tidak ada copy sample/preview.

## Bukti
- Screenshot (untracked): `apps/mobile/docs/screenshots/per-fitur/`
  `01-welcome-390-light.png`, `-390-light-bottom`, `-390-light-fix`,
  `-1440-light`, `-1440-light-bottom`, `-1440-focus`, `-320-light`,
  `-offline-api`, `-hash-sampah`.
- Verifikasi browser pasca-perbaikan: 8/8 PASS (dblclick tanpa goal
  terpilih, tap sah bekerja, banner restored hanya saat ada jawaban,
  Start over menghapus draft, offline banner jujur, Retry pulih).
- Tes regresi: `apps/mobile/tests/pf01Welcome.test.ts` 6 tes
  (`npm run test:pf01`, masuk `npm test`). `tsc --noEmit` strict hijau.

## Sisa jujur
- Dark Welcome hanya terjangkau setelah pengguna memilih dark saat
  signed-in lalu sign-out (dibuktikan di fitur 03).
- Klaim marketing "AI Voice Feedback / Real-time correction" adalah
  kemampuan produk yang kodenya ada; saat key Gemini belum terkonfigurasi
  sesi voice jujur 503 (bukan copy palsu di layar ini).
- Perangkat fisik/iOS tidak diuji di putaran ini.
