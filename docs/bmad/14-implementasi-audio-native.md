# 14 — Implementasi Audio Native Android (BMad Dev)

Pasangan `12-architecture-audio-native-android.md` (desain) dan
`13-audit-protokol-voice-untuk-native.md` (seam). Dokumen ini mencatat
yang **dibangun** 24 Des 2026, bukti tes/build-nya, cara pasang APK,
cara backend dijangkau HP, dan gap yang **belum terbukti di HP fisik**.
Backend tidak diubah sama sekali.

## 1. Yang dibangun

### Modul native lokal `apps/mobile/modules/lerivo-voice-audio/`

Expo Modules API, Android saja, Kotlin, tanpa dependensi pihak ketiga
baru (`expo-modules-core` yang sudah ada). Terdeteksi Expo
Autolinking sebagai `lerivo-voice-audio` (terverifikasi
`expo-modules-autolinking resolve --platform android`).

- `android/.../VoiceAudioEngine.kt` — mesin audio:
  - Capture `AudioRecord` sumber `VOICE_COMMUNICATION`, PCM16 mono
    **16 kHz**, chunk **40 ms** (1.280 byte) di thread prioritas audio,
    RMS level per chunk.
  - `AcousticEchoCanceler` / `NoiseSuppressor` /
    `AutomaticGainControl` dibuat pada session capture bila perangkat
    menyediakannya, diaktifkan, dan ketersediaannya **dilaporkan** di
    hasil `startAsync` (`echoCancelerAvailable` dst.) — tidak diklaim
    ada bila tidak ada.
  - Playback `AudioTrack` `MODE_STREAM`, PCM16 mono **24 kHz**,
    `USAGE_VOICE_COMMUNICATION` + `CONTENT_TYPE_SPEECH` (wajib agar
    AEC punya referensi far-end), buffer ±200 ms, thread tulis sendiri.
  - Antrean playback **terbatas 2 detik** (96 KB); overflow membuang
    chunk tertua dan emit `onPlaybackOverflow{droppedMs}`.
  - `flushPlayback()` barge-in: kosongkan antrean, `pause+flush+play`
    track, dan **generation counter** — chunk yang diantre sebelum
    flush tetapi tiba sesudahnya dibuang, bukan diputar.
  - Audio session: `MODE_IN_COMMUNICATION`, audio focus transien
    (`AUDIOFOCUS_GAIN_TRANSIENT`, will-pause-when-ducked). Kehilangan
    focus (panggilan masuk / app lain) → flush + event
    `onInterruption{focus_loss}`; lapisan sesi mengakhiri sesi sopan
    ke server (settle elapsed oleh server).
  - Rute: headset kabel/Bluetooth/USB menang atas speaker
    (`setCommunicationDevice` API 31+, fallback speakerphone lama);
    perubahan perangkat → `onInterruption{route_change}`, sesi lanjut;
    `ACTION_AUDIO_BECOMING_NOISY` → `onInterruption{noisy}`.
  - `stop()` idempoten: lepas focus, kembalikan mode audio + rute
    sebelumnya, release record/track/efek. `OnDestroy` modul sebagai
    jaring pengaman.
  - Mute = tidak ada frame sama sekali (bukan silence), meniru web
    agar timer idle server dan VAD provider tidak berubah perilaku;
    `AudioRecord` tetap jalan supaya unmute seketika.
- `android/.../LerivoVoiceAudioModule.kt` — permukaan Expo Modules
  persis `12` §5.1: `isAvailable`, `getPermissionsAsync`,
  `requestPermissionsAsync` (izin `RECORD_AUDIO` via Permissions
  service Expo), `startAsync` (validasi rate terkunci kontrak
  16/24 kHz + 40 ms, menolak berkode `mic_denied` bila izin belum
  diberikan — tidak meminta izin sendiri), `stopAsync`, `setMuted`,
  `enqueuePlayback(Uint8Array)` sinkron non-blocking,
  `flushPlayback`, event `onMicChunk{data,level}`, `onLevel`
  (throttle ±10 Hz), `onInterruption`, `onPlaybackOverflow`,
  `onError`.
- `src/LerivoVoiceAudio.ts` — permukaan TS + tipe event;
  `requireOptionalNativeModule` sehingga web/iOS/Expo Go mendapat
  `isAvailable() === false` jujur, bukan crash.
- Manifest modul menyatakan `RECORD_AUDIO` +
  `MODIFY_AUDIO_SETTINGS`; `app.json` juga menyatakannya.

### JS: satu klien protokol, dua mesin audio (`13` §9)

- `apps/mobile/src/data/voiceAudioEngine.ts` (baru): interface
  `VoiceAudioEngine` persis `13` §9.1; `WebVoiceAudioEngine` adalah
  kode WebAudio lama dipindah apa adanya (getUserMedia AEC/NS/AGC,
  ScriptProcessor, resample `pcm.ts`, penjadwalan gapless 24 kHz,
  flush saat barge-in); `NativeVoiceAudioEngine` membungkus modul
  Kotlin (izin di `acquire()` sebelum sesi dibuat, chunk mic →
  klien, `play` → `enqueuePlayback`, flush/mute/interupsi/level
  diteruskan, kegagalan start native → `lastError` + interupsi
  `focus_loss` agar sesi berakhir jujur, bukan menggantung).
  File ini tanpa import `react-native` supaya logikanya teruji di Node.
- `PcmFrameAccumulator`: chunk bebas dari mesin mana pun diframe
  menjadi tepat **3.200 byte / 100 ms** sebelum ke WebSocket — wire
  identik web dan native (`13` §5.1), walau chunk native 40 ms.
- `VoiceLiveClient` (`voiceLive.ts`) sekarang murni protokol:
  WebSocket + subprotocol token, parse event, framing uplink,
  kontrol mute/unmute/end, `interrupted` → `engine.flushPlayback()`,
  `session_ended` tidak mem-flush (audio terakhir tetap bunyi).
  Permukaan publik tidak berubah; handler opsional baru `onLevel` dan
  `onInterruption` (focus_loss juga memanggil `end()` sopan).
- `voiceLiveSupport()`: Android supported **bila modul ada di build**;
  Android tanpa modul (Expo Go) ditolak dengan alasan jujur; iOS tetap
  ditolak jujur (modul Android saja); web seperti sebelumnya.
- Layar D4–D7 tidak berubah tampilannya. Dua sentuhan teks/indikator:
  copy izin mikrofon D4 kini per platform (browser vs phone, sesuai
  catatan `13` §8), dan D5 menampilkan **bar level suara** kecil di
  bawah status line saat live (dari `onLevel`, RMS mic/tutor) +
  status line jujur saat interupsi (panggilan/headset copot/rute
  berubah). Tidak ada redesign.

### Konfigurasi

- `app.json`: `android.package = "com.lerivo.app"` —
  **[ASSUMPTION]** nama paket untuk build preview; identitas rilis
  final keputusan Juragan (`12` §4). Izin
  `android.permission.RECORD_AUDIO` +
  `android.permission.MODIFY_AUDIO_SETTINGS`. Tanpa config plugin
  kustom (tidak diperlukan v1).
- `apps/mobile/eas.json`: profil `preview` (APK standalone,
  distribution internal, env `EXPO_PUBLIC_API_URL` placeholder yang
  wajib diganti URL API/tunnel) dan `development` (dev client) sebagai
  jalur alternatif EAS.
- `EXPO_PUBLIC_API_URL` tetap konfigurasi bundle seperti sebelumnya;
  tidak ada URL yang di-hardcode di kode.
- Folder `android/` hasil `expo prebuild` **tidak di-commit**
  (gitignore): sumber kebenaran `app.json` + `modules/`, prebuild
  reproducible. APK juga gitignore (`dist/`, `*.apk`).

## 2. Bukti tes

| Tes | Hasil |
|---|---|
| Unit JS `npm run test:voice` (`apps/mobile/tests/voiceAudioEngine.test.ts`, node:test) | **8/8 lulus**: framing accumulator 40 ms→3.200 byte persis + urutan byte, multi-frame + clear, konversi PCM Uint8Array↔ArrayBuffer (copy semantics, LE decode), RMS level, engine native dengan **fake native module berlabel test double**: izin ditolak → reject `mic-denied` sebelum start apa pun, modul absen → `unsupported`, capture/mute membuang frame/flush/overflow/interupsi/dispose idempoten, kegagalan start → `lastError` + interupsi |
| `npx tsc --noEmit` (strict) | bersih |
| `npx expo export --platform web` | sukses (bundle web 1,48 MB) — regresi web tidak ada di level bundle; perilaku WebAudio dipindah tanpa perubahan logika |
| `go test ./...` di `services/api` | hijau semua paket |
| Autolinking Android | `lerivo-voice-audio` terdaftar di antara modul Expo |

Catatan jujur: tidak ada base64 di jalur audio (chunk `Uint8Array`
langsung), jadi yang diuji konversi PCM adalah
Uint8Array↔ArrayBuffer, bukan base64. Fake native module hanya test
double di `tests/`, tidak pernah diimpor kode aplikasi.

## 3. Build APK

Toolchain dipasang lokal di `~/workspace/tools` (di luar repo):
Temurin JDK 17, Android cmdline-tools, platform 35, build-tools
35.0.1, NDK 26.1.10909125, CMake 3.22.1, Gradle 8.10.2.

Dua hambatan lingkungan VM yang harus diketahui (bukan masalah kode):

1. **JVM tidak punya jaringan di VM ini**: egress hanya lewat proxy
   HTTP ber-auth untuk proses yang diizinkan; koneksi TCP dari proses
   Java diblokir Sentinel (`other_tcp` deny), termasuk loopback —
   daemon Gradle mati karenanya dan sdkmanager/Gradle tidak bisa
   mengunduh. Jalan keluar yang dipakai: paket SDK + distribusi
   Gradle diunduh via curl; dependensi Maven diunduh via curl ke repo
   file lokal `~/workspace/tools/maven-local`; Gradle dijalankan
   **in-process** (`org.gradle.daemon=false`, tanpa fork daemon)
   dengan `--offline`.
2. RAM VM ketat (available ±100–300 MB saat build): heap Gradle
   dibatasi 1 GB, workers 2. APK preview hasil build ini ternyata
   memuat **4 ABI** (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`),
   bukan `arm64-v8a` saja seperti tertulis semula — koreksi dari QA
   `15` §5.

Hasil build: **sukses** — `assembleRelease` selesai
(`BUILD SUCCESSFUL`, 415 actionable tasks) dan APK ada di §5.
Workaround lokal VM yang dipakai (di luar repo, tidak mengubah kode):
Gradle in-process tanpa daemon, dependensi Maven pre-fetch via curl
ke repo file lokal + `--offline`, `JavaCompile` diganti javac
in-process via init script (worker daemon Gradle tidak bisa connect
balik lewat loopback yang diblokir), `android.kotlinVersion=1.9.24`
di `android/gradle.properties` hasil prebuild (katalog RN 0.76.5
memakai Kotlin 1.9.24; default template 1.9.25 membuat Compose
Compiler 1.5.15 menolak), dan build-tools 34.0.0 disiapkan dari
35.0.1. Di mesin normal/EAS tidak satu pun workaround ini diperlukan:
`expo prebuild` + `./gradlew assembleRelease` biasa.

## 4. Backend dijangkau HP

Backend Go + PostgreSQL portable yang sudah ada di VM dijalankan
(dev, `127.0.0.1:18080`, health `{"status":"ok"}`, auth/quota/kill
switch aktif, key Gemini lewat surrogate connector sebagai override
dev — pola QA `11`, key asli tidak pernah muncul di file/log/chat).

**cloudflared quick tunnel tidak bisa hidup dari VM ini**, terverifikasi:
egress langsung diblokir, proxy menjawab 403 untuk
`api.trycloudflare.com`, dan koneksi edge cloudflared (QUIC/HTTP2 ke
`*.argotunnel.com:7844`) tidak bisa lewat proxy HTTP. Jadi tidak ada
URL tunnel yang hidup saat dokumen ini ditulis, dan APK preview tidak
meng-embed URL backend yang bisa dijangkau HP Juragan.

Jalur yang bekerja untuk uji HP fisik (pilih satu):

1. **Tunnel dari mesin Juragan** (paling cepat): jalankan backend +
   DB di mesin sendiri (instruksi `services/api/README.md`), lalu
   `cloudflared tunnel --url http://localhost:18080`, ambil URL
   `https://*.trycloudflare.com`, lalu rebuild APK dengan URL itu
   (§5) atau pakai EAS preview dengan env yang sama. URL tunnel
   berubah tiap restart → rebuild tiap ganti URL.
2. **EAS Build preview**: isi `EXPO_PUBLIC_API_URL` di `eas.json`
   profil preview dengan URL tunnel/domain, `eas build -p android
   --profile preview` (butuh login Expo Juragan).
3. **Domain sendiri + TLS** untuk beta/produksi (`12` §8 opsi 4);
   tunnel bukan infrastruktur produksi.

Selama tunnel hidup API terekspos publik: pagarnya auth, quota,
rate-limit, dan kill switch server yang sudah terbukti; URL acak
bukan pengaman.

## 5. APK: hasil + cara pasang satu langkah

APK **ada**, dibangun lokal dari kode commit ini:

- Path: `apps/mobile/dist/lerivo-preview.apk` (biner lokal, gitignore,
  tidak di-commit)
- Ukuran: 69.655.366 byte (±66,4 MiB)
- SHA-256: `f5753799879d6db24208c752a9d4d9947abd6759ff1d42059dfbf6f49040da0e`
- Package `com.lerivo.app` [ASSUMPTION], versionName 2.0.0,
  minSdk 24, targetSdk 34, compileSdk 35, arsitektur **4 ABI:
  `arm64-v8a` (13 `.so`), `armeabi-v7a` (12), `x86` (12),
  `x86_64` (12)** — koreksi QA `15` §5 atas klaim semula
  "arm64-v8a saja"
- Signing: debug keystore bawaan template Expo (bukan rilis)
- Terverifikasi di dalam APK: kelas `id.lerivo.voiceaudio.*` ada di
  dex, izin `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS` ada di manifest
  (`aapt2 dump badging/permissions`)
- **`EXPO_PUBLIC_API_URL` tidak ter-embed** (build tanpa env itu,
  karena tidak ada URL backend yang bisa dijangkau HP dari VM ini —
  §4). Aplikasi akan menampilkan keadaan offline/error jujur sampai
  di-rebuild dengan URL tunnel/domain. Modul audio native-nya sendiri
  ikut ter-bundle dan `voiceLiveSupport()` akan supported di Android.

Pasang di HP Android (USB debugging atau transfer file):

```bash
adb install -r apps/mobile/dist/lerivo-preview.apk
```

atau buka file APK di HP dan izinkan "install unknown apps" untuk
aplikasi file manager/browser yang dipakai. APK ini standalone
(JS ter-embed, signing debug bawaan template — bukan signing rilis
Play Store) dan memuat 4 ABI (`arm64-v8a`, `armeabi-v7a`, `x86`,
`x86_64`).

Rebuild dengan URL backend yang bisa dijangkau HP:

```bash
cd apps/mobile
EXPO_PUBLIC_API_URL="https://<url-tunnel>/v1" npx expo prebuild --platform android
cd android && ./gradlew assembleRelease   # di mesin dengan JDK 17 + Android SDK
# APK: app/build/outputs/apk/release/app-release.apk
```

## 6. Gap: belum terbukti di HP fisik

Belum satu pun dari ini terbukti; label `11` §6 tetap berlaku sampai
uji perangkat fisik (`12` §9) dijalankan:

- AEC nyata lewat speaker HP (tutor tidak memicu giliran learner
  palsu) di ≥2 merek HP; ketersediaan AEC per perangkat baru
  dilaporkan kode, belum diamati.
- Barge-in terasa seketika (waktu `interrupted` → hening) dan
  playback gapless tanpa klik antar-frame di perangkat.
- Izin runtime ditolak / "jangan tanya lagi" / dicabut di tengah sesi.
- Panggilan masuk, Bluetooth sambung/putus, headset kabel dicabut,
  pindah background (v1: sesi foreground saja, tanpa foreground
  service mikrofon).
- WebSocket React Native terhadap backend asli dari HP (subprotocol
  token, frame biner ArrayBuffer, tanpa Origin di luar allowlist) —
  seam `13` §9.2; baru terbukti di web.
- Sesi 5/10 menit speaker + headset, cutoff/wrap-up/idle/kill-switch
  dari HP, transkrip + settle cocok `GET` sesi.
- iOS: tidak ada modul; dinyatakan belum, bukan setengah jalan.
- Nama paket `com.lerivo.app` masih assumption; signing rilis,
  AAB, dan Play Store di luar irisan ini.
