# 49 — Audit Kesesuaian Keputusan Terkunci + Rencana Production-Ready

Tanggal: 26 Desember 2026. Metode: BMad read-only di HEAD lokal `a58d9d2`
terhadap `docs/KEPUTUSAN_TERBUKA.md`, `docs/bmad/40–45`,
`docs/SCOPE_CONTRACT.md`, `docs/SECURITY_GATE.md`, implementation-pack
(05/11/13 seperlunya), dan kode nyata `apps/mobile`, `apps/admin`,
`services/api`, `content/curriculum`, `deploy/`, `.github/`.
Tidak ada kode diubah, tidak ada deploy, tidak commit. "Terbukti" =
terlihat di kode/file pada HEAD ini; klaim QA doc 42–45 dikutip apa
adanya, tidak diverifikasi ulang (tidak menjalankan test suite).

Catatan penomoran: rencana doc 41 adalah **Tahap 0–11** (12 tahap),
bukan 1–12. Doc 42 berjudul "Tahap 1" tetapi isinya Tahap 0/1 doc 41 —
penamaan ini sudah menimbulkan kebingungan rujukan dan sebaiknya
diselaraskan di dokumen berikutnya.

## Vonis satu kalimat

Keputusan yang sifatnya identitas dan isi (brand/icon/wordmark,
default light, kurikulum A1–C1 sebagai file) **sudah terpenuhi**;
keputusan yang sifatnya gerbang rilis (age gate 16+, gateway lokal
Rp49 ribu, UI dua bahasa, provider lengkap, lengkap production-ready)
**belum terpenuhi satu pun secara utuh**, dan urutan pengerjaan nyata
melompat ke Tahap 4 (kurikulum) sementara Tahap 0 belum tuntas di
mesin yang hidup — jadi status jujurnya tetap sama seperti definisi
selesai doc 41: mesin jauh, gerbang rilis belum lengkap.

## Tabel kesesuaian keputusan terkunci

| Keputusan terkunci | Status | Bukti / pelanggaran |
|---|---|---|
| Brand LERIVO final, `tutor-ai` hanya nama repo | ✅ Terpenuhi | `apps/mobile/app.json` name/slug LERIVO/lerivo; README LERIVO. Sisa: module Go `github.com/kumaha-sia/tutor-ai` — itu nama repo, sesuai keputusan |
| Icon mascot ref 1 + wordmark chunky violet→coral, O speech-bubble | ✅ Terpenuhi (di kode/aset) | `apps/mobile/src/components/ui.tsx` BrandSymbol/Wordmark memakai ekstraksi referensi (`lerivo-symbol.png`, `lerivo-wordmark.png` + varian dark); icon/adaptive/splash/favicon turunan ekstraksi sama di `assets/brand/`. Tidak diverifikasi visual ulang di audit ini |
| Default light, dark/system manual dihormati | ✅ Terpenuhi | `apps/mobile/src/theme/tokens.ts` `DEFAULT_THEME_MODE='light'`, `resolveThemeMode` hanya dark bila dipilih/system; komentar mengutip keputusan 24 Des |
| Arsitektur Go modular monolith, mobile untrusted, provider di balik adapter, key server-only | ✅ Terpenuhi | `services/api` pemilik state/quota/scoring; adapter `internal/voiceprovider` (baru Gemini); key terenkripsi write-only di admin (doc 40) |
| Segmen 16+ (age gate, legal/rating 16+, tanpa rezim <16) | ❌ Belum — dilanggar oleh ketiadaan | Onboarding (`screens/onboarding.tsx`: goal→daily→topics→experience) tidak menanyakan usia/tanggal lahir; tidak ada age gate di mobile maupun backend (grep age/birth/usia kosong di jalur registrasi). Legal masih `0.1-draft` (`migrations/0005`), menyebut "beta", belum menyebut 16+. Rating store belum ada (belum ada rilis store) |
| Lengkap production ready, bukan MVP | ❌ Belum (sesuai rencana, belum waktunya) | Definisi selesai doc 41 mensyaratkan Tahap 0–11 terbukti; baru sebagian Tahap 0/1 (di VM) dan sebagian Tahap 4. Ini bukan pelanggaran selama tidak diklaim rilis — tetapi README dan SCOPE_CONTRACT memberi kesan lebih selesai dari nyata (lihat Temuan T-6) |
| Kurikulum A1–C1 lengkap | ⚠️ Sebagian besar, belum "lengkap" penuh | File nyata terverifikasi audit ini: 5 file, per level 4 modul/12 lesson/60 vocab/20 pronunciation/20 soal assessment (total 60 lesson, 300 vocab, 100 pron, 100 assessment) + importer idempoten + admin Curriculum + arsip seed (doc 43–45). Belum: workflow Draft→Review→Approved→Published + role Author/Reviewer/Publisher (pack 05/13) — impor langsung terbit; listening/speaking/writing lesson masih MCQ/transkrip, tanpa aset audio; scenario tutor & frasa per level tidak bertambah dari seed (6 scenario lama); validasi CEFR eksternal/lisensi/budget item #3 belum diputuskan; kedalaman 12 lesson/level diakui doc 45 bukan silabus penuh |
| Pembayaran gateway lokal Rp49 ribu/bulan | ❌ Belum — harga di kode masih keputusan lama | Nol integrasi gateway (grep midtrans/xendit/qris/checkout pembayaran kosong); checkout jujur "not available yet" (`screens/subscription.tsx`). Seed plan masih USD: premium 499 minor, annual 3999, currency default `USD` (`store.go`, `migrations/0001`). Jebakan Tahap 7: `priceLabel` (`progress.go`) memformat semua mata uang `%.2f`, jadi IDR akan tampil "Rp 49000.00" bila diisi 4.900.000 minor — perlu keputusan minor-unit IDR (nol desimal) sebelum gateway |
| Harga/quota: ±300 mnt Premium, ±10 mnt free, untung kecil volume besar | ⚠️ Quota sesuai, harga tidak, ekonomi belum terverifikasi | Seed: free 600 dtk (10 mnt), premium/annual 18.000 dtk (300 mnt) — persis keputusan. Tetapi harga tampil $4.99/$39.99, bukan Rp49 ribu; biaya nyata per menit dari token usage belum diukur untuk mengunci quota vs Rp49 ribu (Tahap 2 belum jalan), walau `usageMetadata` Gemini sudah dicatat (`voice_stream.go`) |
| UI dua bahasa ID/EN bisa diganti | ❌ Belum — masih ±13 key | `apps/mobile/src/i18n/strings.ts` persis 13 key (tab + greeting + 4 heading), komentar file sendiri: "full localization is a documented gap". Pilihan bahasa ada di pengaturan tetapi subtitle-nya jujur: "Tab labels in Bahasa Indonesia; the rest of the UI stays English for now". Legal Indonesia, UI Inggris, pesan server Inggris — campuran persis yang dilarang keputusan |
| Develop di InstaBox, VPS + domain nanti saat rilis | ⚠️ Keputusan dihormati, eksekusi tertahan | Tidak ada provisioning VPS prematur (benar). Tetapi InstaBox masih menjalankan build lama pra-audit yang publik (doc 42: health 200, build lama), deploy artefak baru terblokir gerbang jaringan `other_tcp` Deny. Jadi "develop di InstaBox" saat ini berarti URL publik ≠ kode HEAD — risiko yang Tahap 0 justru mau hilangkan |
| Provider: Gemini Live utama + OpenAI Realtime mini fallback, LiveKit, Azure pronunciation, Cartesia TTS; Deepgram spike saja | ⚠️ Gemini nyata, sisanya baris seed | Satu-satunya adapter terkompilasi: `voiceprovider/gemini.go`. OpenAI/Azure/Cartesia hanya baris `provider_configs` seed + label jujur "Adapter belum dibangun" di admin — routing fallback ke OpenAI tidak pernah bisa terjadi (admin.go: provider tanpa adapter bukan fallback). LiveKit belum dibangun (deviasi sadar doc 09 §11, konsisten). Deepgram/ElevenLabs/Hume tidak ada di kode — sesuai penolakan. Konfigurasi per kemampuan + pagar biaya + kill switch sudah ada (doc 40) |
| Urutan kerja lama: UI lengkap dulu | ✅ Selesai historis | 64 layar + web + admin; tidak lagi relevan sebagai antrean |

## Status nyata Tahap 0–11 vs klaim dokumen

| Tahap doc 41 | Klaim dokumen | Status nyata di HEAD `a58d9d2` |
|---|---|---|
| 0 Amankan yang hidup | Doc 42: selesai terbukti di VM, deploy terblokir | ⚠️ **Sebagian.** `?api=` produksi mati ✅, artefak `deploy/` lengkap ✅, backup+restore drill di VM ✅, README disegarkan (tapi sudah basi lagi, T-6). Belum: deploy ke InstaBox / matikan URL lama ❌ (build rentan masih publik), backup terjadwal di mesin + offsite/alert ❌, image Docker belum pernah dibuild (Docker tak ada di VM) ❌, segarkan SCOPE_CONTRACT/BASE_KNOWLEDGE ❌ |
| 1 Develop InstaBox; observability, load test, rotasi kunci | Doc 42 menggabung 0/1 | ❌ **Belum mulai** di luar artefak deploy. Log `slog` ada, tetapi metrics/alert (termasuk alert biaya & backup) tidak ada — `deploy/README.md` sendiri menyatakan belum termasuk. Load test, kesadaran multi-instance (rate limiter + registry voice in-memory), rotasi JWT/AES: tidak ditemukan |
| 2 Hidupkan kredensial (key Gemini via admin, SMTP+SPF/DKIM+465, ukur biaya nyata) | — | ❌ **Belum.** SMTP hanya STARTTLS (`auth_recovery.go`), implicit TLS 465 belum; verifikasi/reset mandiri bergantung kredensial yang belum masuk; pengukuran biaya per menit untuk kunci quota/harga belum dilakukan |
| 3 Age gate, legal, retensi 16+ | — | ❌ **Belum.** Age gate tidak ada; legal `0.1-draft`; retensi: perilaku server ada (session-only ditegakkan saat sesi tutup, 30-days dipurge, default tersimpan sampai dihapus — `privacy.go`/`voice.go`) tetapi keputusan #10 belum dikunci dan copy consent belum final 16+; register masih 409 enumerasi email (`auth.go:256`) |
| 4 Jalur konten + kurikulum A1–C1 | Doc 43–45: jalur + isi + QA selesai | ⚠️ **Paling maju, belum penuh.** Authoring JSON tervalidasi + importer + endpoint/admin UI + 5 level isi + QA adversarial 400 soal ✅. Belum: workflow review/role/rollback versi (rollback = impor ulang file lama), exercise audio nyata, scenario per level, keputusan #3 (penulis/validator/lisensi/budget), seed demo mobile masih 7 course contoh ≠ katalog API 5 course (terlabel demo, tetap belum diselaraskan seperti diminta tahap ini) |
| 5 Learning engine adaptif | — | ❌ **Belum.** Tidak ada mastery/confidence/SRS/learning plan/reason-code di kode (grep kosong selain copy); placement satu tes masih menggerakkan level; offline hanya banner, tanpa unduh lesson. README mengklaim "learning engine adaptif" — klaim melebihi kode (T-6) |
| 6 Voice & provider lengkap | — | ❌ **Belum** selain fondasi Gemini + quota reservasi/heartbeat/cutoff yang sudah jalan. Adapter Azure/Cartesia/OpenAI, post-session feedback terstruktur, learner memory diinjeksi, reconnect/resume: tidak ada. Item #5 quota secara implementasi selesai tetapi masih tercatat "terbuka" di register; item #6 orchestration belum diputuskan |
| 7 Pembayaran gateway Rp49 ribu | — | ❌ **Belum mulai.** Lihat tabel keputusan; termasuk jebakan format IDR |
| 8 UI dua bahasa lengkap | — | ❌ **Belum mulai.** 13 key i18n |
| 9 Push + analitik + social login | — | ❌ **Belum.** Nol FCM/APNs/device token; analitik: consent dicatat tetapi tidak ada event taxonomy/funnel/cohort/crash reporting; social login belum diputuskan/dibangun |
| 10 Platform Android/iOS + admin produksi | — | ❌ **Belum.** iOS: tidak ada direktori `ios/`, tidak ada `bundleIdentifier` di `app.json`, modul audio iOS tidak ada. Android: `com.lerivo.app` masih asumsi di `app.json`, izin sudah ramping (RECORD_AUDIO + MODIFY_AUDIO_SETTINGS) ✅, tetapi APK terkini/uji HP fisik/signing produksi belum. Admin: satu role `admin`, tanpa MFA/step-up (grep kosong), audit belum append-only |
| 11 CI + SECURITY_GATE + QA akhir | — | ❌ **Belum.** CI hanya API (`.github/workflows/api.yml`, path-filter `services/api/**`); admin/mobile tidak ter-CI, tanpa govulncheck/secret scan/contract test; run hijau di GitHub belum terbukti (clone ini bahkan tanpa remote terkonfigurasi, jadi status remote tidak bisa diverifikasi dari sini). `SECURITY_GATE.md`: **0 dari 25 item tercentang** |

## Temuan berperingkat severity

### Kritis

- **T-1. Build lama pra-audit masih publik di InstaBox** sementara
  perbaikan menumpuk di lokal (HEAD sudah 5 commit kurikulum di atas
  artefak deploy). Ini persis risiko Tahap 0 dan satu-satunya temuan
  yang memburuk setiap hari dibiarkan. Blocker-nya izin jaringan
  `other_tcp` (doc 42), bukan kode.
- **T-2. Age gate 16+ tidak ada** padahal keputusan terkunci dan
  produk merekam suara + transkrip. Setiap pengguna baru yang masuk
  sebelum Tahap 3 memperbesar utang legal/privasi (akun yang mungkin
  <16 tanpa catatan usia).
- **T-3. Tidak ada jalur uang**: gateway Rp49 ribu belum dibangun dan
  harga di kode masih USD lama. Selama ini Premium hanya grant manual;
  keputusan harga terkunci belum tercermin di satu baris kode pun.

### Tinggi

- **T-4. Urutan rencana dilanggar secara sadar tapi tanpa catatan
  keputusan**: doc 41 mensyaratkan tahap selesai terbukti berurutan,
  praktiknya Tahap 4 dikerjakan (43–45) sebelum Tahap 0 tuntas di
  mesin, Tahap 2/3 belum disentuh. Kurikulum memang tidak bergantung
  deploy, jadi hasil kerjanya sah — tetapi tidak ada dokumen yang
  menyatakan lompatan ini disetujui, sehingga "tahap berikutnya"
  menjadi ambigu.
- **T-5. Provider fallback yang terkunci belum nyata**: OpenAI/Azure/
  Cartesia hanya konfigurasi seed berlabel jujur. Label jujur itu
  benar, tetapi berarti janji "fallback otomatis" keputusan 23 Des
  belum bisa terjadi; kegagalan/budget Gemini = sesi ditolak, bukan
  pindah provider.
- **T-6. Dokumen register kembali basi dua arah** (pengulangan doc 40
  #22): `SCOPE_CONTRACT.md` masih melarang web learner yang kini hidup
  dan menyebut dependensi backend/provider "belum disetujui";
  `README.md` masih menyatakan "isi kurikulum masih starter A1"
  (sudah A1–C1) sekaligus mengklaim "learning engine adaptif" (belum
  ada); `BASE_KNOWLEDGE.md` membeku 23 Des; item #5 quota sudah
  terimplementasi tapi masih "terbuka", sebaliknya keputusan provider
  terkunci tanpa catatan adapter belum dibangun di register itu
  sendiri. SCOPE_CONTRACT juga belum mencatat `apps/admin/`,
  `services/api/`, `content/`, `deploy/` sebagai jalur yang boleh
  diubah — pekerjaan sah terakhir secara harfiah di luar kontrak.
- **T-7. SECURITY_GATE 0/25** dan CI sempit: gerbang rilis belum
  pernah dilalui item per item, padahal sebagian isinya sudah
  terpenuhi kode (auth rotasi, quota atomik, answer key tidak bocor).
  Tanpa pencatatan bukti, status keamanan tidak bisa dibedakan dari
  belum dikerjakan.

### Sedang

- **T-8. i18n 13 key** vs keputusan dua bahasa penuh; copy legal ID
  vs UI EN. Pekerjaan Tahap 8 besar (64 layar + pesan server + legal)
  dan belum ada fondasi string extraction selain 13 key itu.
- **T-9. Kurikulum "lengkap" secara struktur, tipis secara kedalaman**:
  12 lesson/level, listening tanpa audio, jawaban benar terpanjang
  34–64% soal (doc 45), belum validasi CEFR eksternal, item #3
  (validator/lisensi/budget) masih terbuka — keputusan scope terpenuhi
  nominal, kualitas setara kursus komersial belum dan diakui jujur.
- **T-10. Retensi transkrip berjalan tanpa keputusan terkunci** (#10):
  default simpan-sampai-dihapus adalah keputusan de facto yang belum
  pernah disahkan; UI, consent, dan legal draft belum selaras final.
- **T-11. Jebakan minor-unit IDR** di `priceLabel` dan seed plan USD:
  harus diputuskan di awal Tahap 7, bukan ditemukan saat checkout
  hidup. Harga tahunan Rp juga belum diputuskan.
- **T-12. Penomoran tahap drift** (0–11 vs "Tahap 1" doc 42 vs
  pertanyaan 1–12) dan clone tanpa remote: state lokal/remote/
  ter-deploy makin sulit disebut terpisah secara akurat.

### Rendah

- **T-13.** Sisa seed lama masih terjangkau di luar katalog
  (vocab A1 64 vs 60 file, pronunciation 104 vs 100 — doc 45);
  seed demo mobile 7 course belum diselaraskan katalog nyata.
- **T-14.** Item terbuka #11 (Python/FastAPI) dan #12 (queue/router/
  sqlc) sudah terjawab de facto oleh implementasi Go tanpa Python —
  register belum menutupnya; #13 matriks device belum dikonfirmasi.

## Antrean berikutnya yang disarankan

Urutan mengikuti ketergantungan doc 41, dengan lompatan Tahap 4 yang
sudah terjadi diakui apa adanya:

1. **Tutup Tahap 0 di mesin** (butuh Juragan: izin `other_tcp` Ask /
   akses SSH jalur aman): deploy artefak `deploy/` + kurikulum ke
   InstaBox atau matikan URL lama; buktikan `compose build/up` +
   `nginx -t` di mesin ber-Docker; pasang timer backup + satu restore
   drill di mesin; verifikasi URL publik = build baru.
2. **Segarkan register sekali jalan** (murah, menghentikan sumber
   kebenaran palsu): SCOPE_CONTRACT (web learner, admin, services,
   content, deploy), README (kurikulum A1–C1, hapus klaim adaptif),
   KEPUTUSAN_TERBUKA (tutup #5 sesuai implementasi, catat adapter
   belum dibangun, tutup #11/#12 de facto), samakan penomoran tahap.
3. **Tahap 3 yang tidak butuh kredensial**: age gate 16+ di onboarding
   + penolakan <16 sebelum akun dibuat; kunci keputusan retensi #10
   lalu selaraskan consent/UI/server; register anti-enumerasi.
   (Legal final dua bahasa menyusul Tahap 8, tetapi bunyi 16+/retensi
   dikunci sekarang.)
4. **Tahap 2 saat kredensial siap** (Juragan: key Gemini via admin,
   SMTP + domain): buktikan key terenkripsi → sesi asli di InstaBox,
   email mandiri hidup (+465), ukur biaya nyata/menit → kunci quota
   final terhadap Rp49 ribu dan harga tahunan.
5. **Tahap 7 pembayaran** sesudah angka Tahap 2: putuskan minor-unit
   IDR dulu, lalu gateway lokal checkout web + webhook terverifikasi
   + refund/rekonsiliasi; harga tampil Rp49 ribu, USD pensiun.
6. **Tahap 6 provider** berurutan nilai: Azure pronunciation (skor
   nyata) → OpenAI fallback (janji terkunci) → Cartesia TTS + cache;
   post-session feedback + learner memory + keputusan #6 di sini.
7. **Tahap 5 lalu 8 lalu 9**: learning engine adaptif (mastery/SRS/
   plan/offline unduh), i18n penuh ID/EN, push + analitik server-side.
8. **Tahap 10–11 menjelang rilis**: Android AAB + uji HP fisik, iOS
   penuh, admin MFA/role/audit append-only, CI admin+mobile+scan
   hijau terbukti, SECURITY_GATE dilalui berbukti, baru VPS + domain.

Yang masih butuh Juragan: izin jaringan/akses InstaBox (1), keputusan
retensi #10 dan validator/lisensi/budget konten #3 (3), key Gemini +
SMTP/domain (4), akun payment gateway + harga tahunan (5), identitas
rilis final + akun store (8). VPS/domain tetap nanti saat rilis,
sesuai keputusan — tidak dimajukan.

## State

Lokal `a58d9d2` (kurikulum A1–C1 + QA doc 45 di atas artefak deploy
doc 42); clone audit ini tanpa remote terkonfigurasi sehingga state
remote tidak diverifikasi; InstaBox masih build lama pra-audit
(doc 42, tidak dicek ulang dari sini). Tiga state tetap berbeda.
Laporan ini satu-satunya file yang ditulis; tidak ada commit.
