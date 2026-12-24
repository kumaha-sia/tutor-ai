# 15 — QA Mandiri Audio Native Android (BMad QA)

Verifikasi independen atas `12-architecture-audio-native-android.md`,
`13-audit-protokol-voice-untuk-native.md`, dan
`14-implementasi-audio-native.md`, dijalankan ulang 24 Des 2026 di VM
ini. QA ini tidak mengubah kode: tidak ditemukan bug kecil yang jelas
yang perlu diperbaiki. Satu ketidakakuratan dokumen ditemukan (§5).

**Vonis: lulus QA statis/build/unit. Belum terbukti di HP fisik** —
label gap `14` §6 tetap berlaku penuh (§6 di bawah).

## 1. APK: ada, ukuran + SHA cocok klaim `14` §5

| Cek | Hasil |
|---|---|
| Path | `apps/mobile/dist/lerivo-preview.apk` ada (biner lokal, gitignore) |
| Ukuran | **69.655.366 byte** — persis klaim `14` §5 |
| SHA-256 | `f5753799879d6db24208c752a9d4d9947abd6759ff1d42059dfbf6f49040da0e` — persis klaim `14` §5 |
| Badging (`aapt2` 35.0.1 dari `~/workspace/tools/android-sdk`) | package `com.lerivo.app`, versionName `2.0.0`, minSdk 24, targetSdk 34, compileSdk 35 — cocok `14` §5 |
| Izin (`aapt2 dump permissions`) | `android.permission.RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS` ada di manifest APK |
| Kelas native di dex | `classes2.dex` berisi `Lid/lerivo/voiceaudio/LerivoVoiceAudioModule;`, `VoiceAudioEngine` (+ `Listener`/`Companion`/`StartResult`/`EngineException`), `StartOptions` — modul Kotlin benar-benar ter-bundle, bukan hanya sumber di repo |

Catatan: QA tidak memverifikasi ulang klaim `14` §5 bahwa
`EXPO_PUBLIC_API_URL` tidak ter-embed; itu tetap klaim dokumen
implementasi. Konsekuensinya sama: APK ini belum bisa menjangkau
backend dari HP Juragan sampai di-rebuild dengan URL tunnel/domain
(`14` §4).

## 2. Tes dijalankan ulang

| Tes | Hasil QA mandiri |
|---|---|
| `npm run test:voice` (`apps/mobile`) | **8/8 lulus**, 0 gagal: framing accumulator 40 ms → frame tepat 3.200 byte + urutan, multi-frame + `clear()`, konversi PCM Uint8Array↔ArrayBuffer, RMS level, engine native (izin ditolak → reject sebelum start, modul absen → unsupported, capture/mute/flush/dispose idempoten, kegagalan start → `lastError` + interupsi) |
| `npx tsc --noEmit` (`apps/mobile`) | bersih, exit 0 |
| `go test ./...` (`services/api`) | hijau; diulang dengan `-count=1` (tanpa cache) tetap hijau: `httpapi`, `platform`, `voiceprovider` ok, paket lain tanpa file tes |

Backend tidak diubah irisan ini dan tesnya tetap hijau — konsisten
dengan klaim `14` bahwa kontrak server tidak disentuh.

## 3. Tidak ada stub/mock disajikan sebagai fitur di jalur native

- `git grep` atas sumber ter-track jalur native/voice
  (`apps/mobile/modules/lerivo-voice-audio/`,
  `src/data/voiceLive.ts`, `voiceAudioEngine.ts`, `pcm.ts`) untuk
  `stub|mock|ComingSoon|Segera|TODO|FIXME`: satu-satunya hit adalah
  false positive `toDouble` (mengandung "todo") di
  `VoiceAudioEngine.kt`. Hit `placeholder`/`fake` lain hanya ada di
  artefak build `android/build/intermediates/` (resource AndroidX),
  bukan kode aplikasi.
- Fake native module hanya ada di `apps/mobile/tests/` dan berlabel
  eksplisit "TEST DOUBLE only"; tidak ada impor dari `tests/` atau
  fake/mock ke kode aplikasi jalur voice. Komentar di
  `voiceAudioEngine.ts` yang menyebut fake merujuk test double itu.
- `MockRepository` di `src/data/index.ts` berada di luar jalur native
  dan hanya aktif bila `EXPO_PUBLIC_DEMO_MODE` eksplisit `1`/`true`
  (`src/data/config.ts`) — bukan disajikan sebagai fitur live.
- Konstanta kontrak terverifikasi di sumber Kotlin: capture 16 kHz /
  playback 24 kHz / chunk 1.280 byte, `VOICE_COMMUNICATION` +
  `USAGE_VOICE_COMMUNICATION`, `MODE_IN_COMMUNICATION`,
  `AcousticEchoCanceler` dibuat bila tersedia, penolakan berkode
  `mic_denied`, manifest modul menyatakan `RECORD_AUDIO`.

## 4. iOS / Expo Go jujur tidak supported

- `expo-module.config.json`: `platforms: ["android"]` saja, kelas
  `id.lerivo.voiceaudio.LerivoVoiceAudioModule`. Tidak ada klaim iOS.
- `LerivoVoiceAudio.ts` memakai `requireOptionalNativeModule`:
  modul absen (web/iOS/Expo Go) → `isAvailable() === false`, dan
  entry point yang butuh modul melempar error jujur ("Android
  dev/preview build required; Expo Go cannot run it"), bukan audio
  palsu.
- `voiceLiveSupport()` (`voiceLive.ts`): Android supported hanya
  bila modul ada di build; Android tanpa modul ditolak dengan alasan
  eksplisit menyebut Expo Go; platform non-web lain (iOS) ditolak
  dengan alasan "native audio module exists for Android only so
  far". Keduanya mengarahkan ke teks/web, bukan tombol mati diam.

## 5. Temuan: klaim arsitektur APK di `14` tidak akurat

`14` §3 dan §5 menyatakan APK preview ini **arm64-v8a saja**. Isi
APK sebenarnya memuat **empat ABI**: `arm64-v8a` (13 `.so`),
`armeabi-v7a` (12), `x86` (12), `x86_64` (12). Ini bukan bug kode —
kompatibilitasnya justru lebih luas, hanya ukuran APK lebih besar
dari yang perlu — tetapi klaim dokumennya salah dan jangan dikutip
lagi apa adanya. QA tidak mengubah `14`; koreksi dokumen diserahkan
ke pemilik irisan implementasi.

## 6. Gap HP fisik (belum terbukti, tidak diklaim lulus)

Semua gap `14` §6 tetap terbuka; QA statis/unit tidak menutup satu
pun:

- AEC nyata lewat speaker HP di ≥2 merek (tutor tidak memicu
  giliran learner palsu); ketersediaan AEC per perangkat baru
  dilaporkan kode, belum diamati.
- Barge-in terasa seketika + playback gapless tanpa klik di
  perangkat.
- Izin runtime ditolak / "jangan tanya lagi" / dicabut tengah sesi.
- Panggilan masuk, Bluetooth sambung/putus, headset dicabut,
  background (v1 foreground saja).
- WebSocket React Native terhadap backend asli dari HP
  (subprotocol token, frame biner, Origin) — baru terbukti di web.
- Sesi 5/10 menit speaker + headset; cutoff/wrap-up/idle/
  kill-switch dari HP; transkrip + settle cocok `GET` sesi.
- iOS: tidak ada modul. Nama paket `com.lerivo.app` masih
  [ASSUMPTION]; signing rilis/AAB/Play Store di luar irisan.
- APK saat ini tanpa URL backend yang terjangkau HP (`14` §4–§5):
  uji HP fisik menunggu tunnel dari mesin Juragan / EAS / domain,
  lalu rebuild dengan `EXPO_PUBLIC_API_URL`.

## 7. Keadaan git

- Lokal: branch `main` di `361e397`
  ("fix(mobile): sumber Kotlin modul audio ikut ter-commit"),
  di atas `e7c6b43` (modul native + seam) dan `b450e6d`/`97d0528`
  (dokumen 12/13). Working tree bersih kecuali screenshot untracked
  lama di `apps/mobile/docs/screenshots/` (bukan bagian QA ini,
  tidak di-commit).
- Remote: klaim `main` di `8e9f9de` **tidak diverifikasi ulang**
  dalam QA ini — repo lokal tidak punya remote git terkonfigurasi
  (`git remote -v` kosong), jadi verifikasi remote hanya bisa lewat
  konektor dan dinyatakan apa adanya sebagai belum dicek di sini.
- Commit QA ini hanya menambah dokumen ini.
