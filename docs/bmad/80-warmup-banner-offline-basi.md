# 80 — Banner offline basi dari warmUpApi: ping yang diabaikan tidak lagi menggerakkan banner

Menindaklanjuti temuan sekunder doc 79 (belum diperbaiki di sana):
kegagalan `warmUpApi()` yang selesai sesudah bootstrap sukses bisa
menyalakan banner offline basi di layar Welcome sampai
Retry/online/request sukses berikutnya.

## Root cause (terbukti dari kode + tes reproduksi)

Urutan event:

1. `App.tsx` memanggil `warmUpApi()` saat web load; ping `/health`
   berjalan konkuren dengan bootstrap dan memakai `apiRequest`
   (GET, retry 2× dengan backoff 700/1800 ms, timeout 20 s).
2. Setiap request melaporkan connectivity saat *selesai*:
   `rawRequest` memanggil `connectivityHandler(false)` pada
   kegagalan transport/gateway dan `(true)` pada respons HTTP.
   Handler di `AppContext.tsx` last-writer-wins: `offline = !online`,
   tanpa membedakan request mana yang lebih baru.
3. Ping yang dimulai sebelum host bangun bisa selesai paling akhir:
   bootstrap sukses (`true`, banner mati, Welcome signed-out), lalu
   attempt ping yang menggantung timeout/gagal (`false`, banner
   nyala), diulang attempt retry-nya. Di Welcome tidak ada request
   periodik, jadi banner basi bertahan sampai Retry/online/request
   sukses berikutnya.

Tes regresi baru mereproduksi persis urutan itu terhadap kode lama:
events connectivity `true,false,false,false` (bootstrap sukses, lalu
3 attempt ping gagal) dan banner berakhir nyala.

## Perbaikan (root-cause, literal, hanya race ini)

Hasil ping memang *diabaikan by design* ("bootstrap surfaces real
errors"), jadi ping tidak boleh menggerakkan banner sama sekali —
simetrisnya, ping sukses yang selesai sesudah bootstrap gagal juga
tidak boleh mematikan banner yang jujur.

- `httpClient.ts`: opsi internal `reportConnectivity?: boolean`
  (default `true`, perilaku semua request nyata tidak berubah);
  tiga laporan connectivity di `rawRequest` menghormatinya;
  `warmUpApi()` mengirim `reportConnectivity: false`.
- `AppContext.tsx`: hanya komentar handler yang diselaraskan.
- Tidak ada perubahan desain, label, timeout, atau assertion lain.
  Kegagalan sungguhan tetap menyalakan banner lewat request nyata
  (bootstrap/login/dll), dan sukses nyata tetap mematikannya.

Sisa jujur: last-writer-wins antar-request *nyata* yang konkuren
tidak diubah (di luar temuan doc 79); request nyata berikutnya
selalu mengoreksi banner, dan tidak ada jalur signed-out tanpa
request nyata seperti ping ini.

## Bukti tes

- `apps/mobile/tests/warmUpOfflineBanner.test.ts`
  (`npm run test:warmup`, masuk rantai `npm test`): memuat
  `httpClient` asli di Node (stub modul native react-native/
  expo-secure-store, fetch mock terkendali, backoff retry
  dipercepat di tes saja).
  - Sebelum perbaikan: **1 pass, 1 fail** — tes race gagal dengan
    events `true,false,false,false`, banner nyala.
  - Sesudah: **2/2 pass** — hanya bootstrap yang melaporkan
    connectivity (`[true]`), banner tetap mati; dan kegagalan
    request sungguhan menyalakan banner, sukses berikutnya
    mematikannya.
- Suite mobile penuh `npm test`: **257 pass, 0 fail** (39 file tes,
  termasuk 2 tes baru).
- Typecheck mobile `tsc --noEmit`: bersih.
- E2E penuh `bash e2e/run.sh`: **42 passed (1,7 mnt), exit 0**,
  dua kali — sesudah perbaikan warm-up, dan sekali lagi sesudah
  pengetatan assertion luminansi di bawah. (PG portable disalin ke
  `/var/tmp/lerivo-pg-doc80/pg` karena `nobody` tidak bisa
  menembus `$HOME` di VM ini; `E2E_PG_BIN` diarahkan ke sana.)

## Cek sekunder: klaim luminansi SignIn lulus palsu

Diverifikasi dari kode, tidak diubah di luar yang terbukti:

- `design73Learner.test.ts` tidak punya assertion luminansi layar
  SignIn; ia menghitung kontras pasangan token (primary/lavenderSoft,
  toast, gradien gelap, border) dari hex token.
- Assertion luminansi e2e ada di `e2e/tests/04-…` tes "home tampil
  terang (tema light default)": sesudah `loginLearnerUI(page)`,
  elemen ber-latar opak terbesar harus luminansi > 0,6.
  Kelemahan terbukti dari kode: tes itu tidak memaku layar Home
  terlihat sebelum mengukur, dan `loginLearnerUI` bisa kembali
  begitu input email hilang (transisi pasca-login) sebelum Home
  ter-render — jadi pengukuran bisa mengenai layar transisi/SignIn
  yang terang dan lulus tanpa membuktikan Home terang. Itu
  false-pass yang nyata secara jalur kode, bukan sekadar teori;
  apakah run tertentu benar-benar mengukur SignIn tidak terbukti.
- Karena terbukti dan perbaikannya sepele + aman (mengetatkan,
  bukan melonggarkan): tes e2e 04 kini memaku tab Home terlihat
  (`getByRole('tab')`, penanda Home yang sama dengan helper)
  sebelum mengukur luminansi. E2E penuh sesudahnya tetap
  **42 passed**. Kelemahan teoretis lain pada pengukur (alpha
  sangat kecil dihitung opak, elemen tertutup/di luar viewport
  ikut dihitung) tidak diubah: elemen latar tema adalah yang
  terbesar di Home, dan tidak ada bukti false-pass dari jalur itu.

## Status

- Commit lokal saja; **tidak push, tidak deploy InstaBox** —
  menunggu approval Juragan. Remote tetap `519eb48`, deployed
  InstaBox tidak berubah.
