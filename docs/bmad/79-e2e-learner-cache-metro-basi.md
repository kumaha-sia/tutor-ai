# 79 — Root cause 8 kegagalan UI learner e2e: cache Metro basi membake URL InstaBox

Menindaklanjuti catatan doc 78 (e2e 34/42, 8 tes UI learner timeout
"server tidak dapat dicapai" saat cek sesi, ter-reproduksi di HEAD
bersih sebelum slice SECURITY_GATE). BMad: 2 agent Analyst paralel
(jalur cek sesi learner; gateway/infra tes), lalu implementasi + QA.

## Root cause (terbukti, bukan regresi kode aplikasi)

Bundle learner hasil `expo export` di e2e membake
`EXPO_PUBLIC_API_URL=https://18080-…instabox.tech` (host deploy
InstaBox), bukan `/v1` same-origin yang diset `e2e/run.sh`. Browser
learner menembak host InstaBox (pause saat idle) untuk health/login/
cek sesi → semua gagal transport → banner offline persis seperti
yang terlihat. Tes API lulus (Node helper langsung ke gateway),
admin UI lulus (Vite same-origin tanpa env inline), smoke learner
lulus (teks Welcome tetap render di bawah banner).

Mekanisme: `EXPO_PUBLIC_*` di-inline saat transform Metro
(`apps/mobile/src/data/config.ts`), dan cache key Metro tidak
mencakup env var. `e2e/run.sh` mengarahkan `TMPDIR` ke
`~/.cache/lerivo-e2e/tmp` persisten dan export tanpa `--clear`,
jadi transform `config.ts` dari build deploy InstaBox 27 Des 2026
(cache bertimestamp 27 Des 03:31 UTC, mendahului run e2e 28 Des)
dipakai ulang. Itu juga menjelaskan reproduksi di HEAD bersih:
penyebabnya cache mesin, bukan perubahan kode. CI tidak kena
(cache selalu segar).

Bukti: keempat work-dir e2e 28 Des memuat bundle identik dengan
`normaliseBaseUrl(…)("https://18080-…instabox.tech")`; run
reproduksi slice ini (`E2E_KEEP=1 bash e2e/run.sh`) mengulang
persis 34/42 dengan 8 tes yang sama gagal.

## Perbaikan (`e2e/run.sh` saja, tanpa sentuh kode aplikasi)

1. `expo export --platform web --clear` — cache Metro dibersihkan
   tiap export e2e.
2. Assertion pasca-build (juga berlaku untuk `E2E_REUSE_BUILD=1`):
   nilai `EXPO_PUBLIC_API_URL` ter-bake di bundle learner harus
   persis `"/v1"`; selain itu run gagal keras di tahap build
   dengan pesan penyebab, bukan 8 timeout UI. Assertion terbukti
   menolak bundle basi lama (`baked="https://…instabox.tech"`,
   exit 1) sebelum perbaikan dijalankan.

Tidak ada timeout dinaikkan, tidak ada assertion tes dilonggarkan.

## Bukti run

- Sebelum: `E2E_KEEP=1 bash e2e/run.sh` → **34 passed, 8 failed**
  (9,9 mnt), 8 tes UI/UI+API learner yang sama seperti doc 78.
- Sesudah: perintah yang sama → **42 passed (1,7 mnt), exit 0**,
  log `[e2e] bundle learner terverifikasi: EXPO_PUBLIC_API_URL=/v1`,
  bundle baru tidak mengandung `instabox` sama sekali.

## Sisa jujur

- Bahaya simetris di luar e2e: build manual learner di VM yang
  berbagi `TMPDIR`/cache Metro dengan build ber-env lain tanpa
  `--clear` bisa membake URL yang salah ke bundle deploy. Aturan
  praktis: export learner manual selalu `--clear` bila
  `EXPO_PUBLIC_API_URL` berbeda dari build sebelumnya di mesin
  yang sama. `deploy/Dockerfile.web` tidak diubah (cache di image
  segar; ARG berubah menginvalidasi layer).
- Temuan sekunder Analyst, belum diperbaiki (bukan penyebab 8
  kegagalan): kegagalan `warmUpApi()` yang selesai sesudah
  bootstrap sukses bisa menyalakan banner offline basi di layar
  Welcome sampai Retry/online/request sukses berikutnya
  (`AppContext.tsx` connectivity handler). Layak slice kecil
  tersendiri bila Juragan mau.
- Push tetap menunggu approval Juragan; remote tetap `f3b263b`.
