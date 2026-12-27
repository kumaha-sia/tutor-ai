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
| Strategi harga & ekonomi voice | **Untung kecil di awal, yang penting banyak yang pakai** (keputusan Juragan). Usulan harga pasar Indonesia **$4.99/bulan atau $39.99/tahun**, di bawah pesaing (Speak $17.99/bln, ELSA $19.99/bln, Duolingo Super $9.99–12.99/bln, harga AS Des 2026), quota voice longgar ±300 menit/bulan — masuk akal hanya dengan Gemini Live (pengguna 100 mnt/bln ±$1.30; 300 mnt ±$3.90). Free tier kecil (angka awal ±10 menit digantikan 27 Des 2026: trial Premium 7 hari sejak daftar, lalu 20 menit sekali saja). Angka final dikonfirmasi setelah spike mengukur biaya nyata. **Diperbarui 25 Des 2026:** harga langganan dikunci **Rp49 ribu/bulan** lewat payment gateway lokal (baris Pembayaran di bawah); harga tahunan dan quota final tetap dikonfirmasi dari biaya voice nyata | 23 Des 2026 |
| Segmen & usia pengguna | **Remaja dan dewasa muda, 16+**. Design playful untuk pengguna muda tetap, tanpa rezim izin orang tua/data anak di bawah 16. Konsekuensi yang wajib dibangun: age gate 16+ saat onboarding, legal/privasi dan rating store untuk 16+, retensi suara/transkrip mengikuti segmen ini (detail retensi tetap item #10) | 25 Des 2026 |
| Cakupan rilis | **Semuanya lengkap dan production ready, bukan sekadar MVP** (keputusan Juragan). Tidak ada cutline rilis ramping: konten, pembayaran, email, push, iOS/Android, admin, dan rumah produksi semua masuk antrean sebelum rilis publik. Rencana berurutan di `docs/bmad/41-rencana-production-ready.md` | 25 Des 2026 |
| Scope kurikulum | **A1 sampai C1 lengkap**. Bukan hanya starter A1 dan bukan berhenti di B1/B2; placement, lesson, assessment, dan vocabulary harus punya materi nyata di tiap level A1–C1 sebelum rilis. Yang masih terbuka: siapa menulis/memvalidasi, lisensi materi/audio, budget produksi (item #3) | 25 Des 2026 |
| Pembayaran | **Payment gateway lokal, Rp49 ribu/bulan** (QRIS/e-wallet/VA/kartu lewat gateway; webhook terverifikasi ke backend mengaktifkan Premium). Catatan aturan store: Play/App Store mewajibkan IAP untuk langganan digital yang dibeli di dalam aplikasi, jadi checkout gateway yang aman diarahkan lewat web dan di aplikasi status Premium yang tampil; keputusan final jalur store diambil saat rilis store | 25 Des 2026 |
| Bahasa UI | **Dua bahasa, Indonesia dan Inggris, bisa diganti pengguna**. UI sekarang Inggris penuh; i18n harus lengkap untuk kedua bahasa di mobile/web (dan copy legal selaras), bukan ±13 key seperti sekarang | 25 Des 2026 |
| Rumah produksi | **VPS sendiri + domain, nanti saat rilis — bukan sekarang**. Selama tahap develop tetap memakai **InstaBox** sebagai rumah tes (koreksi Juragan 26 Des 2026); InstaBox pause idle dan mesin bersama, jadi bukan produksi. Menjelang rilis publik baru pindah ke VPS dengan domain, TLS, backup terjadwal + restore drill, dan deploy reproduksibel dari repo | 25–26 Des 2026 |

| Quota voice di tengah sesi (#5, selesai) | **Selesai terimplementasi** (dicatat 26 Des 2026, audit doc 49): reservasi quota + budget provider sebelum sesi, heartbeat, cutoff saat quota/budget habis, settle dari durasi server untuk sesi live, kill switch admin memutus sesi aktif. Premium ±300 mnt/bulan; angka free lama ±10 mnt/bulan digantikan keputusan aktivasi 27 Des 2026 di bawah. Yang masih menunggu bukan mekanismenya melainkan pengukuran biaya token nyata untuk mengunci quota final terhadap harga Rp49 ribu (Tahap 2 doc 41) | 26 Des 2026 |
| Aktivasi: speaking harus daftar | **Tetap harus daftar dulu sebelum speaking** — tidak ada sesi bicara sebelum akun (keputusan Juragan, sesi keputusan aktivasi). Seluruh permukaan speaking (voice live, pronunciation, TTS, tutor) di balik akun supaya progres dan kuota tersimpan | 27 Des 2026 |
| Aktivasi: trial Premium | **Trial Premium 7 hari sejak daftar**, tanpa kartu dan tanpa tagihan otomatis; berakhir otomatis kembali ke Gratis. Pengguna lama yang belum pernah trial/berbayar mendapatkannya sekali saat kembali (lazy), admin tidak | 27 Des 2026 |
| Aktivasi: kuota gratis | **20 menit sekali saja** sesudah trial berakhir — sekali pakai seumur akun, tidak terisi ulang tiap bulan (menggantikan free ±10 mnt/bulan). Pelajaran tetap tersedia sesudah menit habis | 27 Des 2026 |
| Aktivasi: streak freeze | **Premium 1 streak freeze per bulan, otomatis terpakai** saat melewatkan sehari supaya streak tidak putus; berlaku juga selama trial; tidak menumpuk | 27 Des 2026 |
| Keamanan admin: MFA | **MFA admin ada dan bisa di-on/off oleh admin sendiri** (TOTP + kode pemulihan); bukan wajib permanen — admin yang mengaktifkan wajib memasukkan kode untuk membuka permukaan admin | 27 Des 2026 |
| Legal | **Tanpa pengacara; draf legal yang ada dipakai apa adanya** dan tetap berlabel draf (keputusan Juragan: "Gausah diribeting pake pengacara buat apa"). Item #10 retensi/consent tidak tertutup oleh keputusan ini, hanya finalisasinya ditunda | 27 Des 2026 |

## Terbuka

Item #4 (ekonomi voice), #8 (harga paket), dan #9 (provider voice) dipindah ke Terkunci 23 Des 2026. Sesi keputusan 25–26 Des 2026 memindah #1 (segmen/usia 16+), #2 (lengkap production ready, bukan MVP), scope CEFR #3 (A1–C1 lengkap), dan #7 (UI dua bahasa) ke Terkunci, serta mengunci pembayaran gateway lokal Rp49 ribu/bulan dan rumah produksi VPS + domain. Penomoran item lain dipertahankan agar rujukan lama tetap valid.

| # | Keputusan | Penanda | Konteks / risiko | Keputusan Juragan |
|---|---|---|---|---|
| 3 | Konten: jumlah lesson per level A1–C1, siapa menulis/memvalidasi, lisensi materi/audio, biaya produksi | `[NEEDS CLARIFICATION]` | Scope CEFR sudah terkunci A1–C1 lengkap (25 Des 2026); yang belum: jalur produksi konten (authoring/review/publish), penulis/validator, lisensi, dan budget — pekerjaan terbesar yang belum direncanakan | |
| 6 | Peran AI orchestration saat voice live: siapa menginjeksi persona/konteks/memory ke provider, kepemilikan prompt/memory/routing | `[NEEDS CLARIFICATION]` | Bila provider speech-to-speech, jalur orchestration bisa ter-bypass di fitur utama; mekanismenya belum dispesifikasikan | |
| 10 | Retensi audio/transkrip dan consent perekaman | `[NEEDS CLARIFICATION]` | Segmen sudah terkunci 16+ (25 Des 2026); yang belum: berapa lama audio/transkrip disimpan, default simpan, dan bunyi consent final untuk legal 16+ | |
| 11 | Service Python/FastAPI benar-benar perlu, atau orkestrasi cukup dari Go | `[ASSUMPTION]` | Asumsi kerja: belum dibangun sampai ada workload yang membuktikan perlu; audit menilai terkunci sebelum bukti | |
| 12 | Queue provider, router/DI Go, akses SQL (sqlc/pgx), deployment + secrets | `[ASSUMPTION]` | Asumsi kerja mengikuti preferensi dokumen (sqlc, modular monolith); diputuskan saat slice backend dimulai | |
| 13 | Matriks device/OS minimum untuk MVP | `[ASSUMPTION]` | Asumsi kerja: mengikuti dukungan Expo SDK 52 saat ini; dikonfirmasi sebelum rilis | |

## Catatan penomoran tahap (drift, dicatat 26 Des 2026)

Rencana production-ready doc 41 adalah **Tahap 0–11** (12 tahap),
bukan 1–12. Doc 42 berjudul "Tahap 1" tetapi isinya gabungan
Tahap 0/1 doc 41, dan urutan nyata melompat ke Tahap 4 (kurikulum,
doc 43–45) sebelum Tahap 0 tuntas di mesin yang hidup (audit doc 49
T-4/T-12). Rujukan tahap berikutnya wajib menyebut nomor doc 41
secara eksplisit ("Tahap 3 doc 41") agar tidak ambigu; dokumen lama
tidak ditulis ulang.
