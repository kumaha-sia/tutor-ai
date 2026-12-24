# 12 — Arsitektur Modul Audio Native Android (BMad Architect)

Pasangan `08-prd-voice-live.md`, `09-architecture-voice-live.md`,
`10-stories-voice-live.md`, `11-qa-voice-live.md`. Dokumen ini menjawab
gap yang dinyatakan jujur di `11` §6 dan di kode
(`apps/mobile/src/data/voiceLive.ts`: `voiceLiveSupport()` menolak
native karena "the native audio module has not been built"): bagaimana
audio native Android dibangun di atas kontrak yang **sudah terbukti**
(backend Go WebSocket, PCM16 mono 16 kHz naik / 24 kHz turun, transkrip,
quota, cutoff, kill switch). Tidak ada perubahan kontrak server dalam
dokumen ini; yang dirancang hanya kaki klien Android + cara membangun
APK + cara HP menjangkau backend. Riset dilakukan 24 Des 2026; versi
library diverifikasi dari npm registry dan, untuk kandidat terdekat,
dari source paketnya langsung.

Konteks terverifikasi dari repo: Expo SDK 52 (`expo` terpasang
52.0.49), React Native 0.76.5, `expo-modules-core` 2.2.3 sudah ada di
`node_modules`, belum ada folder `android/`, belum ada `eas.json`,
`app.json` belum punya `android.package` maupun izin mikrofon, dan
`EXPO_PUBLIC_API_URL` di-inline saat bundle (`src/data/config.ts`).
Klien web yang jalan (`VoiceLiveClient`) adalah acuan perilaku: izin
mikrofon diminta **sebelum** sesi dibuat (penolakan tidak membakar
quota), frame naik ±100 ms, playback 24 kHz dijadwalkan gapless dan
dibuang saat event `interrupted`, mute/unmute/end lewat frame kontrol.

## 1. Ringkasan keputusan

| Hal | Keputusan |
|---|---|
| Pendekatan | **Modul native lokal Kotlin** via Expo Modules API di `apps/mobile/modules/lerivo-voice-audio/`, Android saja dulu |
| Library JS jadi | Ditolak sebagai jalur utama (alasan §3): tidak ada yang cocok persis 16 kHz naik + 24 kHz turun + flush barge-in + AEC di SDK 52 tanpa fork/pin versi usang |
| Capture | `AudioRecord` sumber `VOICE_COMMUNICATION`, PCM16 mono 16 kHz, chunk 40 ms (1.280 byte), AEC/NS/AGC platform bila tersedia |
| Playback | `AudioTrack` `MODE_STREAM`, PCM16 mono 24 kHz, `USAGE_VOICE_COMMUNICATION` (wajib agar AEC punya referensi far-end), antrean terbatas, `flushPlayback()` untuk barge-in |
| Audio session | `MODE_IN_COMMUNICATION`, audio focus transien, rute speaker/headset/Bluetooth dihormati, interupsi focus dilaporkan ke JS |
| Izin | `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS` via `app.json`; tanpa config plugin kustom di v1 |
| Build | **Development build / preview APK wajib; Expo Go tidak bisa** (§4). Jalur pertama yang direkomendasikan: EAS Build profil preview (APK standalone) atau lokal sesudah toolchain dipasang (§7) |
| Backend dari HP | VM tidak terjangkau langsung; **tunnel HTTPS** (cloudflared quick tunnel) ke backend Go, URL tunnel jadi `EXPO_PUBLIC_API_URL` (§8) |
| iOS | Di luar irisan ini dan dinyatakan belum ada; modul lokal Android tidak mengklaim iOS |

Prinsip yang sama dengan `09`: tidak ada stub/mock yang disajikan
sebagai fitur, kegagalan dinyatakan jujur (izin ditolak, AEC tidak
tersedia, antrean penuh), dan quota/kill switch tetap keputusan server.

## 2. Kebutuhan yang harus dipenuhi (dari kontrak terbukti)

1. Mic streaming chunk PCM16 16 kHz mono terus-menerus (termasuk hening;
   VAD provider yang memutuskan giliran), latensi chunk kecil
   (`09` §4.2 mengasumsikan ±40 ms/frame).
2. Playback streaming chunk PCM16 24 kHz mono gapless dengan jitter
   buffer kecil, dan **flush seketika** saat `interrupted` (barge-in).
3. Full-duplex lewat speaker HP: suara tutor tidak boleh kembali masuk
   mic sebagai giliran learner. Ini menuntut AEC platform, yang di
   Android hanya bekerja bila capture memakai sumber
   `VOICE_COMMUNICATION` **dan** playback terklasifikasi
   `USAGE_VOICE_COMMUNICATION` — playback stream media tidak
   di-cancel sama sekali, apa pun sumber mic-nya.
4. Izin `RECORD_AUDIO` runtime, diminta sebelum reservasi quota.
5. Audio focus + rute perangkat (speaker/earpiece/headset/Bluetooth),
   interupsi panggilan ditangani tanpa menggantung sesi.
6. Indikator level mic (dan tutor) untuk UI D5.
7. Berjalan di Expo SDK 52 / RN 0.76.5 tanpa upgrade SDK sebagai
   prasyarat.

## 3. Perbandingan opsi

### 3.1 `expo-av` / `expo-audio` (SDK 52)

Di SDK 52, `expo-av` 15.0.x adalah API audio bawaan dan `expo-audio`
0.3.x masih awal (stabilnya SDK 53). Keduanya **berbasis file**:
recorder menulis file (`.m4a`/AAC dsb.), player memutar URI/file.
Tidak ada event chunk PCM mentah saat merekam dan tidak ada antrean
putar PCM yang bisa di-flush. Meniru streaming dengan stop/start
rekaman per potongan menghasilkan celah/klik dan latensi detik —
melanggar kebutuhan 1–2. (`useAudioStream` PCM di `expo-audio` adalah
fitur SDK jauh lebih baru; tidak tersedia untuk SDK 52.) **Ditolak.**

### 3.2 `@speechmatics/expo-two-way-audio` 0.1.2

Paling dekat secara konsep: modul Expo dua arah untuk percakapan
real-time, mic PCM16 16 kHz dengan AEC+NS (`VOICE_COMMUNICATION`),
event `onMicrophoneData` `Uint8Array`, level input/output, hook izin.
Tetapi source paket 0.1.2 (diterbitkan Jan 2025, tidak ada rilis
sesudahnya) menunjukkan tiga ketidakcocokan yang terverifikasi:

- **Playback terkunci 16 kHz** (`SAMPLE_RATE = 16000` untuk
  `AudioRecord` dan `AudioTrack` sekaligus). Downlink kita 24 kHz
  harus di-resample 24→16 kHz di JS: kualitas turun, CPU naik, dan
  `pcm.ts` harus diperluas — padahal kontrak server sudah benar.
- **Tidak ada flush/barge-in.** API-nya `initialize`, `toggleRecording`,
  `playPCMData`, `bypassVoiceProcessing`, `tearDown`, `restart`
  (`restart` = resume sesudah interupsi, bukan membuang antrean).
  Antrean putarnya `LinkedList` tanpa batas; saat `interrupted`
  tutor akan terus bicara sampai antrean habis. Melanggar kebutuhan 2.
- **Tidak terawat.** Fork terawatnya
  (`@equationalapplications/expo-two-way-audio`, menambah `bargeIn()`)
  mensyaratkan **Expo SDK ≥55** — tidak bisa dipakai tanpa upgrade
  dua-tiga SDK, di luar lingkup irisan ini.

Memakai 0.1.2 berarti mem-fork dan memelihara fork itu sendiri;
usaha itu sebanding dengan menulis modul lokal yang persis kebutuhan,
tanpa mewarisi keputusan orang lain. **Ditolak sebagai dependensi;
diperlakukan sebagai referensi pola** (struktur `AudioEngine.kt`-nya
membuktikan pola Expo Module + `AudioRecord`/`AudioTrack` ini wajar).

### 3.3 `react-native-audio-api` (Software Mansion)

Library WebAudio native yang terawat aktif (1.0.3 per Des 2026):
`AudioRecorder` dengan data callback (bisa 16 kHz, chunk terkonfigurasi),
`AudioContext` 24 kHz dengan penjadwalan `AudioBufferSourceNode`
(menyerupai klien web kita, flush = stop semua source), plugin Expo
untuk izin, dan panduan full-duplex voice chat. Ini alternatif
terkuat, dengan tiga catatan untuk kita:

- **Skew versi vs SDK 52.** Dokumentasi dan fitur voice-communication
  (`androidInputPreset: 'voiceCommunication'`,
  `androidOutputProfile: 'voiceCommunication'`, `AudioManager`
  `inCommunication`) adalah permukaan 1.x. Era SDK 52 (akhir 2024–
  pertengahan 2025) versinya 0.3–0.5.x, sebelum permukaan itu matang.
  Mem-pin 0.5.x berarti memakai API lama yang tidak lagi
  didokumentasikan; memakai 1.x di RN 0.76.5 tidak teruji oleh
  maintainer-nya (peer dependency `*` bukan janji kompatibilitas) dan
  membawa mesin C++ besar (paket ±9 MB unpacked, miniaudio, worklet
  opsional) untuk kebutuhan yang sempit.
- AEC tetap bergantung perangkat dan harus dibuktikan di HP fisik,
  sama seperti modul lokal — library tidak menghilangkan uji itu.
- Keunggulannya nyata bila iOS dikerjakan bersamaan (satu API dua
  platform). Irisan ini Android saja; keunggulan itu belum terbayar.

**Disimpan sebagai alternatif** bila keputusan berubah menjadi
Android+iOS sekaligus atau modul lokal terbukti bermasalah di
perangkat; pemicunya dicatat di §9.

### 3.4 Lainnya

`react-native-live-audio-stream` 1.1.1 (2022, tidak terawat): mic
streaming saja, tanpa playback/AEC — setengah kebutuhan, risiko
build RN baru. LiveKit/WebRTC: sudah diputuskan ditunda di `09` §11
dengan pemicu terukur; tidak ada pemicu yang terpenuhi oleh irisan
ini. **Keduanya ditolak untuk sekarang.**

### 3.5 Modul native lokal Kotlin (Expo Modules API)

Modul lokal di `modules/` ditemukan otomatis oleh Expo Autolinking
(tanpa publish, tanpa dependensi baru selain `expo-modules-core` yang
sudah ada), ditulis dalam Kotlin dengan DSL Expo Modules
(`Function`/`AsyncFunction`/`Events`), `ByteArray` ↔ `Uint8Array`
untuk chunk PCM. Permukaan yang dibutuhkan kecil dan persis:
satu `AudioRecord`, satu `AudioTrack`, dua thread, audio focus.
Kita mengendalikan sample rate dua arah, batas antrean, flush,
chunking, dan pelaporan ketersediaan AEC — semua hal yang membuat
opsi 3.2 gagal. Biayanya: kode native milik sendiri yang harus
dirawat mengikuti upgrade SDK (permukaan API Android yang dipakai —
`AudioRecord`/`AudioTrack`/`AudioManager` — stabil bertahun-tahun),
dan iOS kelak berarti implementasi Swift terpisah di modul yang sama.

## 4. Keputusan dan konsekuensi

**Keputusan: modul lokal Kotlin (§3.5).** Alasan penentu, berurutan:
(1) satu-satunya opsi yang memenuhi 16/24 kHz + flush + AEC di
SDK 52 tanpa fork dan tanpa pin versi usang; (2) permukaan kecil dan
teruji pola yang sama sudah terbukti di referensi 3.2; (3) tidak
menambah dependensi pihak ketiga ke jalur inti produk; (4) kegagalan
(AEC absen, focus hilang, antrean penuh) bisa dilaporkan jujur ke UI
sesuai standar proyek.

Konsekuensi yang harus diterima sadar:

- **Expo Go tidak bisa menjalankan voice native.** Expo Go hanya
  berisi modul bawaan SDK; kode native kustom apa pun (modul lokal
  maupun library 3.2/3.3) menuntut **development build** (dengan
  `expo-dev-client`, JS dari Metro) atau **preview/release APK**
  (JS ter-embed). Ini berlaku untuk semua opsi di §3, bukan hanya
  pilihan ini. Layar non-voice tetap bisa dikembangkan seperti
  sekarang; `voiceLiveSupport()` harus membedakan "Expo Go / modul
  absen" dari "modul ada" dan tetap jujur di kasus pertama.
- Setiap perubahan Kotlin/izin/`app.json` native = rebuild APK;
  perubahan JS saja cukup reload Metro (dev build) atau rebuild
  bundle (preview).
- `app.json` harus dilengkapi `android.package` (keputusan nama
  paket final milik Juragan; placeholder tidak boleh diam-diam jadi
  identitas rilis) dan izin mikrofon.
- Uji hanya bermakna di **HP fisik**: AEC, rute speaker, dan
  interupsi tidak terbukti di emulator.

## 5. Desain modul

Lokasi: `apps/mobile/modules/lerivo-voice-audio/` (scaffold
`npx create-expo-module --local`, lalu view contoh dibuang; hanya
modul, tanpa native view). Struktur:

```
modules/lerivo-voice-audio/
  expo-module.config.json        # platform android, kelas modul
  package.json                   # nama lokal, main build/
  src/LerivoVoiceAudio.ts        # permukaan TS + tipe event
  src/LerivoVoiceAudioModule.ts  # requireNativeModule (opsional/aman)
  android/build.gradle           # pola expo-modules-core standar
  android/src/main/java/id/lerivo/voiceaudio/
    LerivoVoiceAudioModule.kt    # DSL: fungsi, event, izin, lifecycle
    VoiceAudioEngine.kt          # AudioRecord/AudioTrack/focus/rute
```

Tidak ada config plugin kustom di v1: izin dinyatakan di `app.json`
(`android.permissions: ["RECORD_AUDIO", "MODIFY_AUDIO_SETTINGS"]`)
dan manifest modul ter-merge oleh autolinking/prebuild. Plugin baru
diperlukan bila kelak menambah foreground service atau cleartext
khusus dev — dan saat itu plugin ditulis eksplisit, bukan tambalan
manual di folder `android/` hasil prebuild (folder itu artefak
generate; sumber kebenaran tetap `app.json` + modul).

### 5.1 API JS yang diusulkan

Cermin kebutuhan `VoiceLiveClient` web, agar lapisan sesi
(WebSocket, kontrol, transkrip) dipakai bersama dan hanya kaki
audionya yang bercabang per platform:

```ts
// Ketersediaan & izin — dipanggil sebelum sesi dibuat (quota aman)
isAvailable(): boolean
getPermissionsAsync(): Promise<PermissionResponse>
requestPermissionsAsync(): Promise<PermissionResponse>

// Siklus hidup — satu sesi aktif; start gagal jujur bila sudah jalan
startAsync(options?: {
  inputSampleRateHz?: 16000;    // terkunci kontrak; divalidasi native
  outputSampleRateHz?: 24000;
  chunkMs?: number;             // default 40
}): Promise<{
  inputSampleRateHz: number; outputSampleRateHz: number;
  echoCancelerAvailable: boolean; noiseSuppressorAvailable: boolean;
  route: 'speaker' | 'earpiece' | 'wired' | 'bluetooth' | 'unknown';
}>
stopAsync(): Promise<void>      // idempoten; lepas focus, mode normal
setMuted(muted: boolean): void  // drop frame mic; level 0; record tetap jalan

// Playback tutor
enqueuePlayback(pcm: Uint8Array): void  // sinkron, non-blocking
flushPlayback(): void                   // barge-in: buang antrean + buffer track

// Event
onMicChunk:  { data: Uint8Array; level: number }        // ±25/dtk @40 ms
onLevel:     { input: number; output: number }          // throttle ±10 Hz
onInterruption: { reason: 'focus_loss' | 'route_change' | 'noisy' }
onPlaybackOverflow: { droppedMs: number }
onError:     { code: string; message: string }
```

Catatan kontrak API:

- `enqueuePlayback` sinkron dan tidak pernah memblokir JS: chunk
  masuk antrean terbatas di native (batas awal 2 detik audio =
  96 KB @24 kHz). Melewati batas = buang chunk tertua dan emit
  `onPlaybackOverflow` — audio basi tidak berguna, pola sama dengan
  backpressure server di `09` §4.2. JS tidak boleh mengantre tanpa
  batas menggantikan native.
- `flushPlayback` menaikkan *generation counter* native: chunk yang
  sudah terlanjur diantre JS sebelum `interrupted` tetapi tiba
  sesudah flush harus dibuang, bukan diputar. (Di web ini gratis
  karena satu thread; di native ini bug klasik barge-in.)
- `setMuted(true)` menghentikan emisi frame (mirror web: track
  dimatikan, pending dibuang) tetapi `AudioRecord` tetap berjalan
  agar unmute seketika dan AEC tidak perlu konvergen ulang. Frame
  kontrol `mute`/`unmute` ke server tetap tanggung jawab lapisan
  sesi, seperti sekarang.
- Level adalah RMS ternormalisasi 0–1 dihitung native per chunk;
  `onMicChunk.level` untuk indikator tanpa event tambahan, `onLevel`
  ter-throttle untuk meter tutor saat mic diam.
- Semua kegagalan start (izin belum diberikan, `AudioRecord` tidak
  terinisialisasi, sample rate tidak didukung perangkat) adalah
  rejection berkode, bukan diam. `startAsync` tidak meminta izin
  sendiri — urutan izin → consent → buat sesi diatur lapisan sesi
  persis seperti web.

### 5.2 Internal Kotlin

- **Capture**: `AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION,
  16000, CHANNEL_IN_MONO, ENCODING_PCM_16BIT, buffer)` dengan buffer
  `max(getMinBufferSize() * 2, chunk * 4)`. Thread baca khusus
  (prioritas audio) membaca tepat 1.280 byte (40 ms) per iterasi,
  menghitung RMS, emit `onMicChunk`. `AcousticEchoCanceler`,
  `NoiseSuppressor`, `AutomaticGainControl` dibuat pada
  `audioSessionId` record bila `isAvailable()`, diaktifkan, dan
  ketersediaannya dilaporkan di hasil `startAsync` (UI/QA tahu
  perangkat mana yang tanpa AEC — tidak diklaim ada).
- **Playback**: `AudioTrack` builder `USAGE_VOICE_COMMUNICATION` +
  `CONTENT_TYPE_SPEECH`, 24 kHz mono PCM16, `MODE_STREAM`, buffer
  ±200 ms. Thread tulis khusus mengambil dari antrean terbatas
  (`ArrayBlockingQueue` atau deque terproteksi) dan `write()`
  blocking. `flushPlayback()`: kosongkan antrean, `pause()` +
  `flush()` + `play()` pada track, naikkan generation. Underrun
  (antrean kosong) = track tetap jalan menulis hening implisit;
  tidak ada restart track per giliran (klik + AEC konvergen ulang).
- **Sesi audio**: sebelum start, `AudioManager.mode =
  MODE_IN_COMMUNICATION`; minta audio focus
  (`AUDIOFOCUS_GAIN_TRANSIENT`, atribut voice communication).
  Kehilangan focus permanen (panggilan masuk) → flush, emit
  `onInterruption`, lapisan sesi mengakhiri sesi sopan ke server
  (settle titik potong oleh server, seperti putus koneksi).
  Kehilangan transien yang bisa duck tidak relevan untuk percakapan:
  perlakukan sama, jangan memutar tutor di bawah panggilan.
  Rute: hormati perangkat komunikasi terpilih sistem
  (`setCommunicationDevice` API 31+, fallback speakerphone lama);
  headset/Bluetooth yang tersambung menang atas speaker; perubahan
  rute emit `onInterruption{route_change}` untuk dicatat UI, sesi
  lanjut. `stopAsync` mengembalikan mode normal dan melepas focus —
  selalu, termasuk jalur error (lifecycle `OnDestroy` modul sebagai
  jaring pengaman).
- **Latar belakang**: v1 sesi hanya foreground. App ke background =
  lapisan sesi mengakhiri sesi (AppState), dinyatakan di UI. Tidak
  ada foreground service mikrofon di v1 (Android 14+ menuntut izin
  `FOREGROUND_SERVICE_MICROPHONE` + notifikasi + aturan while-in-use);
  itu irisan tersendiri bila produk membutuhkannya, bukan diam-diam
  setengah jalan.
- **Threading/JSI**: event mic 25/dtk berisi `Uint8Array` 1.280 byte
  adalah beban bridge yang wajar (pola sama terbukti di 3.2);
  tidak ada base64. Fungsi sinkron hanya yang non-blocking
  (`enqueuePlayback`, `flushPlayback`, `setMuted`).

### 5.3 Integrasi ke kode yang ada (rencana, bukan dikerjakan di sini)

- `voiceLive.ts`: `voiceLiveSupport()` Android memeriksa
  `isAvailable()`; `VoiceLiveClient` mendapat kaki audio native di
  belakang antarmuka yang sama (`acquireMicrophone` = izin native,
  capture = `onMicChunk` → `ws.send`, playback = `enqueuePlayback`,
  `interrupted` = `flushPlayback`, mute = `setMuted` + kontrol).
  Protokol WebSocket, event kontrol, dan copy error tidak berubah.
- Web tetap jalur WebAudio yang sudah terbukti; tidak ada regresi
  yang boleh ditukar dengan native.

## 6. Toolchain di VM ini (terverifikasi 24 Des 2026)

| Komponen | Keadaan |
|---|---|
| Node / npm | v24.22.1 / 10.9.4 (`/usr/bin/node`); Expo CLI tersedia lokal di `apps/mobile/node_modules/.bin/expo` (52.0.49) |
| Java/JDK | **Tidak ada** (`java: command not found`, tidak ada `/usr/lib/jvm`) |
| Android SDK / adb / sdkmanager | **Tidak ada** (`ANDROID_HOME`/`ANDROID_SDK_ROOT` kosong, tidak ada direktori SDK lazim) |
| Gradle | Tidak ada global (wajar: wrapper `gradlew` datang dari prebuild, tetapi tetap butuh JDK+SDK) |
| EAS CLI | Tidak terpasang (tersedia di npm: `eas-cli` 28.5.0) |
| cloudflared / ngrok | **Tidak terpasang** |
| Tailscale | Biner ada (`/opt/hatch/bin/tailscale`), **belum login** |
| CPU / RAM / disk | 4 core, RAM 8 GB (saat dicek hampir penuh oleh pekerjaan lain, ±170 MB available), disk home 145 GB bebas |

Kesimpulan jujur: **APK belum bisa dibangun lokal di VM ini hari
ini** — bukan karena proyeknya, tetapi JDK 17 + Android SDK belum
ada. Disk cukup; RAM adalah batas nyata untuk Gradle (build harus
dijadwalkan saat VM lengang dan `org.gradle.jvmargs` dibatasi,
mis. `-Xmx2g`, workers ≤2; build pertama RN dari source juga
mengompilasi kode native dan akan lama di 4 core).

## 7. Rencana build APK

Dua jalur, keduanya menghasilkan APK yang sama isinya; pilih per
kebutuhan, bukan per kebiasaan:

**Jalur A — EAS Build (rekomendasi untuk bukti pertama).**
Tidak butuh toolchain lokal. Syarat: akun Expo Juragan (login hanya
bisa oleh Juragan), `eas.json` dengan profil `development`
(dev client) dan `preview` (APK standalone, `distribution: internal`),
`android.package` terisi, `expo-dev-client` terpasang untuk profil
development. `EXPO_PUBLIC_API_URL` diset sebagai env profil preview.
Hasil: tautan unduh APK, pasang manual di HP. Batas: antrean/kuota
free tier, dan setiap ganti URL tunnel = build preview baru (env
ter-inline).

**Jalur B — Lokal di VM (sesudah persetujuan instalasi).**
Pasang sekali: JDK 17 headless, Android command-line tools,
`platform-tools`, `platforms;android-35` (compileSdk SDK 52;
targetSdk 34), `build-tools;35.0.0`, NDK + CMake yang diminta
RN 0.76, terima lisensi SDK. Perkiraan unduhan total beberapa GB —
tidak dipasang dalam tugas riset ini. Lalu:

```bash
cd apps/mobile
npx expo prebuild --platform android     # generate android/ (artefak)
cd android && ./gradlew assembleDebug    # dev build: JS dari Metro
# atau standalone untuk uji HP tanpa Metro:
./gradlew assembleRelease                # JS ter-embed; signing debug
                                         # bawaan template, bukan rilis
# APK: app/build/outputs/apk/{debug,release}/app-*.apk
```

Untuk uji perangkat fisik dari VM ini, **preview/release standalone
lebih masuk akal daripada dev build**: HP dan VM tidak satu LAN,
jadi dev build menuntut Metro ikut di-tunnel (§8) dan setiap reload
bergantung tunnel. Dev build tetap berguna untuk iterasi JS cepat
bila Metro tunnel diterima; APK standalone adalah bukti yang
dibagikan/dipasang. Signing rilis Play Store (keystore produksi,
AAB) di luar irisan ini.

## 8. Jangkauan backend dari HP

Fakta terverifikasi: VM hanya punya alamat privat
(`198.19.0.2/30`), IP publik yang terlihat adalah egress NAT
bersama, tidak ada inbound yang bisa dituju HP. Backend Go adalah
HTTP polos (`ListenAndServe`, tanpa TLS sendiri) dan menyusun
`streamUrl` dari `Host` + header `X-Forwarded-Proto`
(`services/api/internal/httpapi/voice.go`): di belakang proxy HTTPS
yang meneruskan header itu, URL stream otomatis `wss://` yang benar
tanpa perubahan kode. Android (targetSdk 34) menolak cleartext
HTTP/WS secara default, jadi jalur HP **harus HTTPS/WSS** — ini
sekaligus alasan tunnel lebih benar daripada IP LAN/tailnet polos.

Opsi, berurutan untuk irisan uji perangkat:

1. **cloudflared quick tunnel (rekomendasi uji)** — satu biner
   kecil (belum terpasang), tanpa akun:
   `cloudflared tunnel --url http://localhost:<port-api>` memberi
   URL `https://*.trycloudflare.com` yang mendukung WebSocket dan
   meneruskan `X-Forwarded-Proto: https`. URL itu (ditambah `/v1`)
   menjadi `EXPO_PUBLIC_API_URL` saat build preview. Kelemahan:
   URL berubah tiap tunnel restart → rebuild preview atau pindah
   dev build+Metro tunnel; dan API terekspos publik selama tunnel
   hidup (auth, quota, rate limit, kill switch yang sudah terbukti
   adalah pagarnya; URL acak bukan rahasia dan tidak boleh
   diperlakukan sebagai pengaman).
2. **ngrok** — setara, tetapi butuh akun + authtoken Juragan;
   domain statis free (bila tersedia di akunnya) menghilangkan
   rebuild per restart. `expo start --tunnel` untuk Metro juga
   memakai ngrok di bawahnya bila jalur dev build dipilih.
3. **Tailscale** — biner ada tetapi belum login; menuntut akun +
   aplikasi di HP, dan tetap harus menyelesaikan HTTPS
   (`tailscale serve`) agar tidak cleartext. Cocok untuk akses
   pribadi jangka panjang, bukan jalur tercepat bukti pertama.
4. **Deploy backend ke domain sendiri + TLS** — jalur produksi
   sebenarnya (dan prasyarat beta), di luar irisan ini; tunnel
   tidak boleh diam-diam menjadi infrastruktur produksi.

Metro (bila dev build): tunnel terpisah ke port Metro atau
`expo start --tunnel`; jangan mencampur port API dan Metro dalam
satu URL. Dengan APK standalone, Metro tidak dibutuhkan HP sama
sekali.

## 9. Risiko, pemicu meninjau ulang, dan uji penerimaan

| Risiko | Mitigasi di rancangan |
|---|---|
| AEC perangkat bervariasi (Samsung/Xiaomi/Pixel beda perilaku); tutor terdengar oleh mic → VAD menganggap giliran learner | `VOICE_COMMUNICATION` dua arah + efek AEC eksplisit; ketersediaan AEC dilaporkan; uji speaker volume penuh di ≥2 merek HP; headset sebagai jalur pembanding. Bila echo tetap memicu giliran palsu, itu pemicu meninjau WebRTC/LiveKit (`09` §11), bukan tambalan gain |
| Barge-in terasa lambat (antrean + buffer track) | Chunk 40 ms, buffer track ±200 ms, flush + generation counter; ukur waktu dari `interrupted` sampai hening di perangkat |
| Antrean playback menumpuk saat jaringan tersendat lalu tutor bicara basi | Batas 2 detik, buang tertua, event overflow tercatat |
| Focus/rute: panggilan, Bluetooth putus, kabel dicabut | `onInterruption`, sesi diakhiri sopan atau lanjut sesuai jenis; tidak ada audio menggantung |
| Izin ditolak / "jangan tanya lagi" | Urutan izin sebelum reservasi; copy jujur + jalan ke pengaturan; quota tidak tersentuh |
| Build lokal kehabisan RAM di VM 8 GB | EAS untuk bukti pertama; lokal dengan jvmargs terbatas saat VM lengang |
| URL tunnel berubah/terekspos | Diperlakukan sementara; pagar server yang sudah ada; domain sendiri untuk beta |

Pemicu meninjau ulang keputusan §4: kebutuhan iOS bersamaan
(→ nilai ulang 3.3), echo tak terkendali di perangkat nyata
(→ LiveKit/WebRTC), atau upgrade SDK ke ≥55 yang membuka fork 3.2 —
masing-masing keputusan tersendiri, bukan drift diam-diam.

Uji penerimaan irisan implementasi (HP fisik, backend tunnel,
Gemini asli): izin ditolak → tidak ada reservasi; sesi 5 dan
10 menit speaker + headset; barge-in tengah kalimat tutor;
mute/unmute; panggilan masuk saat sesi; Bluetooth sambung/putus;
quota cutoff dan kill switch dari sisi HP; transkrip + settle sama
dengan bukti web `11`; level meter bergerak; background mengakhiri
sesi dengan settle benar. Hasilnya laporan QA bernomor berikutnya —
dokumen ini tidak mengklaim satu pun sudah terbukti.

## 10. Urutan implementasi yang diusulkan

1. Keputusan Juragan: nama `android.package`, jalur build pertama
   (EAS vs pasang toolchain lokal), akun untuk tunnel/EAS bila
   dipilih.
2. Scaffold modul lokal + engine Kotlin + permukaan TS (§5), tanpa
   menyentuh protokol server.
3. Sambungkan kaki native di `voiceLive.ts` di belakang antarmuka
   yang sama; `voiceLiveSupport()` jujur per keadaan modul.
4. `app.json` (package + izin), `eas.json` bila jalur A;
   `EXPO_PUBLIC_API_URL` = URL tunnel.
5. Build APK, pasang di HP fisik, jalankan uji penerimaan §9,
   catat sebagai QA berikutnya.

## Sumber

- Expo, create-expo-module (modul lokal + autolinking):
  https://docs.expo.dev/more/create-expo-module/
- Software Mansion, react-native-audio-api — getting started
  (dev build, plugin izin):
  https://docs.swmansion.com/react-native-audio-api/docs/next/fundamentals/getting-started/
- Software Mansion, full-duplex voice chat (AEC, voice communication):
  https://docs.swmansion.com/react-native-audio-api/docs/guides/building-a-full-duplex-voice-ai-assistant/
- `@speechmatics/expo-two-way-audio` 0.1.2 — source paket npm
  diperiksa langsung (`AudioEngine.kt`: sample rate, antrean, API);
  ringkasan paket: https://npm.io/package/@speechmatics/expo-two-way-audio
- Fork terawat mensyaratkan SDK ≥55:
  https://reactnative.directory/package/@equationalapplications/expo-two-way-audio
- Versi/peer dependency semua kandidat: npm registry, 24 Des 2026.
