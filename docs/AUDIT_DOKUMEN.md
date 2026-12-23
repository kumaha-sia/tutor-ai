# Audit Dokumen — tutor-ai Implementation Pack

Audit 19 dokumen sumber (23 Des 2026), dibaca menyeluruh. Denominator:
19/19 dokumen. Fondasi engineering koheren; kelemahan utama di definisi
produk, detail kontrak, dan beberapa keputusan terkunci yang mendahului
buktinya. Temuan terurut severitas.

## Kritis

1. **Tidak ada definisi MVP/cutline dan segmen pengguna.** 15 domain
   sekelas gabungan Duolingo + ELSA + tutor voice AI; usia target, bahasa
   ibu, negara, use case tidak dinyatakan. Jika ada kemungkinan pengguna
   di bawah umur, rezim privasinya berbeda total — dan produk ini merekam
   suara + membangun learner memory. Keputusan usia/privasi harus sebelum
   kode fitur.
2. **Konten adalah pekerjaan terbesar yang tidak direncanakan.** Scope
   CEFR + jumlah lesson belum diputuskan; siapa menulis/memvalidasi,
   lisensi materi/audio, biaya produksi — tidak ada. Sistem konten
   direncanakan rinci, isinya tidak sama sekali.
3. **Ekonomi voice kosong.** Tidak ada biaya per menit/sesi, margin,
   batas biaya user gratis, anggaran AI per user/fitur. Target 100 sesi
   voice konkuren tanpa konteks biaya/provider.
4. **Quota voice di tengah sesi tidak punya mekanisme.** Cek hanya saat
   pembuatan sesi; durasi tak diketahui di muka; entitas reservasi usage
   tidak ada padahal 11 menuntut reservasi atomik; tidak ada heartbeat/
   cutoff. Sesi tak berakhir = tagihan provider berjalan.
5. **Peran AI Orchestration (08) selama sesi voice live tidak jelas.**
   Jika provider speech-to-speech, persona/konteks/memory harus diinjeksikan
   saat pembuatan sesi — mekanismenya tidak dispesifikasikan di 07/08;
   agent 08 ter-bypass di jalur utama. Kepemilikan prompt/memory/routing
   (Python vs Go) juga tidak dinyatakan.

## Sedang

6. **Tiga penyajian urutan kerja tidak sepakat:** assessment sebelum AI
   (00) vs sesudah skema AI stabil (16/MP); admin di awal (00) vs Wave 2
   skeleton (16) vs Wave 5 (MP) — padahal publishing dibutuhkan mengisi
   konten Wave 2; kontrak dibekukan Wave 0 (MP) vs langkah 2 (00); QA
   kontinu (00) vs fase akhir (16/MP). Sirkularitas voice↔quota diakui
   16 tapi graph-nya tidak menggambarkannya dan 00/MP tidak menyebutnya.
7. **Lubang kontrak terbesar secara volume:** enum status hampir tidak ada
   di semua entitas; enum CEFR/skill/task_type/feature_code/subject_type
   tidak didefinisikan; entitas voice_sessions/transcripts, placement
   session, reservasi usage, audit log, consent audio, prompt/memory/cost
   store, rubric/report dirujuk tapi tidak didefinisikan; payload per
   event belum ada; versi event hidup di dua tempat (suffix `.v1` dan
   field `event_version`).
8. **Duplikasi yang harus diputuskan:** workflow konten 05 vs 13 (status
   Changes Requested hanya di 13; publish per course atau per exercise;
   endpoint CRUD lesson/exercise + rollback tidak ada); tiga sumber level
   (`current_level` vs baseline vs mastery); daily goal 04 vs 06; rubric
   JSONB 05 vs rubric_id 09; Feedback Analyzer/Vocabulary Extractor 08 vs
   scope 09; usage/cost dicatat 07 vs 11 vs 08 (risiko double-count).
9. **Tanggung jawab tanpa pemilik:** notifikasi/push (device token, API
   registrasi, pengiriman), email transaksional (verifikasi/reset),
   ekspor/hapus akun, retensi per jenis data, moderasi input + triage
   report, feature flag, analitik produk. MFA kontradiktif: "future
   extension" (03) vs "MFA-capable" admin (13).
10. **Freeze kontrak Wave 0 sebelum keputusan pembentuknya** (provider,
    harga/quota, retensi, payment — semua terbuka di 16 §8) membuat
    "freeze" seremonial. Abstraksi adapter voice diremehkan: provider
    beda topologi/turn-taking/event, adapter menyembunyikan API bukan
    perilaku; ADR WebRTC membentuk arsitektur 07, bukan detail Wave 4.
11. **Python service terkunci sebelum bukti kebutuhan.** Tidak ada workload
    konkret di paket yang butuh Python; orkestrasi LLM + provider speech
    bisa dari Go. Menambah service/batas jaringan untuk manfaat belum
    ditunjukkan — berlawanan prinsip anti-prematur dokumen sendiri.
12. **AI evaluation tidak terdefinisi:** golden dataset disebut (15) tanpa
    rubrik, ambang akurasi pronunciation, bahasa/aksen target. Tanpa itu
    acceptance criteria 08/09 berisiko "AI gives good answers".
13. **Reconnect/transkrip voice belum dirancang level protokol:** tidak
    ada endpoint reissue kredensial, penggabungan leg sesi, ketersediaan
    transkrip parsial, confidence per segmen — padahal transkrip jadi
    bahan assessment (STT salah dengar = koreksi kesalahan yang tidak
    dibuat user). Anggaran latensi tidak ada.

## Kecil

14. Hierarki sumber kebenaran tidak menempatkan Master Prompt sendiri;
    merujuk Technical Design v2.0 Go yang belum ada di paket. Tiga dokumen
    "v1.0" saling menggantikan bertanggal sama; 01/16/MIG tanpa header
    versi. Blocker tabel status MP §17 tidak cocok dependency graph 16.
15. Target dashboard P95 2 detik vs API non-AI 500ms tanpa penjelasan.
    Layout infra k8s/terraform vs larangan K8s default. Penamaan
    `content_admin` vs `contentadmin`. Path param camelCase vs `{id}`,
    singular/plural campur, pagination tidak merata, taksonomi error
    hanya satu contoh, idempotency pembuatan sesi voice tidak dinyatakan.
16. PUT profile tapi test menuntut partial semantics. Harga plan dikelola
    sendiri vs harga store terlokalisasi. Challenge harian tanggal global
    vs timezone user. `active_minutes` sumbernya tidak jelas (bisa
    dimanipulasi streak). Lokasi answer key di payload JSONB atau
    terpisah menentukan risiko kebocoran.

## Rekomendasi slice pertama

Jangan mulai dari Wave 0 freeze penuh. Urutan yang didukung ketergantungan
dan risiko:

1. **Keputusan produk minimal dulu:** segmen + usia/privasi, MVP cutline
   (satu jalur: placement → lesson teks → feedback AI → progress, voice
   beta sesudahnya), scope konten awal kecil yang benar-benar bisa
   diproduksi.
2. **Spike provider voice** (barge-in, latensi, webhook transkrip/usage,
   kredensial ephemeral, biaya per menit) — risiko eksternal tertinggi,
   hasilnya membentuk kontrak 07/09/11. Spike, bukan bangun penuh.
3. **Wave 0 ramping:** bekukan hanya enum + konvensi + kontrak slice
   pertama; putuskan Python perlu atau tidak dari bukti spike.
4. **Irisan vertikal teks:** platform (02) → identity (03) → learner (04)
   → konten minimal + admin publish minimal (05/13) → entitlement/quota
   inti termasuk entitas reservasi (11) → learning attempt + assessment
   satu task_type (06/09/08 minimal) → mobile mengikuti. Voice produksi
   sesudah rantai AI-mengusulkan→Go-memvalidasi terbukti.
