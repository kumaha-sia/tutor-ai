# 74 — Perbaikan Design Admin LERIVO (dari audit 70 + 71)

Tanggal: 2026-12-26. Peran: BMad Dev. Cakupan: hanya `apps/admin`
(+ laporan ini dan screenshot). Mobile/backend/laporan 69–72 tidak
disentuh. Keputusan dark premium dipertahankan penuh — midnight navy,
gradien violet→magenta→rose, radius besar, glow sama; yang berubah
hierarki, kepadatan, label, dan perilaku aksesibilitas. Tidak ada
commit.

## Yang diperbaiki

### P0 audit 70
1. **Kurikulum: kolom database terpotong** — `.count-table` dikecualikan
   dari `table{min-width:640px}` global (`min-width:0`), header boleh
   wrap, angka rata kanan tabular, grid level min 480px. Kolom
   "Di database" kini utuh di dalam kartu (bukti terukur di bawah).
2. **KPI Ringkasan overflow** — grid 3+2 (baris atas 3 kartu, baris
   bawah Pengguna Premium + Pendapatan lebih lebar), nilai
   `clamp(1.5rem,2.4vw,2rem)` nowrap, `.kpi-sub` tanpa max-width
   (tiga definisi tambalan smoke-test dihapus), sparkline pindah ke
   bawah sub-teks selebar kartu (bukan absolut di pojok).
3. **Pembayaran: tombol menimpa switch** — switch "Aktifkan checkout"
   dan "Simpan konfigurasi" kini dalam `.config-actions` flex
   space-between dengan gap; tombol simpan jadi primer.
4. **Chart dua seri beda skala** — sumbu kanan sungguhan untuk pengguna
   aktif (label oranye), sumbu kiri menit voice (label violet), judul
   sumbu di atas plot, legenda menyebut "(sumbu kiri/kanan)", dan
   catatan eksplisit di bawah chart: dua skala terpisah, tinggi garis
   tidak sebanding. Tooltip/aria-label bahasa Indonesia.

### Shell & hierarki (70 P1-1, 71 C3)
- `h1` = judul halaman (Ringkasan/Analitik/Pengguna/Penyedia AI/
  Pembayaran/Kurikulum/Log Audit/Dukungan), bukan sapaan. Sapaan jadi
  teks kecil hanya di Ringkasan; pencarian pengguna + ekspor laporan
  hanya tampil di Ringkasan (label jujur "Ekspor laporan ringkasan").
- Judul `h2` duplikat per halaman dihapus; deskripsi halaman tetap,
  bagian dalam halaman tetap `h2`, kartu konfigurasi/transaksi `h2`.

### Aksesibilitas (71 A1/A2/B9 + token)
- Nav mobile: setiap tombol punya `aria-label` + `title`, dan label
  teks kini tampil di bawah ikon (grid 4 kolom) — bukan ikon saja.
- `aria-live="polite"` di root `#app` dihapus; live region hanya toast.
- Modal: focus trap Tab/Shift+Tab di dalam dialog, `aria-labelledby`
  ke judul, `aria-busy` saat proses, label submit "Memproses…",
  dialog danger tanpa field memfokuskan Batal (bukan submit).
- Token: `--faint` #767cb0 → #9399c9 (kontras teks kecil naik),
  ujung gradien #f43f5e → #e11d48 (teks putih di atasnya lebih lolos),
  angka tabular global, target `.btn-sm`/segmented min-height 36px,
  icon-btn 40px, `.tiny` 0,82rem.

### Pembayaran (70 P1-3)
- Transaksi jadi tabel padat: Pengguna (+order id), Status, Jumlah
  rata kanan tabular (+refund), Paket·metode, Waktu, Aksi.
- Badge status berwarna semantik + label Indonesia: Lunas (hijau),
  Menunggu/Refund diajukan (kuning), Gagal (merah), Refund
  sebagian/selesai (violet), Kedaluwarsa/Dibatalkan (abu). Status tak
  dikenal tampil apa adanya. Badge konfigurasi ikut semantik.
- Refund lewat Modal sistem sendiri (konteks nominal/email/order +
  konsekuensi webhook/entitlement), `window.confirm` hilang total.
- Semua toast Pembayaran berjenis `ok`/`err` (simpan konfigurasi,
  refund sukses/gagal).
- Enum tidak tampil mentah: `premium_monthly` → "Premium bulanan",
  metode `bank_transfer` → "Transfer bank", filter status berlabel
  Indonesia, pencarian di-debounce 350 ms, input filter berlebar
  terbatas (280/200px) tidak lagi full-width bertumpuk.

### Kepadatan (seperlunya)
- Pengguna: baris ±92px → **66px** terukur (aksi Beri/Cabut sebaris
  nowrap dengan aria-label penuh, padding sel 10px, avatar 34px,
  total voice rata kanan, tanggal nowrap).
- Pembayaran: kartu-per-transaksi → baris tabel (lihat di atas).
- Dukungan: kartu pesan padding 16→12px, jarak antar kartu 12→8px,
  badge status semantik berlabel Indonesia (Diterima/Diproses/…).

### Konsistensi bahasa admin (70 P1-10, 71 C1)
Aturan: **UI bahasa Indonesia; istilah teknis baku tetap** (API key,
webhook, refund, checkout, gateway, voice, event, push, kill switch,
fallback, Client/Server Key Midtrans, nama model/penyedia).
Nav/judul/KPI/tabel/form disapu: Users→Pengguna, Payments→Pembayaran,
Curriculum→Kurikulum, Support→Dukungan, AI Providers→Penyedia AI,
Analytics→Analitik, Audit Log→Log Audit, Dashboard→Ringkasan,
Grant/Revoke→Beri/Cabut, Validate/Import→Validasi/Impor,
Lesson/Vocabulary/Pronunciation→Pelajaran/Kosakata/Pelafalan,
capability→kapabilitas (badge enum mentah di judul kapabilitas
dihapus), budget→anggaran, cost→biaya, priority→prioritas,
Free→Gratis, learner→Pembelajar, funnel→corong aktivasi,
consent→persetujuan. Label domain yang berubah diikuti penyesuaian
ekspektasi tes (`curriculumModel`, `analyticsModel`).

## Bukti & verifikasi

- `npm test` di `apps/admin`: **34/34 lulus**. `npm run typecheck`
  bersih. `npm run build` sukses (dist 310 kB JS / 96 kB gzip).
- Screenshot sesudah di `docs/bmad/screenshots-74/` (8 file:
  dashboard, payments, payments-refund-modal, curriculum, users,
  support, dashboard-mobile, payments-mobile), diambil dari build
  statis + server seed lokal peniru kontrak API yang sama dengan
  audit 70 (data contoh realistis, bukan backend Go nyata; token
  seed hanya di salinan `/tmp`).
- Pemeriksaan browser terprogram (Playwright, viewport 1440×1100 dan
  390×900) pada seed yang sama:
  - `h1` per halaman = judul halaman; `aria-live` root = tidak ada;
    overflow horizontal dokumen = 0 di desktop & mobile.
  - KPI: kelima nilai overflow 0 (Pendapatan Rp1.715.000 di kartu
    550px; kartu atas 361px).
  - Kurikulum: tabel 504px di dalam kartu 550px, tepi kanan kolom
    terakhir 23px di dalam tepi kartu — tidak terpotong.
  - Badge pembayaran terbaca semantik (ok/warn/bad/info/plain sesuai
    status); modal refund terbuka dengan fokus awal di Batal, 5× Tab
    tetap di dalam dialog (trap bekerja), Escape menutup.
  - Toast simpan konfigurasi tampil sebagai `toast ok`.
  - Nav mobile: 8/8 tombol ber-`aria-label` dan label teks tampil.
  - Baris Pengguna 66px.
- Belum terverifikasi: backend Go nyata, screen reader sungguhan
  (VoiceOver/TalkBack), dan perangkat fisik — sama seperti batasan
  audit 70/71. Temuan audit di luar daftar tugas ini (drawer detail
  pengguna, kartu penyedia dilipat, filter log audit/dukungan,
  ringkasan analitik, skeleton, self-host font) **tidak** dikerjakan
  di slice ini.
