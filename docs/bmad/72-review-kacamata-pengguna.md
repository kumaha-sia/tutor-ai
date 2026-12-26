# 72 — Review kacamata pengguna LERIVO (BMad Product / User Perspective)

Tanggal: 26 Desember 2026. Peran: BMad Product/User-perspective review,
read-only terhadap kode. Yang ditelusuri: layar mobile
(`apps/mobile/src/screens/*`, i18n `strings.ts`/`catalog.ts`), seed plan
dan migrasi (`services/api/internal/store/store.go`, migrasi 0005–0027),
konten kurikulum (`content/curriculum/*.json`), admin
(`apps/admin/src/features/*`), screenshot contact-sheet grup A/C/D/F,
screenshot per-fitur (Home, Plans), screenshot Analytics admin (doc 67),
dan laporan e2e doc 68. Screenshot lama yang masih berlabel demo/$ dipakai
hanya untuk menilai emosi visual; harga dan copy dinilai dari kode hidup.

Dua kacamata:

1. **Pengguna**: orang Indonesia 16+ (siswa akhir SMA, mahasiswa, pekerja
   muda) yang malu speaking, HP Android kelas menengah, kuota terbatas,
   terbiasa Duolingo/ELSA/Speak/YouTube, bayar pakai QRIS/e-wallet,
   sensitif harga, bahasa ibu Indonesia.
2. **Operator admin**: pemilik/operator tunggal yang harus menjawab
   "apakah orang kembali, apakah voice sehat, apakah uang masuk, dan
   siapa yang butuh bantuan" tanpa membuka database.

Keputusan design Juragan tidak diubah dalam rekomendasi: playful premium
violet-coral, Leri 3D, light default, orb Speak terangkat tanpa label,
Learning Path tanpa label "Current", label "Skor pelafalan" dengan
sub-skor tampil, harga Rp49.000/bulan, UI ID/EN dengan materi Inggris.

## Vonis satu kalimat

LERIVO sudah terasa seperti aplikasi kelas dunia saat *dilihat* dan
sangat jujur saat *dibaca*, tetapi pengguna baru Indonesia masih harus
melewati bahasa Inggris, 7 langkah onboarding, dan formulir akun sebelum
merasakan satu-satunya hal yang ia datang untuk itu — **bicara** — dan
Premium Rp49 ribu saat ini menjual *kuota*, bukan *hasil*, sehingga nilai
terbesar berikutnya bukan fitur baru melainkan memangkas jarak ke momen
"aku baru saja bicara bahasa Inggris dan Leri membantuku".

## Skor per area (0–10, kacamata pengguna)

| Area | Skor | Alasan ringkas |
|---|---:|---|
| First impression visual / brand Leri | 9 | Violet-coral + Leri 3D konsisten di splash, welcome, home, voice, paywall; langsung beda dari aplikasi kursus generik. |
| Kejelasan janji di welcome | 7 | "Speak English with confidence" jelas, tetapi dalam bahasa Inggris untuk pasar Indonesia dan tanpa bukti (tidak ada contoh suara, testimoni, atau hasil). |
| Onboarding sampai nilai pertama | 5 | 7 langkah personalisasi yang rapi, tetapi nol speaking, nol placement, lalu formulir akun 6 field; time-to-aha terlalu panjang. |
| Home / motivasi harian | 7 | Misi hari ini + orb Speak kuat; tetapi hari pertama penuh angka 0% dan kartu yang tumpang tindih (misi vs daily goal vs rekomendasi). |
| Lesson | 7 | Objektif, XP, resume, penjelasan jawaban, ambang 70% jelas; kedalaman 60 lesson total dan format blok terasa seperti kursus, belum seperti permainan. |
| Voice / tutor AI | 8 | Orb, transcript live, interupsi, consent dan kuota jujur, fallback teks; setup sebelum bicara terlalu banyak pilihan dan skor pelafalan hidup di tempat lain. |
| Gamifikasi & retensi | 6 | Streak, XP, milestone, confetti, reminder ada; milestone pertama jauh, tidak ada freeze/liga/quest/teman, tidak ada alasan sosial untuk kembali. |
| Kejelasan nilai Premium Rp49rb | 6 | Angka limit jujur dan QRIS/e-wallet/VA tepat untuk Indonesia; tetapi semua kursus gratis sehingga Premium terasa "membeli menit", tanpa trial dan tanpa framing hasil. |
| Kepercayaan & kejujuran | 8 | Hampir semua copy anti-menipu (estimasi bukan sertifikat, limit nyata, tidak ada "unlimited" palsu); dirusak legal draft 0.1 dan FAQ basi yang bilang checkout belum ada. |
| Friksi bahasa (ID/EN) | 5 | i18n penuh 1.950 key itu pencapaian nyata, tetapi default-nya Inggris (`appLanguage: 'en'`) untuk produk Indonesia. |
| Emosi & keamanan psikologis | 9 | "Mistakes are welcome here", "never judged", "no pressure ever" — tepat untuk pengguna yang malu speaking. Ini aset produk, bukan dekorasi. |
| Operator admin | 7 | Funnel, retensi, pendapatan nyata, provider, pembayaran/refund, grant/revoke ada; support read-only tanpa balas adalah jalan buntu operasional terbesar. |
| **Rata-rata tertimbang pengalaman pengguna** | **6,9** | Visual dan emosi kelas dunia; aktivasi dan monetisasi belum. |

## Perjalanan pengguna baru, menit demi menit

### Menit 0:00–0:30 — Splash & Welcome

Splash gelap dengan Leri memegang kopi, wordmark, tagline "Your voice.
Your growth.", waveform violet-coral: ini 5 detik terbaik produk.
Pengguna langsung tahu ini bukan aplikasi grammar membosankan.

Welcome mempertahankan itu: Leri besar, eyebrow "AI ENGLISH SPEAKING
COMPANION", judul "Speak English with confidence.", chip CEFR/voice/daily
goals, dan gelembung *"I would like a coffee with oat milk, please." —
you, in week one.* Kalimat terakhir itu janji hasil yang konkret dan
manusiawi — pertahankan.

Friksi pertama muncul di sini juga:

- **Bahasa default Inggris.** `AppContext.tsx` memulai
  `appLanguage: 'en'`; toggle EN/ID ada di pojok welcome, tetapi pengguna
  A1 Indonesia yang paling butuh LERIVO harus membaca bahasa yang belum
  ia kuasai untuk menemukan cara menggantinya. Aplikasi kelas dunia
  untuk pasar lokal (Duolingo Indonesia, ELSA) membuka dalam bahasa ibu.
  Ini bukan keputusan design yang terkunci — keputusan Juragan adalah
  UI dua bahasa; default mengikuti locale perangkat adalah penghormatan
  terhadap keputusan itu, bukan perubahan.
- Welcome panjang: ilustrasi + judul + chip + speech bubble + kartu
  "A smarter way" + tiga kartu fitur + banner akun. Tombol "Get started"
  di footer menyelamatkan, tetapi tiga kartu fitur mengulang janji yang
  sama (AI feedback / confidence / visible growth). Pengguna tidak butuh
  diyakinkan tiga kali; ia butuh bicara sekali.
- Tidak ada bukti sosial atau bukti suara. Satu tombol "Dengar Leri"
  10 detik akan menjual voice lebih baik daripada tiga kartu teks.

### Menit 0:30–3:00 — Onboarding 7 langkah

Goal → pengalaman → menit/hari → minat → pratinjau rencana → notifikasi
→ mikrofon. Secara visual ini kelas dunia: satu pertanyaan per layar,
Leri berganti pose, StepDots, pilihan besar yang enak disentuh, copy
yang menenangkan ("self-estimate, not a verified CEFR result",
"small daily practice beats occasional marathons").

Secara produk, ada tiga masalah:

1. **Tidak ada speaking sama sekali.** Produk speaking meminta 7 jawaban
   tentang speaking sebelum mengizinkan speaking. Duolingo memberi
   lesson pertama sebelum akun; Speak memberi percakapan pertama dalam
   hitungan detik. LERIVO memberi kuesioner.
2. **Langkah notifikasi dan mikrofon meminta izin sebelum nilai.**
   Reminder dipilih (default 19:00) dan pilihan mikrofon dicatat, tetapi
   langkah mikrofon bahkan tidak benar-benar meminta izin mikrofon —
   ia hanya mencatat pilihan "allowed/text-only". Pengguna merasa sudah
   "mengizinkan", lalu di sesi voice pertama tetap dihadang consent
   rekaman + izin OS. Dua gerbang untuk satu hal terasa seperti
   birokrasi, walau masing-masing jujur.
3. **Pratinjau rencana menjanjikan level dari self-estimate** (B1 besar
   di kartu hero) lalu mengoreksinya dengan teks kecil "provisional".
   Pengguna mengingat huruf besarnya. Kalau placement kemudian bilang
   A2, rasanya seperti diturunkan/dihukum, bukan diukur.

Yang sudah benar dan jangan dibuang: jawaban tersimpan sebagai draft
dan dipulihkan, "change any time" di mana-mana, banner usia 16+ muncul
sebelum formulir, dan tidak ada paywall di onboarding (keputusan yang
sangat ramah untuk pasar sensitif harga).

### Menit 3:00–5:00 — Buat akun

Nama, email, tanggal lahir diketik `YYYY-MM-DD`, kata sandi, konfirmasi
kata sandi, switch "Saya berusia 16+", switch marketing opsional.
Enam field setelah tujuh langkah = 13 interaksi sebelum Home.

- **Tanggal lahir format ISO adalah friksi khas Indonesia**: pengguna
  berpikir DD-MM-YYYY. Placeholder `2008-05-17` membantu, tetapi date
  picker native akan menghapus kelas error ini seluruhnya. DOB juga
  data sensitif; copy tidak menjelaskan kenapa diminta selain age gate
  (satu baris "hanya untuk memastikan usia 16+, tidak ditampilkan"
  menaikkan kepercayaan).
- Switch attestation 16+ redundan di samping DOB yang sudah divalidasi
  server (doc 68: kurang sehari ditolak, tepat 16 diterima). Dua
  mekanisme untuk satu fakta terasa seperti formulir pemerintah.
- Tidak ada social sign-in yang hidup (layar SocialSignIn hanya
  menjelaskan ketiadaannya dengan jujur). Untuk pengguna Indonesia,
  "Lanjut dengan Google" adalah ekspektasi default; ketiadaannya bukan
  dosa, tetapi menambah bobot formulir di atas.
- Sisi baiknya nyata: verifikasi email yang belum terpasang dinyatakan
  apa adanya dan akun langsung bisa dipakai — tidak ada pengguna
  terkunci menunggu email yang tidak pernah datang. Kejujuran ini
  langka dan harus dipertahankan polanya.

### Hari pertama di Home

Home pengguna baru (screenshot per-fitur 04): sapaan, streak 0, kartu
"LEVEL Not placed yet (provisional) · XP" dengan ring 0% dan "500 XP to
your next goal", grafik minggu kosong "0 of 7 days met the goal", lalu
kartu misi besar "Saying hello — A1 · 5 minutes" dengan tombol Start
Mission, Quick Practice (AI Chat / Word of the Day / Shadowing), dan
di bawahnya daily goal, rekomendasi, skills, achievements.

Yang bekerja: misi hari ini adalah satu-satunya hal yang perlu
dipikirkan pengguna, Leri besar, orb Speak di tengah navigasi membuat
voice selalu satu sentuhan. Ini fondasi retensi yang benar.

Yang melawan motivasi:

- **Layar pertama hari pertama adalah laporan kegagalan**: 0%, 0 XP,
  0 hari, streak 0, "not placed yet". Pengguna belum melakukan apa pun
  dan sudah tertinggal di empat metrik. Aplikasi kelas dunia menyembunyikan
  metrik kosong dan menggantinya dengan satu kemenangan pertama.
- **Tiga ajakan melakukan hal yang sama**: Start Mission, tombol daily
  goal, dan kartu rekomendasi/assessment semuanya bersaing. Pengguna
  baru tidak tahu mana "yang benar". Misi adaptif dengan alasan
  ("recommended.reason") adalah ide bagus yang tenggelam di keramaian.
- Jargon bocor: "(provisional)", "XP goal", "CEFR" tanpa penjelasan
  untuk pemula A1. Pengguna 16 tahun tahu streak dan XP dari game;
  ia tidak tahu apa itu provisional placement.
- Quick Practice menamai mode "Shadowing" di screenshot lama dan
  "Pronunciation" di kode baru — pastikan satu nama yang dipahami
  pengguna Indonesia ("Latihan pelafalan") dipakai konsisten.

### Lesson

Struktur lesson sehat: overview dengan objektif dan XP di muka, blok
bertahap dengan progress bar, jawaban tersimpan dan dipulihkan,
penjelasan per jawaban, ambang lulus 70% dinyatakan, layar selesai
dengan confetti, +XP, total XP, streak, dan "one useful insight" —
insight terakhir itu sentuhan guru sungguhan, bukan gamifikasi kosong.

Batasnya adalah kedalaman dan rasa:

- 60 lesson total (12 per level A1–C1, 300 kosakata, 100 frasa
  pelafalan). Pada target 10 menit/hari yang direkomendasikan sendiri
  oleh onboarding, pengguna rajin menghabiskan satu level dalam
  ±2 minggu dan seluruh kurikulum dalam satu semester. Itu cukup untuk
  membuktikan nilai, belum cukup untuk langganan tahunan tanpa konten
  lanjutan — dan pengguna akan menyadarinya sebelum operator.
- Lesson speaking di dalam kurikulum dan voice tutor adalah dua dunia:
  menyelesaikan lesson speaking tidak otomatis mengalir ke percakapan
  bebas tentang topik yang sama. Jembatan "baru saja belajar memesan
  kopi → sekarang pesan sungguhan ke Leri" adalah momen aha yang
  belum diambil.
- Kegagalan ditangani jujur (skor, kunci jawaban, coba lagi), tetapi
  belum ada mekanisme "salah itu normal" sekuat copy voice-nya:
  tidak ada hati/nyawa yang justru benar untuk dihindari, namun juga
  tidak ada pengulangan adaptif yang terasa personal di dalam lesson.

### Voice — jantung produk

Ini bagian terkuat LERIVO dan alasan orang akan membayar:

- Orb Speak terangkat tanpa label adalah keputusan design yang benar:
  speaking secara fisik adalah pusat aplikasi.
- Sesi live nyata: transcript mengalir, Leri bisa diinterupsi
  ("you interrupted — Leri stopped to listen"), status selalu
  menjelaskan siapa bicara, consent dan kuota dicek sebelum menit
  terpotong, mikrofon diminta sebelum kuota direservasi, hasil dari
  server bukan karangan lokal, fallback teks selalu tersedia.
- Copy keamanan psikologis terbaik di kelasnya: "Tap start and just
  talk — mistakes are welcome here", "corrections explained — never
  judged". Untuk pengguna Indonesia yang trauma ditertawakan saat
  speaking, ini diferensiasi emosional yang nyata melawan aplikasi
  yang terasa seperti ujian.

Friksi yang tersisa:

1. **Setup sebelum bicara terlalu kaya**: mode → skenario → difficulty
   A1–C1 → gaya guided/free-flow → persona Warm/Calm/Energetic → aksen
   American/British/Australian → gaya koreksi gentle/balanced/detailed
   → durasi 3/5/10 menit. Itu panel kontrol pilot untuk orang yang
   hanya ingin bilang halo. Default-nya memang sensible dan tombol
   Start selalu terlihat, tetapi setiap layar pilihan menunda momen
   berani pertama. Pola kelas dunia: satu ketuk "Lanjut bicara"
   memakai setup terakhir, pilihan lengkap di balik "Atur".
2. **Kuota gratis habis sebelum kebiasaan terbentuk.** Free = 10 menit
   voice/bulan. Dengan pilihan sesi 5 menit, pengguna gratis hanya
   dapat dua sesi sebulan — tidak cukup untuk merasakan kemajuan,
   cukup untuk merasa ditagih. Ini keputusan ekonomi yang sah (voice
   mahal), tetapi konsekuensinya harus disadari: free tier saat ini
   adalah *demo*, bukan *kebiasaan*. Alternatif tanpa mengubah harga:
   sesi gratis pertama yang lebih panjang sebagai aktivasi, atau
   menit gratis mingguan kecil yang memperbarui alasan kembali.
3. **Skor pelafalan terpisah dari percakapan.** Hasil voice live jujur
   tidak mengarang skor pelafalan (benar), tetapi pengguna yang baru
   bicara 5 menit tetap ingin tahu "pengucapanku bagaimana?" dan harus
   pergi ke mode Pronunciation lain. Label "Skor pelafalan" + sub-skor
   sudah final; yang kurang adalah jembatannya dari hasil sesi.
4. Consent rekaman, izin mikrofon OS, dan pilihan mikrofon onboarding
   adalah tiga gerbang berurutan. Masing-masing benar; urutannya
   terasa seperti tiga kali ditanya hal yang sama.

### Gamifikasi & alasan kembali besok

Ada: streak harian dengan reminder "streak at risk", XP dengan goal,
daily goal menit, grafik mingguan, 7 milestone, confetti, word of the
day, SRS review kata tersimpan, notifikasi reminder/review/subscription
dengan opt-out dihormati. Fondasinya lengkap dan tidak manipulatif —
tidak ada dark pattern streak, dan itu sesuai brand.

Yang hilang adalah *tangga awal* dan *alasan sosial*:

- Milestone pertama adalah 500 XP / 5 lesson / streak 7 hari / 10 kata
  / 5 percakapan. Tidak ada satu pun yang tercapai di hari pertama.
  Kemenangan pertama yang dirayakan adalah yang paling penting dalam
  retensi; saat ini hari pertama berakhir tanpa badge apa pun.
- Streak tanpa freeze: satu hari sakit/ujian/kuota habis menghapus
  streak 30 hari. Duolingo menjual freeze; LERIVO bisa memberikannya
  sebagai hadiah milestone — tetap jujur, jauh lebih manusiawi, dan
  sesuai copy "encouragement, never pressure" di layar Milestones.
- Tidak ada liga, teman, tantangan mingguan, atau berbagi pencapaian.
  Untuk segmen 16+ Indonesia yang sangat sosial (grup WA kelas,
  teman kos), ketiadaan loop sosial adalah ketiadaan kanal akuisisi
  gratis terbesar. Ini bukan ajakan membangun jejaring sosial penuh;
  satu kartu hasil sesi yang layak dibagikan ke WhatsApp/Story sudah
  mengubah pengguna menjadi media.
- XP belum bisa ditukar apa-apa. XP yang hanya naik adalah skor;
  XP yang membuka pose Leri, tema orb, atau freeze adalah mata uang
  emosi. Semua bisa dilakukan tanpa mengubah design system.

### Premium Rp49.000 — kejelasan nilai

Fakta dari seed/migrasi: Free Rp0 (10 menit voice/bulan, 30 pesan
teks/hari, semua kursus A1–C1), Premium Monthly Rp49.000 (300 menit
voice/bulan, 300 pesan teks/hari, 100 feedback writing/hari, mode
tutor Premium), Premium Annual Rp399.000 (hemat ±32%, setara
Rp33.250/bulan). Checkout Midtrans hosted: QRIS, e-wallet, VA, kartu;
Premium aktif hanya dari webhook terverifikasi; batal tetap aktif
sampai akhir periode; tidak ada perpanjangan otomatis yang menagih
diam-diam.

Yang sudah kelas dunia:

- **Harga tepat untuk Indonesia.** Rp49 ribu adalah harga "sekali
  ngopi + transport" — di bawah ambang mikir panjang untuk pekerja
  muda, dan QRIS/e-wallet/VA menghapus friksi kartu kredit yang
  membunuh konversi aplikasi global di Indonesia.
- Limit dinyatakan sebagai angka nyata, bukan "unlimited" palsu;
  layar banding plan secara eksplisit berkata "meaningful limits, no
  vague unlimited". Untuk pengguna yang pernah terjebak langganan,
  ini membangun kepercayaan yang tidak bisa dibeli iklan.
- Tidak ada dark pattern: batal mudah, akses sampai akhir periode,
  undo pembatalan, status pembayaran pending/failed/expired dijelaskan,
  refund tercatat. Paywall tidak muncul di onboarding.

Yang membuat nilai belum terasa Rp49 ribu:

1. **Premium menjual kuota, bukan hasil.** Karena semua kursus A1–C1
   gratis (keputusan adopsi yang benar), satu-satunya perbedaan yang
   terasa adalah "menit lebih banyak". Pengguna tidak membeli menit;
   ia membeli "berani interview kerja dalam bahasa Inggris" atau
   "lulus speaking test". Paywall saat ini berbunyi "Speak more, grow
   faster — more voice minutes, Premium tutor modes, higher daily
   text limits": benar, tetapi abstrak. Framing hasil per goal
   onboarding (kerja/studi/travel) + hitungan manusiawi
   ("Rp49.000 ≈ Rp1.633/hari; 300 menit = 10 menit bicara setiap
   hari") mengubah angka yang sama menjadi keputusan yang mudah.
2. **Tidak ada trial.** Pengguna diminta membayar sebelum pernah
   merasakan 300 menit itu seperti apa, padahal operator sudah punya
   grant Premium manual teraudit di admin. Trial 7 hari yang diaktifkan
   dari momen kuota habis (bukan dari onboarding) adalah peluang
   konversi terbesar yang tidak butuh fitur pembayaran baru.
3. **Momen paywall belum tentu momen kebutuhan.** Mode terkunci
   mengarah ke Plans, bagus; tetapi momen paling meyakinkan — baru
   saja selesai sesi voice yang menyenangkan lalu kuota habis — belum
   tentu menampilkan tawaran dengan konteks sesi itu ("Kamu baru bicara
   5 menit. Premium memberi 300 menit seperti ini.").
4. **Checkout keluar aplikasi ke browser** adalah konsekuensi gateway
   lokal yang sah, tetapi setiap perpindahan konteks kehilangan
   pengguna. Copy persiapan ("kamu akan membuka halaman aman Midtrans,
   lalu kembali ke sini") sudah ada di checkout; pastikan juga ada
   sebelum tombol bayar, dan status "menunggu pembayaran" yang sabar
   untuk VA yang dibayar berjam-jam kemudian sudah ditangani polling —
   ini sudah benar, tinggal dikomunikasikan sebagai fitur ("bayar VA
   kapan saja hari ini, Premium aktif otomatis").
5. Tahunan Rp399.000 meminta komitmen besar dari pengguna yang belum
   tahu apakah ia bertahan sebulan. Tanpa trial, tahunan hanya masuk
   akal setelah bulan pertama terbukti — urutan penawaran sebaiknya
   bulanan dulu sebagai pahlawan, tahunan sebagai hadiah loyalitas.

### Kepercayaan — aset terbesar yang dirusak dua dokumen basi

Kejujuran LERIVO konsisten sampai ke detail yang biasanya disembunyikan:
level adalah estimasi bukan sertifikat, mastery kosong berarti "belum
ada bukti" bukan nol, skor tidak dikarang, provider belum terkonfigurasi
dinyatakan 503 apa adanya, consent granular, ekspor dan hapus akun
nyata, marketing opt-in mati secara default. Ini fondasi brand yang
sangat kuat untuk pasar yang lelah dengan aplikasi janji manis.

Dua hal merusaknya dari dalam:

- **Legal masih draft 0.1** dan teksnya sendiri berkata "DRAFT — belum
  final" serta "checkout pembayaran belum tersedia, paket hanya
  diberikan manual operator" (migrasi 0005, belum diganti). Pengguna
  yang membaca Terms sebelum membayar Rp49 ribu menemukan bahwa
  penjualnya sendiri menyatakan checkout belum ada. Itu membunuh
  kepercayaan tepat di momen pembayaran.
- **FAQ pembatalan** (migrasi 0018) masih berkata "no automatic renewal
  charge while checkout is not yet available" — kalimat yang benar
  secara harfiah, membingungkan secara pengalaman, dan bertentangan
  dengan layar Plans yang menawarkan checkout Midtrans.

Keduanya bukan pekerjaan design; keduanya pekerjaan copy/migrasi kecil
dengan dampak kepercayaan besar. Selama legal berstatus draft, produk
belum bisa meminta uang dengan wajah lurus — ini temuan peringkat
tertinggi di sisi kepercayaan.

### Emosi brand Leri

Leri adalah aset yang tidak bisa ditiru kompetitor dengan cepat:
penguin hoodie violet, syal coral, headset, pose berbeda per konteks
(welcome, kopi, travel, membaca, merayakan dengan trofi), gelembung
bicara kecil, waveform sebagai motif suara. Konsistensinya dari splash
sampai paywall sampai layar error ("Network lost — we'll fix it")
membuat aplikasi terasa ditemani, bukan diuji.

Risiko emosionalnya dua:

- **Terlalu lucu untuk sebagian pengguna 25+ profesional** yang datang
  untuk interview kerja. Mitigasinya sudah sebagian ada (mode
  Interview/Workplace, copy yang dewasa di voice), dan segmen resmi
  16+ memang muda; jangan encerkan Leri, tetapi pastikan permukaan
  "serius" (hasil assessment, sertifikat estimasi, invoice) tetap
  terasa profesional. Saat ini keseimbangannya bagus.
- Leri muncul di mana-mana dengan ukuran besar; di layar padat (Home,
  Plans) ia bersaing dengan informasi. Ini sudah diatur oleh keputusan
  design Juragan dan screenshot menunjukkan hierarki masih menang;
  cukup jaga agar pose baru tidak menambah keramaian.

## Kacamata operator admin

Admin dark premium navy adalah permukaan yang tepat: berbeda dari
learner yang terang, padat informasi, dan — penting — angkanya nyata.
Dashboard menunjukkan active users, voice minutes, estimasi biaya API,
premium users, dan pendapatan nyata net refund; Analytics menunjukkan
funnel aktivasi (terdaftar → onboarding → lesson → voice → premium
terbayar → premium aktif), retensi D1/D7/D30 dengan kohort kecil
disembunyikan agar tidak menyesatkan, event produk hanya dari consent,
dan status push. Halaman Users (grant/revoke Premium dengan alasan
wajib teraudit), Payments (konfigurasi Midtrans, transaksi, refund),
AI Providers (key terenkripsi, budget, kill switch), Curriculum
(status + impor per level), Audit Log, dan Support melengkapi operasi
satu orang.

Skor operator 7/10. Yang menghalangi 9:

1. **Support read-only tanpa balas** adalah jalan buntu terbesar:
   pengguna yang menulis "pembayaran saya sudah QRIS tapi Premium
   belum aktif" tidak bisa dijawab dari panel; operator harus keluar
   kanal, dan pengguna tidak pernah tahu pesannya dibaca. Untuk produk
   berbayar, kemampuan membalas support adalah fitur kepercayaan,
   bukan fitur admin.
2. Tidak ada peringatan proaktif: provider kehabisan budget, voice
   error rate naik, pembayaran pending menumpuk, atau funnel jatuh di
   satu tahap tidak memanggil operator; operator harus datang melihat.
   Satu ringkasan harian (email/push ke operator) mengubah admin dari
   papan laporan menjadi penjaga.
3. Kurikulum hanya bisa diimpor, tidak diedit/dipreview dari admin;
   memperbaiki satu soal salah kunci berarti proses file + impor ulang.
   Untuk operator tunggal ini bisa diterima, tetapi pratinjau lesson
   dari admin akan mencegah konten rusak sampai ke pengguna.
4. Campuran bahasa label (Dashboard/Analytics/Users Inggris, isi
   Indonesia) dan tidak ada drill-down kohort membuat analisis
   "pengguna seperti apa yang membayar" belum bisa dijawab — padahal
   itu pertanyaan bisnis terpenting setelah rilis.
5. MFA/SECURITY_GATE admin belum ada (gap yang sudah diketahui):
   panel yang bisa grant Premium, refund, dan mengganti key provider
   adalah target bernilai tinggi; dari kacamata operator ini risiko
   yang harus ditutup sebelum uang sungguhan mengalir.

## Perbandingan pola aplikasi kelas dunia

Perbandingan pola pengalaman (bukan klaim harga/fitur terkini):

| Pola | Duolingo | ELSA Speak | Speak | LERIVO sekarang |
|---|---|---|---|---|
| Nilai sebelum akun | Lesson pertama langsung | Tes pelafalan langsung | Percakapan pertama langsung | 7 langkah + formulir dulu |
| Bahasa ibu | Penuh, default lokal | UI lokal, fokus aksen | Terbatas | ID penuh tetapi default Inggris |
| Alasan kembali | Streak + liga + quest | Skor pelafalan harian | Kebiasaan bicara harian | Streak + misi + reminder, tanpa sosial |
| Kemenangan hari pertama | Badge + XP langsung | Skor pertama langsung | Percakapan pertama selesai | Belum ada milestone hari pertama |
| Paywall | Setelah kebiasaan, trial jelas | Setelah skor pertama | Setelah percakapan pertama | Kuota jujur, tanpa trial, framing menit |
| Kepercayaan copy | Gamifikasi agresif | Klaim skor kuat | Premium global, kartu | Paling jujur; legal/FAQ basi merusak |
| Pembayaran Indonesia | Store billing | Store billing | Store billing | **QRIS/e-wallet/VA — keunggulan lokal nyata** |
| Emosi | Maskot ikonik, kadang menghukum | Klinis | Minimalis dewasa | Leri hangat, anti-menghakimi — diferensiasi nyata |

LERIVO menang di dua hal yang sulit ditiru: pembayaran lokal dan
keamanan emosional. LERIVO kalah di satu hal yang mudah diperbaiki:
kecepatan menuju pengalaman pertama.

## Temuan berperingkat

### P0 — menghalangi aktivasi/kepercayaan/uang

1. **Default bahasa Inggris untuk pasar Indonesia** (`appLanguage:'en'`).
   Pengguna A1 harus melewati bahasa asing untuk menemukan toggle ID.
2. **Tidak ada speaking sebelum akun.** 7 langkah onboarding + 6 field
   formulir sebelum momen nilai pertama produk speaking.
3. **Legal draft 0.1 + FAQ basi menyatakan checkout belum tersedia**
   sementara Plans menjual checkout Midtrans Rp49.000. Kontradiksi di
   momen pembayaran.
4. **Free voice 10 menit/bulan habis dalam dua sesi** — cukup untuk
   demo, tidak cukup untuk kebiasaan; tanpa trial, jembatan ke Premium
   adalah lompatan iman.

### P1 — menekan retensi/konversi setiap hari

5. Home hari pertama menampilkan empat metrik nol dan tiga ajakan
   bersaing; misi adaptif tenggelam.
6. Setup voice 7 kelompok pilihan sebelum bicara; tidak ada
   "lanjut bicara satu ketuk" dengan setup terakhir.
7. Milestone pertama jauh (500 XP/5 lesson/7 hari); tidak ada
   kemenangan hari pertama, streak freeze, atau loop sosial/berbagi.
8. Paywall menjual menit, bukan hasil per goal; tidak ada framing
   Rp/hari atau konteks sesi yang baru selesai.
9. Tiga gerbang mikrofon/consent berurutan terasa redundan; DOB
   diketik format ISO + attestation switch ganda.
10. Support admin read-only tanpa balas; tidak ada alert operator.

### P2 — poles yang terasa

11. Welcome mengulang janji di tiga kartu fitur tanpa bukti suara/sosial.
12. Pratinjau rencana menampilkan level self-estimate besar-besar;
    placement yang lebih rendah terasa seperti penurunan.
13. Skor pelafalan terpisah dari hasil voice live; jembatan antar-mode
    belum ada (lesson speaking → roleplay topik sama, voice → pelafalan).
14. 60 lesson total akan habis dalam satu semester pengguna rajin;
    tahunan butuh janji konten lanjutan yang eksplisit.
15. Label admin campur EN/ID; kurikulum admin tanpa pratinjau/edit;
    MFA admin belum ada sebelum uang nyata.

## Peluang perbaikan berdampak terbesar

Diurutkan dampak ÷ usaha, semuanya di dalam keputusan design Juragan:

1. **Default bahasa mengikuti locale perangkat** (ID untuk locale
   Indonesia), toggle tetap ada. Usaha kecil, dampak aktivasi langsung
   untuk segmen yang paling membutuhkan. *(P0-1)*
2. **Satu momen speaking 60 detik di dalam onboarding** memakai orb dan
   Leri yang sudah ada: setelah langkah goal, "Coba bilang ini ke Leri"
   satu frasa terpandu dengan feedback hangat, sebelum notifikasi/
   mikrofon/akun. Ini mengubah onboarding dari kuesioner menjadi bukti.
   Jika voice live belum bisa sebelum akun, frasa pelafalan terpandu
   adalah pengganti yang jujur. *(P0-2)*
3. **Perbarui legal + FAQ agar sesuai kenyataan checkout** dan hilangkan
   kata draft sebelum menerima pembayaran pertama. Usaha copy/migrasi,
   dampak kepercayaan maksimal. *(P0-3)*
4. **Trial Premium 7 hari dari momen kuota voice habis**, memakai grant
   teraudit yang sudah ada, ditawarkan dengan konteks sesi terakhir.
   Sekaligus ubah framing paywall menjadi hasil per goal + Rp1.633/hari
   + "10 menit bicara setiap hari". *(P0-4, P1-8)*
5. **Home hari pertama tanpa metrik nol**: sembunyikan ring XP/grafik
   minggu sampai ada aktivitas, sisakan misi + satu kemenangan pertama
   ("Selesaikan misi pertama → badge pertama"). Milestone hari pertama
   baru + streak freeze sebagai hadiah milestone. *(P1-5, P1-7)*
6. **"Lanjut bicara" satu ketuk** di Tutor Home/Home memakai setup
   terakhir; panel setup lengkap tetap ada di balik "Atur sesi".
   Gabungkan pilihan mikrofon onboarding ke consent voice pertama agar
   gerbang terasa satu. *(P1-6, P1-9)*
7. **Date picker DOB + hapus attestation switch** (DOB tervalidasi
   server sudah cukup), tambah satu baris alasan privasi DOB. *(P1-9)*
8. **Kartu hasil sesi yang layak dibagikan** (skor, menit, streak, Leri)
   ke WhatsApp/Story — loop sosial termurah untuk segmen 16+. *(P1-7)*
9. **Balas support dari admin + ringkasan harian operator** (funnel,
   pendapatan, provider budget, pembayaran pending, support belum
   dibalas). Tutup MFA admin sebelum produksi berbayar. *(P1-10, P2-15)*
10. **Jembatan antar-mode**: selesai lesson speaking → tawarkan roleplay
    topik sama; selesai voice → tawarkan latihan pelafalan frasa dari
    sesi itu. Konten yang sama terasa dua kali lebih dalam. *(P2-13)*

## Yang jangan diubah

- Kejujuran limit, estimasi, dan skor — ini brand, bukan kekurangan.
- Orb Speak terangkat tanpa label, Leri 3D violet-coral, light default
  learner vs dark premium admin, label "Skor pelafalan" + sub-skor.
- Harga Rp49.000 dan checkout lokal QRIS/e-wallet/VA; semua kursus
  gratis sebagai strategi adopsi.
- Copy anti-menghakimi ("mistakes are welcome", "no pressure ever") dan
  ketiadaan dark pattern streak/langganan.
- Paywall tidak di onboarding; batal mudah dan akses sampai akhir periode.

## Batas review ini

Review berbasis kode, screenshot, dan laporan e2e yang ada di repo pada
26 Desember 2026; bukan pengujian perangkat fisik, bukan data pengguna
nyata, dan bukan penilaian kualitas pedagogis kurikulum atau akurasi
model voice. Harga/kuota dibaca dari seed dan migrasi; keadaan deploy
InstaBox/produksi (key provider, kredensial Midtrans, SMTP) mengikuti
catatan jujur doc 68 dan tidak diverifikasi ulang di sini. Skor adalah
penilaian produk kualitatif untuk memprioritaskan pekerjaan, bukan
metrik terukur.
