# 70 — Audit Design & UX Admin LERIVO (dark premium)

Tanggal: 2026-12-26. Peran: BMad UX audit, read-only kode — tidak ada kode
yang diubah, tidak ada commit. Keputusan pemilik yang dihormati: **dark
premium admin tetap**; audit ini menilai eksekusinya, bukan mengusulkan
ganti tema.

## Metode & bukti

- Baca seluruh `apps/admin/src` (52 file, ±5.246 baris; `styles.css` 440
  baris satu file global) — 9 permukaan: login, overview/dashboard,
  analytics, users, providers, payments, curriculum, audit, support.
- Screenshot di VM dari build statis `apps/admin/dist` yang disajikan
  lokal + server seed lokal yang meniru kontrak API persis seperti
  `domain/types.ts` (data realistis skala ribuan pengguna, 8 provider,
  12 transaksi, 5 level kurikulum, funnel/retensi/event/push). Ini
  **bukan backend Go nyata** — backend nyata butuh DB + seed admin;
  bentuk respons mengikuti kontrak yang dikonsumsi UI, jadi layout,
  kepadatan, dan overflow yang terlihat adalah perilaku UI yang
  sebenarnya pada data seukuran itu. Token sesi di-inject ke salinan
  statis di `/tmp` saja; repo tidak disentuh.
- 12 screenshot: `docs/bmad/screenshots-70/` — 9 halaman desktop
  1440×1100 (`login`, `dashboard`, `analytics`, `users`, `providers`,
  `payments`, `curriculum`, `audit`, `support`) + 3 mobile 390×900
  (`dashboard-mobile`, `users-mobile`, `providers-mobile`).
- Kontras dihitung dari token warna di `styles.css:5-16`.
- Pembanding standar: Linear (kepadatan, keyboard, hierarki tenang),
  Stripe Dashboard (tabel uang, status, drill-down), Vercel (shell,
  tipografi, status deployment/provider).

## Skor per area (/10)

| Area | Skor | Alasan ringkas |
|---|---|---|
| Identitas visual dark premium | **8.0** | Midnight navy + gradien violet→coral konsisten, glow terkendali, radius besar; terasa premium dan khas LERIVO, bukan template admin generik. |
| Shell: sidebar + topbar | **6.0** | Sidebar rapi, tetapi topbar sama di semua halaman (sapaan + search pengguna + Export Report) sehingga judul halaman tenggelam dan konteks halaman lemah. |
| Overview / Dashboard | **6.5** | KPI + chart + health dalam satu layar itu benar; tetapi 5 KPI sempit sampai nilai overflow, chart dua skala tanpa sumbu kedua, panel health jauh lebih panjang dari chart. |
| Analytics | **7.5** | Halaman terkuat: funnel dengan denominator jujur, retensi suppressed, event/push agregat. Kurang: tidak ada ringkasan/insight di atas, halaman sangat panjang. |
| AI Providers | **7.0** | Form lengkap, budget bar, kill-switch berkonfirmasi, dirty-state jujur. Kurang: semua kartu terbuka penuh → halaman sangat panjang, tidak ada ringkasan status di atas. |
| Users | **5.5** | Tabel berfungsi + modal grant/revoke beralasan. Baris terlalu tinggi, dua tombol aksi selalu tampil, tanpa sort/detail pengguna. |
| Payments | **4.5** | Terlemah bersama Audit: transaksi bukan tabel, semua status badge abu-abu sama, form konfigurasi bertabrakan, konfirmasi refund pakai `window.confirm`. |
| Curriculum | **5.5** | Status per level jelas, tetapi kolom "Di database" terpotong keluar kartu pada lebar desktop normal (bukti screenshot) — data inti halaman ini tidak terlihat. |
| Audit Log | **4.5** | Detail mentah JSON, aktor terpotong, tanpa filter/pencarian — sulit dipakai untuk investigasi, padahal itu fungsi audit log. |
| Support | **5.0** | Pesan terbaca, tetapi read-only tanpa triage: status enum mentah, tanpa filter/search/prioritas. |
| Login | **7.5** | Fokus, tenang, premium. Kotak "API server" mengekspos infrastruktur ke layar login produksi; tidak ada show-password. |
| Tabel, form & feedback (lintas halaman) | **5.5** | Loading/empty/error jujur di semua halaman (nilai plus besar), modal fokus-benar; tetapi tanpa skeleton, tanpa sticky header/sort, toast Payments tanpa jenis sukses/error. |
| Responsif / mobile | **5.0** | Tidak rusak total, tetapi nav jadi deretan ikon tanpa label, tabel scroll horizontal memotong kolom, KPI bertumpuk satu-satu sangat panjang. |
| Aksesibilitas | **6.5** | `focus-visible`, aria-pressed, tooltip chart keyboard, reduced-motion, label form — di atas rata-rata. Kontras teks faint dan teks putih di atas gradien magenta/coral di bawah AA untuk teks kecil. |
| Konsistensi bahasa & istilah | **5.0** | Campuran EN/ID tanpa pola: "Dashboard/Users/View All/Export Report" vs "Muat ulang/Pendapatan/Kata sandi"; enum mentah tampil ke pengguna (`in_progress`, `premium_monthly`). |
| **Rata-rata** | **≈6.0** | Fondasi visual dan kejujuran data kuat; yang tertinggal adalah kepadatan, hierarki per halaman, dan kedalaman operasional ala Stripe/Linear. |

## Yang sudah world-class (pertahankan)

1. **Kejujuran data sebagai fitur UX.** Setiap halaman punya loading,
   empty, dan error state dengan retry (`shared/components/ui.tsx`);
   retensi kohort kecil ditampilkan "Disembunyikan" beserta alasannya,
   bukan persen menyesatkan; provider belum siap tidak pernah tampil
   "Siap"; pendapatan dibedakan dari estimasi biaya. Stripe/Linear pun
   menekankan ini — LERIVO sudah di jalur yang benar.
2. **Identitas.** Gradien violet→magenta→coral dipakai konsisten untuk
   nav aktif, tombol primer, chart, badge Premium, level CEFR. Sekali
   lihat tahu ini LERIVO.
3. **Keamanan yang terlihat.** API key write-only + masked, kill switch
   provider wajib konfirmasi modal dengan konsekuensi tertulis, grant/
   revoke Premium wajib alasan teraudit, import kurikulum berkonfirmasi
   dengan hash + jumlah konten.
4. **Detail interaksi.** Segmented control `aria-pressed`, tooltip chart
   bisa diakses keyboard, modal mengembalikan fokus ke pemicu,
   `prefers-reduced-motion` dihormati, pencarian Users di-debounce
   350 ms, form provider memperingatkan bila server berubah di belakang
   edit lokal (`ProviderCard.tsx`, serverChanged).

## Temuan berperingkat

### P0 — data/aksi inti rusak atau menyesatkan

**P0-1. Curriculum: kolom "Di database (learner)" tidak terlihat.**
Screenshot `curriculum.png`: header terpotong jadi "DI DAT." dan seluruh
nilai kolom database berada di luar kartu (harus scroll horizontal di
dalam kartu, tanpa petunjuk). Penyebab: `table{min-width:640px}`
(`styles.css:232`) berlaku global, sedangkan kartu level ±520–560 px
dalam grid 2 kolom. Ini kolom pembanding file vs database — inti
halaman. Perbaikan arah: tabel hitungan dikecualikan dari min-width
global (mis. `.count-table{min-width:0}`) dan angka rata kanan tabular.

**P0-2. Overview: nilai KPI overflow kartu.**
Screenshot `dashboard.png`: "Rp1.715.000" menyentuh/melewati tepi kanan
kartu Pendapatan; label "Premium Users" patah dua baris; sub-teks KPI
dipaksa sempit oleh `.kpi-sub{max-width:58%}` (`styles.css:374-376`,
sisa perbaikan smoke-test yang bertumpuk dua kali) sehingga "dari 5.214
total pengguna" jadi 3 baris. Lima KPI dalam satu baris pada 1440 px
terlalu sempit untuk nilai mata uang Indonesia. Arah: KPI uang diberi
ruang lebih (grid 3+2 atau nilai `clamp()`), sub-teks tanpa max-width,
sparkline dipindah ke bawah nilai selebar kartu, bukan pojok kanan
bawah yang terlepas dari angka.

**P0-3. Payments: tombol Simpan menimpa label switch.**
Screenshot `payments.png`: "Aktifkan checkout" tertutup tombol "Simpan
konfigurasi" — switch dan tombol dirender inline tanpa kontainer/gap
(`PaymentsPage.tsx`, sesudah toolbar konfigurasi). Aksi simpan
konfigurasi gateway adalah aksi kritis; tampilannya bertabrakan.

**P0-4. Chart Voice Activity: dua seri, satu sumbu, skala berbeda.**
`VoiceChart.tsx` menormalisasi voice minutes dan active users ke
maksimum masing-masing, tetapi hanya sumbu voice yang berlabel. Garis
oranye (users) terlihat setinggi garis voice padahal nilainya ±2× lebih
kecil — pembaca menyimpulkan keduanya sebanding. Stripe/Vercel tidak
pernah menggambar dual-axis tanpa sumbu kedua. Arah: sumbu kanan untuk
users, atau normalisasi jujur + label "skala terpisah", atau pisah dua
panel kecil.

### P1 — hierarki, kepadatan, dan kedalaman operasional

**P1-1. Topbar tidak pernah berubah; judul halaman tenggelam.**
Di semua halaman, elemen terbesar adalah "Selamat pagi, Juragan" +
"Cari pengguna…" + tanggal + Export Report (`app/App.tsx:88-117`),
sedangkan judul halaman ("Users", "Payments") hanya `h2` 1,12 rem di
bawahnya. Akibatnya: (a) hierarki terbalik — sapaan lebih penting dari
konteks; (b) search pengguna tampil juga di Payments/Audit/Support
sehingga membingungkan (mencari di sana melompat ke Users); (c) Export
Report (JSON overview) tampil di semua halaman padahal hanya relevan
di Dashboard; (d) `h1` dokumen adalah sapaan, bukan judul halaman —
buruk untuk screen reader dan orientasi. Linear/Vercel: judul halaman
adalah elemen teratas, aksi kontekstual di kanan judul. Arah: topbar
ramping (breadcrumb/judul halaman + aksi halaman), sapaan hanya di
Dashboard, search global diberi label jujur atau dipindah jadi command
palette (⌘K) yang memang pola Linear.

**P1-2. Kepadatan data jauh di bawah standar dashboard operasional.**
Baris Users ±92 px karena tombol Grant/Revoke bertumpuk vertikal
(`users.png`); 20 pengguna = ±1.850 px scroll. Payments satu transaksi
satu kartu besar; Support satu pesan satu kartu; Providers satu kartu
form penuh per provider (8 provider = halaman belasan ribu px).
Linear/Stripe menampilkan 2–3× data dalam viewport yang sama dengan
baris 36–44 px dan aksi muncul saat hover/fokus atau dalam menu "…".
Arah: baris tabel kompak, aksi baris jadi satu tombol/menu, kartu
provider bisa dilipat (ringkasan status + budget selalu terlihat, form
dibuka saat perlu), transaksi Payments jadi tabel sungguhan.

**P1-3. Payments: status tidak bisa dipindai.**
Semua status (`paid`, `failed`, `pending`, `expired`) memakai
`badge plain` abu-abu yang sama (`PaymentsPage.tsx`); jumlah uang tidak
rata kanan/tabular; plan tampil sebagai enum `premium_monthly`;
search + filter status dirender full-width bertumpuk karena input
berada di dalam `.card-head` tanpa pembatas lebar. Di Stripe, status
berwarna semantik dan nominal adalah kolom paling mudah dipindai.
Juga: tidak ada ringkasan (pendapatan hari ini, pending, gagal) di
atas daftar; konfirmasi refund memakai `window.confirm`
(`PaymentsPage.tsx:71`) — satu-satunya dialog native di aplikasi yang
punya sistem modal sendiri; toast Payments tidak memakai jenis
`ok`/`err` (`PaymentsPage.tsx:61-77`) sehingga sukses dan gagal
terlihat sama; pencarian transaksi menembak API tiap ketikan tanpa
debounce (bandingkan Users yang benar).

**P1-4. Audit Log tidak bisa dipakai investigasi.**
Detail tampil sebagai JSON mentah terpotong dengan `word-break:break-all`
(`audit.png`), aktor hanya 8 karakter ID yang patah baris, target
panjang patah di tengah kata, dan tidak ada filter aksi/aktor/tanggal
maupun pencarian. Fungsi audit log adalah menjawab "siapa mengubah apa
kapan" — saat ini jawabannya harus dibaca dari JSON. Arah: detail
diterjemahkan jadi kalimat ("Budget harian → $25,00 · enabled"), aktor
nama+email, filter per aksi, baris bisa dibuka (expand) untuk JSON
mentah bila perlu.

**P1-5. Users: aksi tidak kontekstual, tanpa detail.**
Grant Premium dan Revoke selalu tampil berdua, termasuk Revoke untuk
pengguna Free yang tidak punya entitlement (server menjawab "tidak
punya entitlement" — perjalanan sia-sia) dan Grant untuk yang sudah
Premium tanpa info sampai kapan. Tidak ada halaman/drawer detail
pengguna (riwayat pembayaran, sesi voice, entitlement aktif), tidak
ada sort kolom, kolom Role hampir selalu "learner" memakan lebar,
tanggal "Last Active" patah dua baris. Arah: satu aksi primer sesuai
plan + menu sekunder, klik baris membuka drawer detail, sort
voice/last-active, tanggal relatif ("2 jam lalu") dengan tooltip
absolut.

**P1-6. Overview: panel Provider Health tidak seimbang.**
Delapan provider dirender semua dengan badge yang sering turun ke baris
berikutnya (`dashboard.png`), membuat kolom kanan ±2× tinggi kartu
chart dan menyisakan ruang kosong besar di bawah chart-stats. Arah:
ringkasan "6 dari 8 siap · 1 peringatan budget" + hanya provider
bermasalah yang ditampilkan, sisanya di halaman Providers; atau health
jadi strip horizontal di bawah KPI.

**P1-7. Providers: tidak ada ringkasan, semua form terbuka.**
Halaman terpanjang di admin. Admin yang hanya ingin tahu "apakah stack
sehat dan berapa budget terpakai" harus scroll melewati 8 form.
Label form mencampur istilah teknis mentah ke UI
("Saat budget habis (onBudgetExceeded)"), nilai cost tampil `0.012`
tanpa konteks satuan per menit di dalam field, select fallback
terpotong ("fallback — pakai provider be…"). Arah: strip ringkasan per
capability di atas, kartu dilipat secara default kecuali yang
bermasalah, satuan sebagai suffix di field.

**P1-8. Analytics kuat tapi tanpa pintu masuk.**
Tidak ada KPI ringkas/insight di atas ("konversi terdaftar→voice 37%,
turun dari periode lalu"), tidak ada perbandingan antar-periode
(delta), funnel dan retensi tidak bisa di-drill, halaman sangat
panjang (funnel → retensi → chart → event → push). Penjelasan
metodologi memakan satu kartu penuh di atas sebelum data pertama.
Arah: baris ringkasan 4 angka + delta vs periode sebelumnya,
metodologi jadi catatan kaki/tooltip, insight otomatis sederhana dari
data yang sudah ada (tahap funnel dengan drop terbesar).

**P1-9. Support: kotak masuk tanpa triage.**
Status enum mentah (`received`, `in_progress`) dengan badge abu-abu
sama, tanpa penanda belum dibaca, tanpa filter status/search, tanpa
info plan pengguna (pengguna Premium yang komplain bayar harus
diprioritaskan), dan halaman menyatakan read-only di paragraf panjang.
Arah minimal: badge status semantik + label Indonesia, filter status,
badge plan, urutan prioritas; arah penuh: balas/ubah status dari panel
(butuh endpoint backend — di luar audit design).

**P1-10. Bahasa antarmuka campur EN/ID tanpa aturan.**
Nav dan judul campur ("Dashboard, Analytics, Users, AI Providers,
Payments, Curriculum, Audit Log, Support" vs isi "Muat ulang,
Pendapatan, Kata sandi, Pencarian"), tombol campur ("Export Report,
View All Users →, Grant Premium" vs "Simpan konfigurasi, Muat lebih
lama"), enum mentah tampil (`premium_monthly`, `in_progress`,
`realtime_conversation`). Untuk admin satu orang ini bukan penghalang,
tetapi terasa belum selesai dibanding produk yang UI learner-nya sudah
bilingual rapi. Arah: putuskan bahasa admin (Indonesia, istilah teknis
tetap Inggris) dan terapkan konsisten; enum selalu lewat label map.

### P2 — polesan dan konsistensi

- **Tipografi tidak benar-benar termuat.** `styles.css:15` menyebut
  "Plus Jakarta Sans" tetapi tidak ada `@font-face`/link font di mana
  pun — di mesin tanpa font itu, admin jatuh ke system-ui. Screenshot
  VM ini membuktikannya (render bukan Plus Jakarta Sans). Self-host
  font (tanpa CDN) agar premium-nya konsisten di semua mesin.
- **Angka tidak tabular.** Tidak ada `font-variant-numeric: tabular-nums`
  di seluruh CSS; kolom uang/voice/audit bergeser antar baris. Stripe
  dan Linear tabular di semua angka data. Presisi biaya juga
  membingungkan: KPI "$2.0412" (4 desimal) vs provider "$18.42"
  (`format.ts` fmtUsdFromMicro).
- **Kontras.** Teks `--faint #767cb0` di atas panel ≈4,13:1 — di bawah
  AA 4,5:1 untuk teks kecil (label tabel, tiny, placeholder). Teks
  putih di atas ujung magenta gradien ≈3,46:1 dan coral ≈3,67:1 —
  tombol primer/nav aktif teksnya besar-tebal sehingga lolos AA-large,
  tetapi badge Premium kecil tidak. `--muted` (7,23:1) dan teks utama
  (14,89:1) aman.
- **Sidebar.** Nama admin terpotong "Juragan Ad…" dan email patah,
  catatan `API: http://… (same-origin)` selalu tampil di produksi —
  info infrastruktur yang tidak perlu dilihat tiap hari; cukup di
  Login/dev. Ikon nav tidak punya badge hitungan (support belum
  dibaca, provider bermasalah) — peluang sinyal operasional murah.
- **Login.** Kotak "API server: …" tampil juga di build produksi
  (kontrol override-nya memang dev-only, labelnya tidak). Tidak ada
  toggle lihat kata sandi, tidak ada tautan lupa kata sandi/petunjuk
  pemulihan. Selain itu login sudah bagus.
- **Feedback.** Loading selalu spinner di tengah kartu; skeleton yang
  meniru layout (pola Vercel/Linear) akan terasa jauh lebih cepat.
  Toast tidak punya ikon/jenis konsisten (lihat Payments), tidak bisa
  ditutup manual, error hilang sendiri 7 detik.
- **Tabel.** Header tidak sticky saat scroll panjang, tidak ada sort,
  tidak ada pilihan kepadatan, checkbox/bulk action tidak ada (belum
  perlu sekarang, tetapi grant massal akan membutuhkannya).
- **Mobile.** Nav jadi ikon tanpa label (hanya item aktif berlabel) —
  8 ikon mirip sulit dibedakan; tabel memotong kolom kanan tanpa
  petunjuk scroll (`users-mobile.png`: badge Premium terpotong "Prem");
  Export Report + search memakan layar pertama sebelum data. Admin
  memang desktop-first, tetapi cek status dari HP (provider down,
  support masuk) adalah skenario nyata.
- **Konsistensi komponen.** 13 inline `style={{}}` tersebar; `.kpi-sub`
  didefinisikan tiga kali; bagian "fixes from visual smoke test" di
  tengah `styles.css` menambal aturan sebelumnya — tanda CSS global
  satu file mulai sulit dirawat seiring halaman bertambah. Ikon mahkota
  badge Premium memakai karakter "♛" (`ui.tsx` PlanBadge), bukan ikon
  SVG seperti sistem ikon lainnya.
- **Affordance.** Baris tabel terlihat bisa diklik (hover) padahal
  tidak; kartu provider/health tidak menunjukkan mana yang bisa
  dibuka; tombol "View All →" ghost sangat samar dibanding bobot
  informasinya.

## Perbandingan standar dunia

| Dimensi | Linear / Stripe / Vercel | LERIVO Admin sekarang | Jarak |
|---|---|---|---|
| Hierarki halaman | Judul halaman + aksi kontekstual teratas | Sapaan + search global selalu teratas | Jauh (P1-1) |
| Kepadatan | Baris 36–44 px, aksi saat hover | Baris ±92 px, kartu besar per item | Jauh (P1-2) |
| Tabel uang/status | Status semantik, nominal tabular rata kanan, drill-down | Badge abu-abu, kartu transaksi, tanpa detail | Jauh (P1-3) |
| Kejujuran data | Denominator, suppressed, status apa adanya | Sama kuatnya | Setara |
| Identitas visual | Khas tapi tenang | Khas dan premium, glow lebih berani | Setara/unggul khas |
| Keyboard & kecepatan rasa | ⌘K, shortcut, skeleton, optimistic | Tooltip keyboard, tanpa ⌘K/skeleton | Sedang |
| Form konfigurasi | Ringkasan → edit terfokus, dirty-state jelas | Semua form terbuka, dirty-state ada | Sedang (P1-7) |
| Mobile | Cek status nyaman | Bisa, tapi ikon tanpa label + tabel terpotong | Sedang |

## Rekomendasi urutan perbaikan (tanpa mengubah keputusan dark premium)

1. **Perbaiki yang rusak (P0):** min-width tabel kurikulum, grid KPI
   overview, tabrakan switch Payments, sumbu kedua chart.
2. **Shell baru:** judul halaman sebagai h1 + aksi kontekstual; sapaan
   hanya Dashboard; search jadi ⌘K atau label jujur; badge hitungan di
   nav (support, provider bermasalah).
3. **Payments jadi tabel Stripe-like:** status berwarna, nominal
   tabular rata kanan, ringkasan di atas, modal refund (ganti
   `window.confirm`), toast berjenis, debounce search.
4. **Kepadatan:** baris Users kompak + aksi kontekstual + drawer
   detail; kartu provider dilipat + strip ringkasan; health overview
   diringkas ke yang bermasalah.
5. **Audit & Support bisa ditriage:** detail audit jadi kalimat +
   filter; support badge semantik + filter + plan pengguna.
6. **Analytics diberi pintu:** ringkasan + delta periode, metodologi
   jadi catatan kaki.
7. **Polesan sistem:** self-host Plus Jakarta Sans, tabular-nums,
   naikkan kontras `--faint`, satu bahasa admin, skeleton loading,
   label nav mobile.

Tidak ada rekomendasi mengganti tema: dark premium adalah aset
identitas admin ini (8/10). Yang membuatnya belum world-class bukan
warnanya, melainkan hierarki per halaman, kepadatan, dan kedalaman
operasional — semuanya bisa diperbaiki di dalam bahasa visual yang
sama.

## Batasan audit

- Screenshot memakai seed lokal peniru kontrak API, bukan backend Go
  nyata; angka pada screenshot adalah data contoh realistis, bukan
  data produksi. Temuan layout/overflow tidak bergantung pada nilai
  persisnya.
- Interaksi yang butuh sesi nyata (modal grant/revoke, kill switch,
  import) dinilai dari kode, bukan diklik di browser hidup.
- Audit ini design/UX saja; kebenaran data, keamanan, dan performa
  backend di luar cakupan (sudah diaudit slice lain).
