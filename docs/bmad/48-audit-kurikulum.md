# 48 — Audit kurikulum A1–C1 (read-only)

Tanggal: 26 Des 2026. HEAD `a58d9d2`. Area: `content/curriculum/*.json`
(a1–c1), validator + importer `services/api/internal/curriculum/`,
CLI `curriculum validate|import`, dan jalur skor assessment yang
menafsirkan hasilnya. Tidak ada kode/konten yang diubah; laporan ini
satu-satunya tulisan. Temuan yang sudah diakui doc 45 ditandai
*(doc 45)* — sisanya baru.

## Metode & bukti dasar

- **Semua 400 soal dibaca satu per satu** (300 lesson + 100
  assessment) beserta opsi, kunci, dan explanation; 60 body lesson,
  300 vocabulary, 100 frasa pronunciation juga dibaca.
- **Analisis programatik** atas kelima JSON: distribusi posisi kunci,
  panjang opsi benar vs distraktor, duplikasi prompt/kata/frasa/slug,
  overlap assessment↔lesson/body, vocab yang tidak muncul di
  body/soal levelnya, hitungan skill, stimulus Listen/Read.
- **Validator/CLI dijalankan**: `go test ./internal/curriculum/`
  hijau (11 test; test import yang butuh DB ter-skip tanpa
  `TEST_DATABASE_URL`). `go run ./cmd/api curriculum validate`
  **gagal sebelum memvalidasi** — lihat K-10. Jadi keberhasilan
  validate atas file saat ini dibuktikan lewat unit test validator +
  parse/cek programatik independen, bukan lewat CLI.
- Struktur terkonfirmasi sama dengan doc 45: per level 4 modul,
  12 lesson, 60 soal lesson, 60 vocab, 20 pronunciation,
  20 soal assessment; semua soal 4 opsi.

## Ringkasan angka

| Level | Kunci lesson (idx 0/1/2/3) | Kunci assessment | Benar terpanjang unik | Rata-rata panjang benar vs distraktor | Body total | Vocab tak terjangkar* |
|---|---|---|---|---|---|---|
| A1 | 13/22/13/12 | 5/5/5/5 | 27/80 (34%) | 16,0 vs 13,3 | 1.319 kata | 10/60 |
| A2 | 18/19/14/9 | 5/5/5/5 | 39/80 (49%) | 19,8 vs 14,3 | 1.341 kata | 13/60 |
| B1 | 12/18/19/11 | 5/5/5/5 | 50/80 (62%) | 25,9 vs 17,2 | 1.328 kata | 13/60 |
| B2 | 14/16/11/19 | 5/5/5/5 | 51/80 (64%) | 23,2 vs 13,7 | 1.666 kata | 15/60 |
| C1 | 11/18/18/13 | 5/5/5/5 | 49/80 (61%) | 20,6 vs 11,3 | 1.715 kata | 9/60 |

\* kata tidak muncul di body maupun soal levelnya sendiri.
Total: benar terpanjang unik **216/400 (54%)**; di 61/400 soal opsi
benar >2,2× rata-rata panjang distraktornya. Prompt unik 377/400
(duplikat hanya stem generik "Choose the correct sentence." dsb.).
Vocab 300 kata unik lintas level, frasa pronunciation 100 unik,
slug lesson 60 unik — tidak ada duplikasi persis yang tersisa.

**Kunci jawaban: tidak ditemukan satu pun kunci yang salah dari 400
soal.** Yang ada adalah 3 soal ambigu (K-06). Ini kekuatan nyata
konten ini dan konsisten dengan klaim doc 45.

---

## Temuan berperingkat

### Tinggi

**K-01. `estimatedLevel` assessment tidak relatif terhadap level
yang diuji dan mentok di B2.**
`levelForScore` (`assessment_independent.go:633-645`) memetakan
skor mentah ke label yang sama untuk semua tipe assessment:
≥90% → "B2", ≥75% → "B1", ≥55% → "A2", ≥35% → "A1". Akibatnya
learner yang menyelesaikan **assessment A1 dengan 90% diberi label
estimasi B2**, dan yang menyelesaikan **assessment C1 dengan 100%
juga hanya "B2"**. Label ini ditampilkan sebagai hasil resmi
(`estimatedLevel` di respons submit). Ini menyesatkan dua arah dan
merusak makna assessment per level yang baru dibangun: skor
assessment level-X tidak bisa ditafsirkan sebagai bukti level
apa pun selain "persentase soal level-X yang benar". Perbaikan
konseptual: estimasi harus relatif (mis. lulus level yang diuji
pada ambang tertentu) atau label dihapus untuk tipe `level-*`.

**K-02. Skill listening/speaking/writing/reading diukur tanpa
konstruknya — semua MCQ pengenalan, dan skema authoring memang
tidak bisa mengekspresikan yang lain.** *(doc 45 mengakui gejalanya;
akar skema/importer ini belum dicatat)*
Dari 400 soal: speaking 91, listening 59, writing 53, reading 55 —
semuanya pilihan ganda memilih frasa/konsep yang benar. Skema JSON
tidak punya field audio, passage, transcript, atau tugas produksi;
importer meng-hardcode `kind='multiple-choice'`
(`import.go`, insert `assessment_questions`) padahal tabel DB
mendukung `fill-in/matching/listening/reading/spoken/writing` plus
kolom `passage`/`transcript` (migrasi 0008) yang tidak pernah diisi
jalur kurikulum. Di assessment B2 dan C1 bahkan tidak ada stimulus
sama sekali: 0 prompt "Listen:"/"Read:" (A1–B1 masing-masing 3+3,
itu pun transkrip tertulis di prompt), sementara skill-nya tetap
dilabeli listening (B2 3, C1 2) dan reading (B2 4, C1 7) dan masuk
`skillScores`. Skor "listening 100%" dari membaca transkrip adalah
klaim yang tidak valid; produksi speaking/writing tetap sepenuhnya
bergantung fitur voice/writing di luar kurikulum, tanpa kaitan
skor ke lesson.

**K-03. Kedalaman per level jauh di bawah label CEFR-nya —
terutama B2/C1.** *(doc 45)*
Per level: 12 lesson, durasi turunan importer 9 menit/lesson =
**108 menit per level, 9 jam untuk seluruh A1–C1**; total teks
body 1.319–1.715 kata per level (7.369 kata se-kurikulum); 60 kata
vocab; 20 soal assessment. Sebagai pembanding kasar, silabus CEFR
komersial lazimnya ratusan jam terbimbing dan ribuan kata per
level. C1 paling tipis secara tuntutan bahasa: median prompt
4 kata, opsi benar rata-rata 20,6 karakter, satu-satunya lesson
grammar (`c1-ethics-in-society`) mengulang modal must/should yang
sudah diajarkan di A2 (`a2-rules-advice`), dan soal-soalnya menguji
pemahaman konsep lesson (warrant, free-riding) bukan produksi/
pemahaman bahasa C1. Topiknya memang lanjut; bahasanya B1–B2.
Label "C1 Advanced" di course akan mengecewakan learner yang
membandingkannya dengan ujian C1 nyata. Minimal perlu disclaimer
"jalur inti" di deskripsi course, bukan hanya di doc internal.

**K-04. Isyarat "opsi terpanjang = benar" sistematis di B1–C1.**
*(doc 45)* Benar terpanjang unik: B1 62%, B2 64%, C1 61% (A1 34%,
A2 49%). Di C1, 22/80 soal opsi benarnya >2,2× rata-rata distraktor
(mis. `c1-sustainable-futures` q2 "minerals, electricity, recycling"
vs "no energy/nothing/only roads"; assessment C1 q7 rasio 4,33).
Learner test-wise bisa melewati ambang tanpa paham materi, dan ini
berinteraksi dengan K-01: skor mentah yang terangkat isyarat
panjang langsung diterjemahkan jadi label level. Distraktor
konseptual pendek adalah penyebabnya; memperbaikinya butuh
penulisan ulang distraktor, bukan tambalan — tapi selama belum,
skor B1–C1 tidak boleh diperlakukan sebagai ukuran penguasaan.

**K-05. Banyak distraktor absurd/tidak plausibel sehingga opsi
efektif < 4.** Contoh per level: A1 `a1-hello-introductions` q3
"Who you? / Your name what? / Name you is?"; A2 assessment q6
"asdf", `a2-emails-messages` q5 "Your horoscope", `a2-at-the-doctor`
q5 "The clinic colour"; B1 `b1-health-stress` q1 "Eyesight colour /
Only hair", assessment q20 "Plastic plastic plastic."; B2
`b2-workplace-email` q3 "Sorry sorry sorry, maybe figures?",
assessment q20 "Sorry sorry."; C1 `c1-art-and-interpretation` q2
"context / bad grammar", assessment q12 mengulang distraktor yang
sama. Distraktor seperti ini tidak mendiagnosis miskonsepsi apa pun
dan membuat soal jauh lebih mudah dari label levelnya — penyebab
kedua (selain K-04) mengapa skor mentah terangkat. Distraktor
scrambled-word-order di A1 sebagian memang meniru kesalahan learner
Indonesia, tapi di B2/C1 distraktor lelucon tidak punya pembenaran
pedagogis.

### Sedang

**K-06. Tiga soal ambigu (kunci bisa diperdebatkan), bukan salah.**
(1) B2 `b2-debating-issues` q4 "What data ___ that claim?" —
"support" (data jamak, lazim akademik) sama benarnya dengan kunci
"supports"; explanation mengakui pilihan itu ("here takes singular
verb in this usage") tapi learner yang menjawab "support" tetap
disalahkan. (2) B2 `b2-future-cities` q4 dan assessment q18:
"If I was mayor/you" ditandai salah; dalam bahasa Inggris informal
itu teratestasi luas — untuk segmen 16+ yang belajar percakapan,
menghukumnya tanpa catatan register itu kaku. (3) A2
`a2-comparing-places` q1: "more cool than" gramatikal (kurang
idiomatik) tapi diperlakukan sebagai salah mutlak. Sisanya 397 soal
kuncinya bersih.

**K-07. Assessment lebih menguji ingatan atas kalimat lesson
daripada transfer, dan sebagian menguji materi yang belum
diajarkan.** Opsi benar assessment yang verbatim ada di body:
A1 7/20, A2 8/20, B1 8/20, B2 6/20, C1 10/20; opsi benar yang
identik dengan opsi benar soal lesson: B2 5/20, C1 6/20 (mis. C1
assessment q9 = `c1-persuasive-writing` q2 persis; B1 assessment
q5/q17 mengulang frasa lesson). Sebaliknya ada item tak terajar:
A1 assessment q2 plural "children" (kata child tidak ada di vocab/
lesson A1), q14 present continuous "I am taking an umbrella"
(present continuous tidak diajarkan di A1), A2 assessment q8
"purchase" (tidak muncul di lesson/vocab A2). Ditambah
`skillScores` dihitung dari 1–7 soal per skill (C1 vocabulary
1 soal → skor 0 atau 100; C1 listening 2 soal) lalu disajikan
sebagai kekuatan/prioritas — presisi semu. Retake kapan saja tanpa
cooldown (`retake_policy='Retake any time.'`, `affects_path=false`
di importer) + bank tetap 20 soal yang sama membuat skor retake
mengukur hafalan bank, bukan level. Tebak murni pun mencapai
ambang "A1" (≥7/20) dengan peluang 21,4%.

**K-08. Silabus grammar berlubang dan berulang antarlevel.**
Kata "passive", "reported speech", "relative clause", "phrasal"
tidak muncul sama sekali di 60 body — passive voice, reported
speech, relative clauses, dan phrasal verbs tidak diajarkan di
level mana pun, padahal itu inti B1–B2. Lesson grammar per level:
A1 2, A2 3, B1 2 (first conditional + present perfect), B2 2
(habits + conditional yang mengulang first conditional B1),
C1 1 (modal, pengulangan A2). Tidak ada inversion, cleft,
nominalisasi, participle clause di C1. Pengulangan topik B1→B2:
3 slug-stem identik (`career-choices`, `cultural-differences`,
`travel-problems`) plus debate, news/media, email, climate yang
diulang dengan sudut sedikit lebih dalam — spiral yang sah, tapi
dengan hanya 12 lesson/level porsinya besar. Kebocoran level:
present perfect muncul di A2 `a2-at-the-doctor` ("I have had a
cough since Monday") sebelum diajarkan di B1; past perfect +
past continuous diajarkan di B1 `b1-storytelling` (umumnya B2).
A1 tidak mengajarkan past simple/was-were, bulan/tanggal (padahal
assessment A1 q8 soal frasa tanggal), dan there is/are hanya
sambil lalu.

**K-09. Vocabulary: 60 kata/level, sebagian tak terjangkar, tidak
terhubung ke lesson.** 60/300 kata tidak muncul di body maupun soal
levelnya (A1 10, A2 13, B1 13, B2 15, C1 9) — mis. B2 "hypothesis"
(kata akademik C1, tidak diajarkan di lesson B2 mana pun),
"workload/recruitment/reimbursement/settlement"; C1 "nuance,
premise, inference, coherent, plausible, scrutiny" (blok abstrak
di akhir daftar tanpa konteks lesson). A1 60 kata semuanya nomina/
adjektiva — tidak ada satu pun verba, padahal lesson-nya memakai
eat/go/like/can. Importer menulis `part_of_speech=''` dan
`definition=''` serta `vocabulary_ids='[]'` untuk semua lesson,
jadi vocab tidak terikat lesson dan UI tidak bisa menampilkan POS.
Arti Indonesia dan fonetik (BrE konsisten) yang dibaca bersih;
penempatan level beberapa kata meleset (di atas) dan "deadline-driven"
B1, "energy-saving" A2 terasa kata pengisi kuota 60.

**K-10. Validator: celah senyap + CLI validate butuh database
hidup.** (a) `curriculum validate` tidak bisa jalan tanpa
`DATABASE_URL` dan koneksi Postgres yang hidup, karena `main.go`
memuat config dan membuka pool sebelum dispatch subcommand —
terbukti: tanpa env → `config: DATABASE_URL wajib diisi` exit 1;
dengan env dummy → gagal dial. Padahal validate murni cek file;
author/CI tidak bisa memvalidasi offline. (b) Kolisi slugify vocab
tidak dicek: validator hanya menolak kata duplikat persis
(case-insensitive), jadi "ice cream" dan "ice-cream" (atau
"don't"/"don t") lolos, lalu importer menulis keduanya ke id yang
sama `v-<level>-ice-cream` — satu kata menimpa yang lain diam-diam
sementara counts tetap melaporkan jumlah file. (c) Minimum
validator remeh untuk klaim "satu file = satu level utuh": 1 modul,
1 lesson, 1 soal, 1 vocab, 1 frasa, 1 soal assessment lolos.
(d) Tidak ada cek lintas-file (kata/frasa/prompt duplikat antarlevel
lolos; hanya slug course/lesson/module yang dijaga saat import),
tidak ada cek cakupan skill, `kind != skill` diizinkan, prompt
duplikat dalam file diizinkan, format fonetik bebas, `meaning_id`
boleh bahasa Inggris, example tidak wajib memuat katanya,
distribusi kunci tidak dicek. Kekuatan yang ada: unknown field
ditolak, correctIndex wajib & dalam rentang, opsi unik, objective
≤140, slug turunan dijaga — fondasinya bagus, cakupannya yang
belum pedagogis.

**K-11. Importer: identitas konten posisional dan `inSync`
hash-saja.** Slug soal/frasa diturunkan dari posisi
(`<lesson>-q<N>`, `aq-<level>-<N>`, `p-<level>-<N>`): menyisipkan
atau mengurutkan ulang satu soal/frasa di tengah file menggeser
identitas semua sesudahnya, sehingga riwayat attempt/progress
learner menempel ke soal yang berbeda. Vocabulary tidak pernah
diarsipkan (disengaja, doc 43) sehingga kata yang diganti namanya
meninggalkan baris yatim yang tetap tersaji — doc 45 mencatat sisa
seed 4 vocab + 4 frasa. `Status.InSync` hanya membandingkan hash
file vs impor terakhir, tidak membandingkan hitungan DB; baris yang
dihapus manual dari DB tetap dilaporkan in-sync. Semua lesson
`xp_reward=20`, `pro_only=false`, `prerequisites=''` — tidak ada
gating antarlevel dari kurikulum (C1 bisa dibuka sebelum A1
selesai, sejauh importer yang menentukan).

**K-12. Umpan balik dan materi terlalu tipis untuk belajar
mandiri.** Explanation median 4–6 kata per level, semuanya bahasa
Inggris (0/400 mengandung kata fungsi Indonesia) — untuk learner
A1 Indonesia, penjelasan "Use 'an' before a vowel sound" bisa lebih
sulit dari soalnya, dan tidak ada penjelasan mengapa distraktor
salah. Body lesson satu paragraf 105–150 kata tanpa format contoh/
dialog; lesson writing tidak memberi tugas menulis yang spesifik
(topik, panjang, audiens) — `a1-weather-seasons` [writing] isinya
kosakata cuaca + MCQ, `c1-arguing-with-evidence` [writing] tidak
meminta menulis argumen. Sebagian body speaking/listening juga
tanpa instruksi produksi/latihan ("practise/say/record" tidak ada),
jadi lesson selesai hanya dengan membaca 110 kata + 5 MCQ, ambang
lulus lesson 70% dari 5 soal berarti efektif wajib 4/5.

### Rendah

**K-13. Pronunciation: progresi bagus, satu focus salah, tanpa
audio di skema.** 100 frasa naik masuk akal (linking/stress A1 →
hedging/list intonation C1) dan unik. Tapi B2 frasa
"Please let me know if this timing works." focus-nya "Weak form of
'please'" — please tidak punya weak form. Notasi stress tidak
konsisten (kadang kapital per suku kata, kadang deskriptif). Skema
tidak membawa audio/TTS reference, jadi latihan pronunciation
bergantung fitur di luar kurikulum; slug posisional (K-11) berlaku
di sini juga.

**K-14. Segmen 16+: pada dasarnya sesuai, sisa framing anak di
A1.** Deskripsi course eksplisit "aged 16 and above" dan topik
dewasa (interview, salary, mortgage, negosiasi) dominan; tidak ada
alkohol/kencan/judi; rokok hanya konteks larangan. Sisa yang janggal:
A1 `a1-health-feelings` "tell an adult or visit a clinic" —
instruksi untuk anak di course 16+; contoh vocab "My brother is
ten years old", "The child has a fever" (A2). Tidak berbahaya,
hanya tidak konsisten dengan segmen.

**K-15. Posisi kunci soal lesson miring, tapi termitigasi.**
Lesson: A1 indeks-1 22/60, A2 indeks-3 hanya 9/60, B2 indeks-3
19/60. Assessment rata sempurna 5/5/5/5 tiap level. Karena opsi
diacak server per attempt (lesson maupun assessment), kemiringan
file sumber praktis tidak terasa learner — dicatat sebagai kerapian
authoring saja, bukan risiko skor.

## Yang sudah benar (jangan dirusak saat memperbaiki)

- 0 kunci salah dari 400; explanation ada di semua soal.
- 0 duplikasi persis kata/frasa/slug lintas level sesudah doc 45.
- Ejaan BrE konsisten (behaviour, summarise, apologise, neighbour;
  tidak ada -ize Amerika), fonetik BrE sejalan.
- Konteks Indonesia nyata dan tidak tokenistik (Yogyakarta, Bandung
  vs Jakarta, rupiah, musim hujan/kemarau, Professor Hartono).
- Validator menolak unknown field, correctIndex hilang/di luar
  rentang, opsi duplikat; importer transaksional, idempoten,
  menjaga tabrakan slug lintas level, mengarsipkan konten yang
  dihapus dari file.
- Kunci jawaban tidak bocor di payload learner (doc 45, tidak
  diaudit ulang di sini).

## Prioritas perbaikan yang disarankan (urutan dampak)

1. K-01 label estimasi level — kecil di kode, besar di kepercayaan.
2. K-04/K-05 penulisan ulang distraktor B1–C1 (panjang setara,
   plausibel) — prasyarat skor berarti apa-apa.
3. K-02 perluas skema authoring (passage/transcript/kind) agar
   assessment reading/listening punya stimulus; label skill jujur
   sampai produksi speaking/writing terhubung skor.
4. K-10a validate tanpa DB; K-10b cek kolisi slugify.
5. K-03 disclaimer kedalaman di deskripsi course + rencana
   penambahan lesson/vocab per level, grammar B1–C1 (K-08) duluan.
