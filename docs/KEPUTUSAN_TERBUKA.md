# Keputusan Terbuka — LERIVO

Daftar keputusan yang belum diambil, dari `docs/AUDIT_DOKUMEN.md` dan
`docs/AUDIT_MOBILE.md`. Penanda:

- `[NEEDS CLARIFICATION]` — keputusan kritis; jangan ditebak, pekerjaan
  yang bergantung padanya menunggu keputusan Juragan.
- `[ASSUMPTION]` — asumsi kerja sementara yang aman; boleh jalan, tapi
  harus dikonfirmasi dan bisa dibatalkan tanpa bongkar besar.

Kolom "Keputusan Juragan" diisi saat keputusan diambil, lalu item
dipindah ke bagian Terkunci.

## Terkunci

| Keputusan | Isi | Tanggal |
|---|---|---|
| Nama brand | **LERIVO** final; `tutor-ai` hanya nama repo, "AI English Companion" nama konsep awal | 23 Des 2026 |
| Urutan kerja | UI mobile lengkap semua layar dulu, data contoh terstruktur seperti kontrak API | 23 Des 2026 |
| Arsitektur inti | Go modular monolith pemilik state kanonis, mobile untrusted, provider di balik adapter (detail `BASE_KNOWLEDGE.md`) | dari implementation pack |

## Terbuka

| # | Keputusan | Penanda | Konteks / risiko | Keputusan Juragan |
|---|---|---|---|---|
| 1 | Segmen pengguna: usia, bahasa ibu, negara, use case | `[NEEDS CLARIFICATION]` | Menentukan segalanya; bila ada pengguna di bawah umur, rezim privasi berbeda total padahal produk merekam suara dan membangun learner memory. Harus sebelum kode fitur backend | |
| 2 | MVP cutline: fitur apa yang masuk rilis pertama | `[NEEDS CLARIFICATION]` | 15 domain sekelas tiga produk; rekomendasi audit: satu jalur teks (placement → lesson → feedback AI → progress), voice menyusul sebagai beta | |
| 3 | Konten: scope CEFR awal, jumlah lesson, siapa menulis/memvalidasi, lisensi materi/audio, biaya produksi | `[NEEDS CLARIFICATION]` | Pekerjaan terbesar yang belum direncanakan; sistem konten dirinci dokumen, isinya tidak | |
| 4 | Ekonomi voice: biaya per menit/sesi, margin, batas gratis, anggaran AI per pengguna | `[NEEDS CLARIFICATION]` | Tanpa ini harga paket dan quota tidak bisa ditetapkan; perlu spike provider untuk angka nyata | |
| 5 | Quota voice di tengah sesi: mekanisme reservasi usage, heartbeat, cutoff saat quota habis | `[NEEDS CLARIFICATION]` | Cek hanya saat sesi dibuat tidak cukup; sesi tak berakhir = tagihan provider berjalan. Entitas reservasi belum ada di dokumen | |
| 6 | Peran AI orchestration saat voice live: siapa menginjeksi persona/konteks/memory ke provider, kepemilikan prompt/memory/routing | `[NEEDS CLARIFICATION]` | Bila provider speech-to-speech, jalur orchestration bisa ter-bypass di fitur utama; mekanismenya belum dispesifikasikan | |
| 7 | Bahasa UI: Indonesia, Inggris, atau dua bahasa sejak awal | `[NEEDS CLARIFICATION]` | Brand board berbahasa Inggris, UI reference berbahasa Indonesia; memengaruhi copy 64 layar dan i18n | |
| 8 | Harga paket, free tier, payment provider, kebijakan app-store | `[NEEDS CLARIFICATION]` | Bergantung ekonomi voice (#4); subscription source of truth belum dipilih | |
| 9 | Provider voice/AI dan bahasa/aksen target | `[NEEDS CLARIFICATION]` | Membentuk arsitektur voice, bukan detail akhir; spike dulu sebelum kontrak dibekukan | |
| 10 | Retensi audio/transkrip dan consent perekaman | `[NEEDS CLARIFICATION]` | Bergantung segmen/usia (#1); transkrip jadi bahan assessment | |
| 11 | Service Python/FastAPI benar-benar perlu, atau orkestrasi cukup dari Go | `[ASSUMPTION]` | Asumsi kerja: belum dibangun sampai ada workload yang membuktikan perlu; audit menilai terkunci sebelum bukti | |
| 12 | Queue provider, router/DI Go, akses SQL (sqlc/pgx), deployment + secrets | `[ASSUMPTION]` | Asumsi kerja mengikuti preferensi dokumen (sqlc, modular monolith); diputuskan saat slice backend dimulai | |
| 13 | Matriks device/OS minimum untuk MVP | `[ASSUMPTION]` | Asumsi kerja: mengikuti dukungan Expo SDK 52 saat ini; dikonfirmasi sebelum rilis | |
