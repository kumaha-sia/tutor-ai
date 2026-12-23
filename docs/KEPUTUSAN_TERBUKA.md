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
| Kombinasi provider voice | Percakapan realtime **Gemini Live** (utama, ±$0.013/mnt) + **OpenAI Realtime mini** (cadangan/kualitas), transport **LiveKit**; **Azure** Pronunciation Assessment; **Cartesia** TTS materi (audio di-cache). Deepgram hanya untuk spike memakai kredit gratis $200 (±2.666 menit @ $0.075/mnt), bukan produksi. ElevenLabs/Vapi/Retell ditolak untuk produksi (terlalu mahal untuk strategi volume), Hume ditolak (API dimatikan). Detail `RISET_PROVIDER_VOICE.md` | 23 Des 2026 |
| Konfigurasi provider di admin | Provider dikonfigurasi **per kemampuan** di admin dashboard (percakapan realtime, pronunciation, TTS materi), bukan satu pilihan untuk semua; backend Go satu interface adapter (mulai/akhiri sesi, webhook usage), mobile tidak tahu provider. Routing/fallback otomatis + paksa pindah dari admin tanpa deploy; pagar biaya per provider (biaya/mnt tercatat, batas belanja harian, beralih ke termurah/menolak sesi saat batas tercapai); API key terenkripsi di server, mobile hanya token sesi berumur pendek; quota dicek Go sebelum sesi dan dipotong dari usage saat sesi berjalan. Bangun interface + konfigurasi sejak awal, isi satu provider dulu sampai terbukti | 23 Des 2026 |
| Strategi harga & ekonomi voice | **Untung kecil di awal, yang penting banyak yang pakai** (keputusan Juragan). Usulan harga pasar Indonesia **$4.99/bulan atau $39.99/tahun**, di bawah pesaing (Speak $17.99/bln, ELSA $19.99/bln, Duolingo Super $9.99–12.99/bln, harga AS Des 2026), quota voice longgar ±300 menit/bulan — masuk akal hanya dengan Gemini Live (pengguna 100 mnt/bln ±$1.30; 300 mnt ±$3.90). Free tier kecil, ±10 menit voice gratis. Angka final dikonfirmasi setelah spike mengukur biaya nyata | 23 Des 2026 |

## Terbuka

Item #4 (ekonomi voice), #8 (harga paket), dan #9 (provider voice) dipindah ke Terkunci 23 Des 2026; penomoran item lain dipertahankan agar rujukan lama tetap valid.

| # | Keputusan | Penanda | Konteks / risiko | Keputusan Juragan |
|---|---|---|---|---|
| 1 | Segmen pengguna: usia, bahasa ibu, negara, use case | `[NEEDS CLARIFICATION]` | Menentukan segalanya; bila ada pengguna di bawah umur, rezim privasi berbeda total padahal produk merekam suara dan membangun learner memory. Harus sebelum kode fitur backend | |
| 2 | MVP cutline: fitur apa yang masuk rilis pertama | `[NEEDS CLARIFICATION]` | 15 domain sekelas tiga produk; rekomendasi audit: satu jalur teks (placement → lesson → feedback AI → progress), voice menyusul sebagai beta | |
| 3 | Konten: scope CEFR awal, jumlah lesson, siapa menulis/memvalidasi, lisensi materi/audio, biaya produksi | `[NEEDS CLARIFICATION]` | Pekerjaan terbesar yang belum direncanakan; sistem konten dirinci dokumen, isinya tidak | |
| 5 | Quota voice di tengah sesi: mekanisme reservasi usage, heartbeat, cutoff saat quota habis | `[NEEDS CLARIFICATION]` | Prinsipnya sudah diputuskan 23 Des 2026 (cek quota di Go sebelum sesi, potong dari usage/webhook saat sesi berjalan, pagar biaya admin); yang masih terbuka entitas reservasi, heartbeat, dan cutoff persisnya — sesi tak berakhir = tagihan provider berjalan | |
| 6 | Peran AI orchestration saat voice live: siapa menginjeksi persona/konteks/memory ke provider, kepemilikan prompt/memory/routing | `[NEEDS CLARIFICATION]` | Bila provider speech-to-speech, jalur orchestration bisa ter-bypass di fitur utama; mekanismenya belum dispesifikasikan | |
| 7 | Bahasa UI: Indonesia, Inggris, atau dua bahasa sejak awal | `[NEEDS CLARIFICATION]` | Brand board berbahasa Inggris, UI reference berbahasa Indonesia; memengaruhi copy 64 layar dan i18n | |
| 10 | Retensi audio/transkrip dan consent perekaman | `[NEEDS CLARIFICATION]` | Bergantung segmen/usia (#1); transkrip jadi bahan assessment | |
| 11 | Service Python/FastAPI benar-benar perlu, atau orkestrasi cukup dari Go | `[ASSUMPTION]` | Asumsi kerja: belum dibangun sampai ada workload yang membuktikan perlu; audit menilai terkunci sebelum bukti | |
| 12 | Queue provider, router/DI Go, akses SQL (sqlc/pgx), deployment + secrets | `[ASSUMPTION]` | Asumsi kerja mengikuti preferensi dokumen (sqlc, modular monolith); diputuskan saat slice backend dimulai | |
| 13 | Matriks device/OS minimum untuk MVP | `[ASSUMPTION]` | Asumsi kerja: mengikuti dukungan Expo SDK 52 saat ini; dikonfirmasi sebelum rilis | |
