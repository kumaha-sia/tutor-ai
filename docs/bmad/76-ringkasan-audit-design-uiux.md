# 76 — Ringkasan Audit Design UI/UX World-Class + Pengguna (26 Des 2026)

BMad banyak agent: 4 audit read-only (69 learner, 70 admin, 71 aksesibilitas/usability,
72 kacamata pengguna), lalu 3 gelombang perbaikan (73 learner, 74 admin, 75 pengguna).
Keputusan design Juragan dipertahankan semua: playful premium violet-coral, 3D Leri,
default light learner, dark premium admin, label "Skor pelafalan", orb Speak tanpa label,
Learning Path tanpa label Current.

## Skor sebelum perbaikan

| Area | Skor /10 |
|---|---|
| Learner keseluruhan | 7,4 |
| Brand/emosi playful, Tutor & Voice, Dark mode | 8,5 |
| Admin keseluruhan | ±6,0 (identitas dark premium 8,0) |
| Aksesibilitas learner / admin | 7,3 / 6,6 |
| Pengalaman pengguna tertimbang | 6,9 (visual/emosi 9, aktivasi & monetisasi tertinggal) |

## Diperbaiki terbukti

- Learner: crash WritingLesson, katalog viewport pertama berisi kursus, CTA rekam
  Pronunciation terlihat, scroll-hint tidak menutupi CTA, kontras disabled/toast/border/
  focus ring, header role + fokus pindah layar, reduced-motion ikut OS, kebocoran EN
  mode ID, Welcome desktop tanpa duplikasi, quick-practice utuh, eyebrow ≥11px,
  switch tappable (doc 73; mobile 233/233 saat itu).
- Admin: Curriculum/KPI overflow, Payments overlap + tabel padat + badge semantik +
  modal refund, chart dua sumbu berlabel, nav mobile berlabel, aria-live root dihapus,
  focus trap modal, h1 judul halaman, kepadatan Users/Payments/Support, bahasa ID
  konsisten (doc 74; admin 34/34 + build).
- Pengguna: bahasa default ikut locale (fallback ID), legal 0.2 + FAQ checkout Midtrans
  jujur (migrasi 0028 idempoten), Home hari pertama satu ajakan + milestone hari pertama,
  Lanjut bicara satu ketuk, DOB Tanggal/Bulan/Tahun manusiawi, harga Premium di viewport
  pertama + framing per hari jujur (doc 75; mobile 241/241, Go semua paket lolos).

Screenshot sesudah: docs/bmad/screenshots-73/, screenshots-74/, screenshots-75/ (gitignored).

## Sisa jujur / menunggu keputusan Juragan

Speaking sebelum akun, trial, kuota gratis 10 menit, streak freeze, loop sosial,
balas support dari admin, MFA admin, persetujuan legal final; haptik/suara UI,
hero fatigue menyeluruh, badge bottom nav. Belum uji perangkat fisik/screen reader/
provider asli. Migrasi 0028 belum jalan di InstaBox.

## Catatan izin jaringan

Juragan menyatakan izin sudah di-allow semua (26 Des 2026) — deploy InstaBox berikutnya
tidak lagi terblokir gerbang other_tcp menurut pernyataan itu; belum diverifikasi dengan
percobaan deploy dalam audit ini, dan deploy tidak dilakukan sesuai arahan.
