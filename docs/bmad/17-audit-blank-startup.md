# 17 — Audit layar blank navy saat APK dibuka (24 Dec 2026)

## Gejala

Juragan memasang APK preview (remote `ca84680`, backend InstaBox) di HP
Android; aplikasi terbuka ke layar navy kosong, tanpa logo, spinner,
atau pesan error (screenshot `1000221120_0_w7hb.jpg`).

## Akar masalah (terbukti)

Piksel screenshot persis `#17123B`. Warna itu hanya ada di satu tempat
di jalur startup: view fallback di `App.tsx` lama —

```tsx
const [fontsLoaded] = useFonts({ ... });
if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: '#17123B' }} />;
```

- Bukan splash native (`#0F1B3D`, beda warna, dan splash native
  menampilkan ikon).
- Bukan backend: `GET /healthz` dan `/v1/health` di InstaBox menjawab
  `{"status":"ok"}` HTTP 200 dari luar (±0,4 dtk) saat audit.
- Bukan URL API: bundle di dalam APK lama terverifikasi memuat
  `18080-….instabox.tech`.
- Bukan modul native voice: `requireOptionalNativeModule`, dan JS
  terbukti jalan sampai render fallback font.

`useFonts` mengembalikan `[loaded, error]`; kode lama membuang
`error`. Bila pemuatan font gagal atau menggantung di perangkat,
`fontsLoaded` tidak pernah `true` dan aplikasi blank selamanya tanpa
pesan dan tanpa jalan keluar. Kenapa persisnya font gagal di HP
Juragan tidak bisa dibuktikan dari VM (tidak ada emulator/logcat);
yang terbukti adalah gerbangnya yang membuat kegagalan apa pun jadi
blank permanen.

## Perbaikan

1. **Gerbang font tidak lagi memblokir** (`src/data/startupGate.ts`,
   unit-tested): font error atau >4 detik → aplikasi lanjut dengan
   font sistem. Selama menunggu, layar loading bermerek (LERIVO +
   spinner), bukan view kosong.
2. **Font di-embed native** lewat config plugin `expo-font` di
   `app.json` (8 file di `assets/fonts/`, tersalin ke
   `android/app/src/main/assets/fonts` saat prebuild), tidak hanya
   bergantung load runtime.
3. **Error boundary startup**: crash render pertama menampilkan error
   jujur + tombol "Try again", tidak pernah blank.
4. **Bootstrap Splash berbatas waktu** (20 detik): server lambat/pause
   atau secure storage menggantung → banner error + "Try again" /
   "Continue to sign in" yang sudah ada, bukan spinner selamanya.
   `loadRefreshToken` juga di-race timeout 5 detik.

## Bukti tes

- `npm run test:startup` 5/5 (gerbang font ready/loading/error/
  timeout, gerbang boot).
- `npm run test:voice` 8/8, `tsc --noEmit` strict bersih.
- Export web sukses dengan `EXPO_PUBLIC_API_URL` InstaBox.
- APK baru: lihat laporan pengiriman (ukuran + SHA-256 + verifikasi
  isi APK: `assets/fonts/*.ttf`, URL InstaBox di bundle).

## Gap jujur

- Penyebab persis font gagal di HP Juragan belum terbukti (butuh
  logcat/perangkat); perbaikan membuat kegagalan itu tidak lagi
  fatal apa pun penyebabnya.
- Belum ada emulator di VM; bukti perangkat fisik tetap dari Juragan
  memasang APK baru.
