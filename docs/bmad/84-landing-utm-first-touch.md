# 84 — Landing publik + atribusi UTM first-touch (1 Januari 2027)

Slice pertama top-of-funnel dari brief 1 Januari 2027: landing page
+ atribusi UTM. Referral dan nurture email adalah slice berikutnya
(nurture menunggu kredensial SMTP).

## Keputusan jalur

Landing hidup di **`/landing/`** dalam image web yang sama
(learner `/`, admin `/admin/`), statis tanpa build step
(`apps/landing/index.html` + `assets/`). Root `/` tetap aplikasi
learner — pengguna lama dan bookmark tidak digeser; memindahkan
learner ke `/app/` demi landing di root adalah keputusan URL/domain
tersendiri menjelang rilis, bukan efek samping slice ini. Link
kampanye: `/landing/?utm_source=threads&utm_medium=social&utm_campaign=launch`.

Desain persis mockup yang disetujui Juragan (struktur Praktika +
metode 3 langkah Speak: hero Leri 3D mengoreksi kalimat, skor
pelafalan 83 + sub-skor, harga Rp49.000/bulan sesudah trial 7 hari
di hero, light violet-coral, tanpa testimoni/angka karangan),
responsif ≤760px. Yang ditambah dari mockup hanya fungsi: anchor
nav nyata, CTA ke learner, alt teks, meta description/OG, dan
skrip UTM. Screenshot desktop 1280px + mobile 390px di
`docs/bmad/screenshots-84/` (gitignored seperti screenshot QA lain)
**identik byte-per-byte** (md5 sama) dengan screenshot mockup yang
disetujui.

## Alur UTM (first-touch, brief §2)

1. Landing menangkap `utm_source/medium/campaign` pertama,
   menyimpannya di localStorage `lerivo.utm.firstTouch` (origin sama
   dengan learner), dan meneruskannya ke semua CTA (`/?utm_...`).
   Kunjungan berikutnya dengan UTM lain tidak menimpa first-touch.
2. Learner web (`apps/mobile/src/data/attribution*.ts`) membaca
   first-touch itu — atau menangkap UTM dari URL-nya sendiri bila
   link kampanye langsung ke `/` — dan mengirim `attribution` saat
   register. Native: kosong jujur (deep-link atribusi belum dibangun).
3. API (`auth.go`) membersihkan nilai dengan pola token pendek
   (nilai kotor dibuang per field, pendaftaran tidak pernah gagal
   karena atribusi) dan menyimpan ke `users.utm_source/medium/
   campaign` (migrasi 0034, check constraint pola yang sama).
   Kosong = langsung/tanpa kampanye, termasuk user lama.
4. Admin Analytics menampilkan "Pendaftaran per source"
   (`registrationsBySource` dari `GET /v1/admin/analytics`, grup
   nyata dalam jendela yang sama dengan funnel; source kosong
   dilabeli "Langsung / tanpa UTM").

## Bukti

- e2e suite penuh hijau **47/47** (sebelumnya 42), termasuk
  `07-landing-utm` 5 tes: konten hero/harga/tanpa testimoni, aset
  Leri termuat, first-touch tersimpan + tidak ditimpa + CTA
  meneruskan UTM sampai learner Welcome, mobile 390px tanpa
  overflow, register `attribution` tersimpan di DB + agregat admin
  per source/campaign, attribution kotor dibuang. Catatan jujur:
  jalur kirim learner dibuktikan unit test core + wiring register;
  e2e register memakai payload API yang sama (pola suite yang ada,
  register UI penuh tidak ada di suite).
- Unit: mobile `test:attribution` 5/5 (ikut `npm test`), admin
  `npm test` 46/46 + typecheck, mobile typecheck.
- Go: `landing_utm_test.go` (tersimpan + grup analytics; kotor
  dibuang) — di VM tanpa `TEST_DATABASE_URL` tes integrasi Go
  ter-skip seperti biasa; jalur DB yang sama dibuktikan e2e stack
  penuh (PG portable + migrasi 0034 jalan di sana).
- Deploy: `deploy/Dockerfile.web` menyalin `apps/landing` ke
  `html/landing/`, `deploy/nginx.conf` melayani `/landing/` dengan
  CSP + cache aset immutable. **Belum di-push/deploy** — commit
  lokal saja; image Docker belum dibangun di VM ini (nginx.conf
  belum diuji `nginx -t`, topologi yang sama dibuktikan gateway e2e).

## Batas jujur / belum

- Belum live: tidak ada push/deploy di slice ini.
- Footer "Syarat · Privasi · Hubungi kami" masih teks seperti
  mockup (halaman legal publik belum ada; legal draft 0.3-draft
  hidup di dalam aplikasi).
- Atribusi native (deep link) dan referral/nurture: slice berikut.
- Konversi nyata belum bisa diklaim sebelum ada trafik.
