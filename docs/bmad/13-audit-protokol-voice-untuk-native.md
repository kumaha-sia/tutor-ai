# 13 — Audit Protokol Voice untuk Modul Audio Native Android

BMad Method · Peran: Analyst/QA · 24 Des 2026 · Status: audit kode,
tanpa perubahan kode. Sumber: `08-prd-voice-live.md`,
`09-architecture-voice-live.md`, `10-stories-voice-live.md`,
`11-qa-voice-live.md`, dan kode yang berjalan di `apps/mobile/src` +
`services/api`. Tujuan: memetakan protokol persis yang ada supaya modul
audio native Android bisa menyambung **tanpa mengubah backend**.

## 0. Kesimpulan seam (baca ini dulu)

- Protokolnya sudah platform-netral: REST buat sesi → token stream
  sekali pakai → WebSocket (frame biner PCM mentah + frame teks JSON
  kontrol). Tidak ada satu pun bagian backend yang tahu/peduli klien
  web atau native.
- Satu-satunya cabang platform di jalur voice mobile adalah
  `voiceLiveSupport()` (`apps/mobile/src/data/voiceLive.ts:286`):
  `Platform.OS !== 'web'` → `supported:false`. Di bawahnya,
  `VoiceLiveClient` (baris 321) meng-hardcode WebAudio
  (`getUserMedia`, `AudioContext`, `ScriptProcessorNode`,
  `MediaStream`), tetapi logika protokolnya (WebSocket, parse event,
  mute/end, chunking 100 ms, flush saat `interrupted`) tidak
  bergantung pada web selain tipe-tipe itu.
- **Seam terkecil: pisahkan mesin audio dari klien protokol.**
  `VoiceLiveClient` tetap menjadi pemilik WebSocket + event + framing;
  yang diganti per platform hanya capture mic dan playback. Layar
  D4–D7 tidak berubah sama sekali karena permukaan publik klien
  (`acquireMicrophone/connect/setMuted/end/dispose` + handler
  `onEvent/onClose`) tetap sama. Interface usulan persisnya di §9.
- Yang belum ada sama sekali: dependensi audio native di
  `apps/mobile/package.json` (tidak ada expo-av/expo-audio/modul
  audio apa pun), izin `RECORD_AUDIO` di `apps/mobile/app.json`
  (plugin hanya `expo-font` + `expo-secure-store`), dan bukti
  perangkat fisik (`11` §6). Itu semua pekerjaan sisi mobile;
  backend tidak perlu disentuh.

## 1. Peta file + fungsi kunci

### Mobile (`apps/mobile/src`)

| File | Fungsi/kelas kunci | Peran |
|---|---|---|
| `data/voiceLive.ts:76` | `createVoiceSession()` | `POST /voice/sessions` + `Idempotency-Key`; menolak replay tanpa token segar |
| `data/voiceLive.ts:224,235` | `VoiceStreamEvent`, `parseStreamEvent()` | Tipe + parser frame teks turun; event tak dikenal → `null` (diabaikan) |
| `data/voiceLive.ts:286` | `voiceLiveSupport()` | **Satu-satunya cabang platform** (§8) |
| `data/voiceLive.ts:309` | `VoiceLiveHandlers` | `onEvent(event)`, `onClose({ended})` |
| `data/voiceLive.ts:321` | `VoiceLiveClient` | Satu sesi live: mic, socket, playback, kontrol |
| `data/voiceLive.ts:345` | `acquireMicrophone()` | Izin mic **sebelum** sesi dibuat (quota tidak tereservasi bila ditolak) |
| `data/voiceLive.ts:381` | `connect(created)` | Buka WS, resolve pada `session_active`, baru mulai capture |
| `data/voiceLive.ts:437,445,449` | `setMuted()`, `end()`, `dispose()` | Kontrol mute/end; dispose idempoten-ish (stop track, tutup socket/ctx) |
| `data/voiceLive.ts:467,508,525` | `startCapture()`, `playPcm24k()`, `flushPlayback()` | Capture web, penjadwalan playback 24 kHz, buang antrean saat barge-in |
| `data/pcm.ts:19,46` | `resampleToPcm16()`, `decodePcm16()` | Konversi Float32↔PCM16 murni, tanpa import platform (§7) |
| `screens/tutor.tsx:757` | `LiveVoiceReadyScreen` (D4) | Gerbang consent + quota server + `voiceLiveSupport()` |
| `screens/tutor.tsx:866` | `LiveVoiceActiveScreen` (D5) | Urutan mic→sesi→connect; reaksi semua event (§2) |
| `screens/tutor.tsx:1258` | `LiveVoiceProcessingScreen` (D6) | Poll hasil server 1 dtk × maks 20 sampai status terminal |
| `screens/tutor.tsx:1318` | `LiveVoiceResultsScreen` (D7) | Durasi/transkrip/quota dari server, tanpa skor lokal |
| `screens/tutor.tsx:1402` | `VoiceReadyScreen` dst | Cabang `DEMO_MODE` vs live — bukan cabang platform |

REST pendukung di file yang sama: `getRecordingConsent()` /
`grantRecordingConsent()` (`/me/consents`),
`getVoiceQuotaAvailableSeconds()` (`/me/subscription`),
`getVoiceSessionResult()` (`/voice/sessions/{id}`),
`isTerminalVoiceStatus()`, `voiceEndReasonLabel()`,
`voiceErrorMessage()`. Semuanya lewat `apiRequest` di
`data/httpClient.ts` (Bearer access token in-memory; refresh token
native sudah di `expo-secure-store` via `data/tokenStore.ts`) —
jalur REST ini sudah jalan di native, tidak perlu seam baru.

### Backend Go (`services/api`)

| File | Fungsi kunci | Peran |
|---|---|---|
| `internal/httpapi/server.go:63` `Handler()` | route `POST /v1/voice/sessions`, `GET /v1/voice/sessions/{id}`, `GET /v1/voice/sessions/{id}/stream` | Stream **tanpa** middleware auth Bearer; auth-nya token sesi |
| `internal/httpapi/server.go:46` `New()` | tunable produksi | token TTL 60 dtk, wrap-up 60 dtk, heartbeat internal 15 dtk, idle warn 60/end 90 dtk |
| `internal/httpapi/voice.go:129` | `createVoiceSession()` | Consent→quota→routing provider→reservasi+token, satu transaksi |
| `internal/httpapi/voice.go:414` | `sessionCreatedJSON()` | Bentuk respons + deskriptor `audio` |
| `internal/httpapi/voice.go:443` | `getVoiceSession()` | Hasil sesi + transkrip (milik sendiri; orang lain 404) |
| `internal/httpapi/voice.go:541,617` | `closeVoiceSession()`, `reapOnce()` | Settle sekali dari durasi server; reaper token kedaluwarsa/orphan (30 dtk) |
| `internal/httpapi/voice_stream.go:93` | `voiceStream()` | Handshake WS: origin, rate limit, verifikasi+ konsumsi token atomik, read limit 64 KiB |
| `internal/httpapi/voice_stream.go:185` | `streamTokenFromHeader()` | Ambil subprotocol berawalan `vst_` |
| `internal/httpapi/voice_stream.go:238` | `(*streamRun).execute()` | Loop sesi: timer wrap-up/cutoff/heartbeat/idle, relay dua arah |
| `internal/httpapi/voice_stream.go:533,565,572` | `finish()`, `sendJSON()`, `sendBinary()` | Settle + `session_ended` + `CloseNow`; tulis dengan timeout 2 dtk |
| `internal/voiceprovider/provider.go:66` | `Session.SendAudio(pcm16k)` | Kontrak adapter: satu frame PCM s16le 16 kHz |
| `internal/voiceprovider/gemini.go:140` | `(*geminiSession).SendAudio()` | Base64 `realtimeInput.audio`, `mimeType:"audio/pcm;rate=16000"` |
| `internal/voiceprovider/gemini.go:226` | `readLoop()` | Normalisasi event Gemini → audio/transkrip/interrupted/turnComplete/usage |
| `internal/platform/platform.go:169,175` | `RandomToken()`, `HashToken()` | Token `vst_`+32 byte acak; yang disimpan hash SHA-256 |

Konstanta quota: `maxSessionSeconds=900`, `minSessionSeconds=60`
(`internal/httpapi/quota.go:19`); batas konkuren default 20 sesi
(`VOICE_MAX_CONCURRENT`, `platform.go:137`); TTL reservasi/heartbeat
90 dtk (`RESERVATION_TTL_SECONDS`, `platform.go:78`).

## 2. Urutan sesi ujung ke ujung (yang harus ditiru native)

1. **D4** memuat consent + sisa quota server + `voiceLiveSupport()`.
   Start aktif hanya bila skenario termuat, support, consent granted,
   quota ≥ 60 dtk. Belum ada capture apa pun di D4.
2. **D5** membuat `VoiceLiveClient`, lalu berurutan:
   `acquireMicrophone()` → `createVoiceSession({difficulty,
   correctionStyle, requestedSeconds: durationMinutes*60,
   idempotencyKey})` → `connect(created)`. Izin mic ditolak ⇒ sesi
   tidak pernah dibuat, quota utuh. Ini invariant yang wajib dijaga
   native: **prompt izin Android terjadi di `acquireMicrophone`,
   bukan sesudah reservasi**.
3. Capture **baru mulai sesudah `session_active`** diterima
   (`connect()` memanggil `startCapture()` di cabang itu), bukan saat
   socket terbuka. Frame sebelum `session_active`: tidak ada.
4. Selama live, D5 bereaksi per event: `transcript` menempel ke turn
   terakhir sesama speaker yang belum final; `tutor_speaking` /
   `interrupted` / `turn_complete` mengatur status; `wrap_up`
   menyimpan `secondsLeft` untuk hitung mundur; `idle_warning`
   menampilkan peringatan; `error` menampilkan banner;
   `session_ended` → fase ending, jeda 900 ms (memberi antrean audio
   tutor terakhir kesempatan bunyi) → D6.
5. Socket tertutup tanpa `session_ended` sesudah live (`onClose
   {ended:false}`) → D5 langsung ke D6 mengambil hasil otoritatif
   server; tidak menebak settle.
6. Tombol end: `client.end()` saja, menunggu `session_ended`;
   fallback 6 dtk ke D6 bila tidak datang. Unmount saat live:
   `client.end()` lalu `client.dispose()` seketika.
7. **D6** poll `GET /voice/sessions/{id}` tiap 1 dtk maks 20× sampai
   status terminal (`ended|cutoff|failed|expired`), lalu **D7**
   membaca hasil yang sama. Native tidak mengubah apa pun di sini.

## 3. REST buat sesi + token sesi

`POST /v1/voice/sessions`, `Authorization: Bearer …`,
`Idempotency-Key` **wajib** (tanpa itu 400 `VALIDATION_ERROR`).
Body persis yang dikirim mobile (field lain tidak dikenal ditolak
decoder strict server):

```json
{ "difficulty": "A1", "correctionStyle": "gentle|balanced|strict",
  "requestedSeconds": 300 }
```

`difficulty` harus level CEFR bila diisi (kosong → level profil,
fallback `A1`); `correctionStyle` kosong → `balanced`;
`requestedSeconds` negatif → 422. Reservasi =
`min(requestedSeconds atau 900 bila 0, sisa quota)`, minimum 60 dtk.
Rate limit 10/menit per pengguna + 30/menit per IP (429).

Respons `201` (replay idempoten `200`) dari `sessionCreatedJSON()`:

```json
{ "sessionId": "…", "reservationId": "…",
  "streamUrl": "wss://<host>/v1/voice/sessions/<id>/stream",
  "streamToken": "vst_…", "streamTokenExpiresAt": "…RFC3339…",
  "reservedSeconds": 300, "maxDurationSeconds": 300,
  "quota": { "availableSeconds": 0, "resetDate": "2027-01-01" },
  "audio": { "inputSampleRateHz": 16000, "outputSampleRateHz": 24000,
             "encoding": "pcm_s16le", "channels": 1 } }
```

Catatan audit:

- `streamUrl` dibangun dari `r.Host` + skema `ws`/`wss` menurut TLS /
  `X-Forwarded-Proto: https`. Native memakai URL ini apa adanya;
  jangan menyusun sendiri dari base URL API.
- Mobile **mengabaikan** `reservationId`, `maxDurationSeconds`, dan
  seluruh deskriptor `audio` (`createVoiceSession` hanya mengambil
  `sessionId/streamUrl/streamToken/streamTokenExpiresAt/
  reservedSeconds/quota.availableSeconds`); sample rate di-hardcode
  sebagai `VOICE_INPUT_SAMPLE_RATE=16000` /
  `VOICE_OUTPUT_SAMPLE_RATE=24000`. Native mengikuti konstanta yang
  sama; deskriptor server adalah dokumentasi kontrak, bukan negosiasi.
- **Token sesi**: `vst_` + 32 byte acak base64url (≈43 karakter),
  disimpan sebagai hash SHA-256, **TTL 60 detik, sekali pakai**,
  terikat baris sesi (pengguna lewat sesi itu). Konsumsi atomik
  (`UPDATE … WHERE stream_token_used_at IS NULL AND status='reserved'`).
- Replay `Idempotency-Key` sama selagi sesi `reserved` dan token
  belum dipakai: server menerbitkan token **baru** (hash lama
  tertimpa, token lama mati) dan memperpanjang kedaluwarsa. Replay
  sesudah token dipakai/sesi berakhir: respons **tanpa**
  `streamToken` → mobile melempar `SESSION_ALREADY_ACTIVE`. Jadi
  retry connect tidak pernah memakai token yang sama dua kali, dan
  jendela sambung selalu 60 dtk dari respons terakhir.
- Error yang harus tetap terbaca jujur di native (sudah dipetakan
  `voiceErrorMessage`): `403 CONSENT_REQUIRED`,
  `403 QUOTA_EXHAUSTED` (+`availableSeconds`, `resetDate`),
  `409 SESSION_ALREADY_ACTIVE`, `503 PROVIDER_BUDGET_EXHAUSTED`,
  `503 SERVICE_UNAVAILABLE`, `429 RATE_LIMITED`. Tidak ada key
  provider/model/nama provider di respons mana pun.

`GET /v1/voice/sessions/{id}` (Bearer, milik sendiri) mengembalikan
`status, endReason, reservedSeconds, activeSeconds,
settledSeconds?, releasedSeconds?, quota{availableSeconds,resetDate},
transcript[{speaker,text,startedOffsetMs,endedOffsetMs}], audio{…}`
(+`startedAt/endedAt` bila ada). Sesi `reserved` yang tokennya
kedaluwarsa di-expire malas di endpoint ini (settle 0).

## 4. Handshake WebSocket

- `GET <streamUrl>` upgrade; **tanpa** header Authorization.
  Autentikasi = subprotocol: klien menawarkan persis
  `['lerivo-stream', '<streamToken>']`
  (`new WebSocket(created.streamUrl, ['lerivo-stream',
  created.streamToken])`, `voiceLive.ts:387`), server memilih token
  berawalan `vst_` dari `Sec-WebSocket-Protocol`
  (`streamTokenFromHeader`) dan meng-echo hanya `lerivo-stream`
  bila ditawarkan. Token **tidak pernah** di query string.
- Origin: bila header `Origin` ada dan tidak lolos CORS allowlist →
  403 sebelum apa pun. Klien native umumnya tidak mengirim Origin
  (lolos); bila library WS native menyisipkan Origin, nilainya harus
  ada di `CORS_ALLOWED_ORIGINS` server — ini titik verifikasi, bukan
  perubahan backend yang direncanakan.
- Rate limit percobaan sambung 30/menit per IP → 429 +
  `Retry-After: 60`.
- Penolakan generik 401 untuk token salah/terpakai/kedaluwarsa/status
  bukan `reserved` (tidak membocorkan mana yang gagal); sesi tak
  dikenal 404. Slot konkuren penuh → 503 + `Retry-After: 30`, dan
  pada jalur ini token **belum** terkonsumsi (slot dicek sebelum
  konsumsi), jadi retry dalam sisa TTL 60 dtk masih sah.
- Upgrade gagal sesudah token terkonsumsi → sesi ditutup
  `failed/connect_failed`, settle 0.
- Sesudah upgrade: `conn.SetReadLimit(64 << 10)` — **satu pesan
  masuk maks 64 KiB**; frame lebih besar memutus baca dan sesi
  berakhir `disconnected` dengan settle durasi berjalan. Frame web
  3.200 byte, jauh di bawah batas.
- Tidak ada frame heartbeat/ping aplikasi di protokol ini (lihat §6);
  tidak ada resume/reconnect sesi yang sama — socket putus = sesi
  berakhir, mulai sesi baru dengan quota sisa (`08` §4.4).

## 5. Format frame persis

Dua jenis frame saja, dibedakan opcode WebSocket. **Tidak ada header,
panjang, timestamp, sequence, atau checksum di dalam frame biner** —
isi frame adalah PCM mentah dan hanya itu.

### 5.1 Naik (mobile → server)

| Jenis | Isi persis | Catatan server |
|---|---|---|
| Biner | PCM s16le mono **16 kHz**, tanpa header. Web: tepat **1.600 sampel = 3.200 byte = 100 ms** per frame (§7) | Diteruskan **apa adanya** ke `provider.SendAudio()`; tanpa validasi isi, resample, atau penggabungan. Setiap frame biner juga me-reset timer idle |
| Teks | `{"type":"end"}` | Akhiri sopan → `finish("ended","completed",elapsed)` |
| Teks | `{"type":"mute"}` / `{"type":"unmute"}` | Status saja; **no-op di server**, jam sesi tetap jalan, tidak me-reset idle |
| Teks lain / JSON rusak | — | Diabaikan diam-diam, sesi tidak jatuh |

Klaim durasi/quota dari mobile tidak ada di protokol dan akan
diabaikan; settle murni jam server.

Konsekuensi framing untuk native: server+provider menerima chunk
seukuran apa pun ≤64 KiB, tetapi **kadens dan ukuran frame adalah
bagian perilaku yang terbukti** (VAD/transkripsi Gemini menerima
100 ms per `realtimeInput`). Native harus meniru 1.600 sampel/frame;
menyimpang (mis. 20 ms atau 1 detik) mengubah perilaku provider
tanpa mengubah backend, dan belum terbukti.

### 5.2 Turun (server → mobile)

| Jenis | Isi persis | Kapan / reaksi klien |
|---|---|---|
| Biner | PCM s16le mono **24 kHz**, tanpa header, **ukuran variabel** = satu event audio provider apa adanya (server tidak re-chunk; satu part `inlineData` Gemini = satu frame) | `playPcm24k()` menjadwalkan gapless (§7). Byte ganjil: sampel terakhir terpotong (`decodePcm16` floor) |
| Teks | `{"type":"session_active","sessionId":"…","reservedSeconds":300,"endsAt":"…RFC3339…"}` | Sekali, sesudah provider terbuka + sesi ditandai active. Klien mulai capture + resolve `connect()` |
| Teks | `{"type":"tutor_speaking"}` | Tepat **sebelum** frame biner pertama suatu giliran tutor; tidak diulang selama giliran yang sama |
| Teks | `{"type":"transcript","speaker":"learner"\|"tutor","text":"<potongan>","final":bool}` | Potongan inkremental; klien menempel ke turn belum-final sesama speaker. Parser klien: speaker selain `"learner"` dianggap `"tutor"` |
| Teks | `{"type":"interrupted"}` | Barge-in: klien **membuang seluruh antrean playback** (`flushPlayback()`) sebelum meneruskan event ke layar |
| Teks | `{"type":"turn_complete"}` | Akhir giliran; semua turn ditandai final di layar |
| Teks | `{"type":"wrap_up","secondsLeft":60}` | Sekali, saat sisa ≤ `min(60, reserved/2)` dtk (§6) |
| Teks | `{"type":"idle_warning"}` | Sekali per periode diam ≥60 dtk; reset oleh aktivitas |
| Teks | `{"type":"error","code":"PROVIDER_UNAVAILABLE","message":"…"}` | Hanya kegagalan provider **sebelum** `session_active`; selalu diikuti `session_ended`. `connect()` reject |
| Teks | `{"type":"session_ended","reason":"…","settledSeconds":N,"reservedSeconds":N,"quota":{"availableSeconds":N}}` | Terminal, selalu dicoba dikirim `finish()`; sesudahnya socket ditutup `CloseNow` (tanpa jaminan close handshake/kode) |

Urutan dalam satu pesan provider dijaga adapter
(`gemini.go:readLoop`): transkrip masuk → transkrip keluar → part
audio berurutan → `interrupted` → `turn_complete`. Artinya
`interrupted` bisa tiba **sesudah** audio giliran yang disela dalam
pesan yang sama; flush native harus membuang juga audio yang baru
saja diantrekan, secara sinkron terhadap urutan frame — antrean
playback async yang tidak bisa dibatalkan persis akan membocorkan
suara tutor sesudah barge-in.

`reason` yang bisa muncul di `session_ended`: `completed`,
`quota_exhausted`, `kill_switch`, `idle`, `disconnected`,
`provider_error`, `provider_unavailable`. (`expired`,
`connect_failed`, `heartbeat_expired` hanya terbaca lewat
`GET` hasil/reaper, bukan frame.) Label jujurnya sudah ada di
`voiceEndReasonLabel()`.

Backpressure turun: tiap tulis server ber-timeout 2 dtk
(`sendJSON/sendBinary`); klien lambat membaca tidak menahan sesi —
audio basi gagal terkirim dan errornya diabaikan server. Native
tidak boleh memblokir thread pembaca WS saat menulis ke perangkat
audio; antrean playback harus di thread/queue sendiri.

## 6. Timing server: heartbeat, wrap-up, cutoff, idle, settle

Semua diputuskan server (`streamRun.execute`, tunable di
`server.go:New`); klien hanya menampilkan.

- **Jam sesi** mulai saat provider berhasil dibuka dan sesi ditandai
  `active` (`startedAt`), tepat sebelum `session_active` dikirim —
  bukan saat reservasi dibuat, bukan frame audio pertama.
  `endsAt = startedAt + reservedSeconds`.
- **Heartbeat**: tidak ada frame dari klien. Server sendiri
  memperbarui `heartbeat_at/expires_at` reservasi tiap **15 dtk**
  (jendela TTL 90 dtk). Klien native **tidak** memanggil endpoint
  lama `/voice/reservations/{id}/heartbeat|settle` untuk sesi live.
  Reaper 30 dtk menutup sesi `reserved` token-kedaluwarsa (settle 0)
  dan orphan `active` ber-heartbeat basi yang tidak di-stream proses
  ini (`heartbeat_expired`, settle sampai heartbeat terakhir).
- **Wrap-up**: timer sekali pada `endsAt − min(60, reserved/2)` dtk
  (reservasi 300 → sisa 60; reservasi 60 → sisa 30), mengirim
  `wrap_up{secondsLeft}` (ceil). Sesi tetap active; tidak ada
  instruksi tutup ke provider dari jalur ini.
- **Cutoff**: pada `endsAt` persis server `finish("cutoff",
  "quota_exhausted", reservedSeconds)` — settle **penuh** reservasi,
  kedua kaki socket ditutup server. Audio sesudah batas tidak
  diteruskan.
- **Idle**: aktivitas = frame biner naik, audio tutor, atau potongan
  transkrip (kontrol mute/unmute **tidak** dihitung). Diam ≥60 dtk →
  `idle_warning` sekali; ≥90 dtk → `finish("ended","idle",elapsed)`.
  Konsekuensi mute: web **tidak mengirim frame apa pun saat mute**
  (track dinonaktifkan + guard + antrean dibuang), jadi mute + tutor
  diam 90 dtk mengakhiri sesi karena idle. Native wajib meniru
  "mute = tidak ada frame", bukan mengirim silence — silence akan
  me-reset idle dan mengubah perilaku VAD provider.
- **Settle** = detik berjalan dibulatkan ke atas, di-cap reservasi:
  `end`/putus/idle/kill-switch memakai elapsed; cutoff memakai penuh;
  error provider **sebelum audio tutor pertama** settle **0**,
  sesudahnya elapsed. Sisa reservasi di-release. Sekali saja
  (`closeVoiceSession` idempoten terhadap status terminal).
- **Kill switch** admin memutus sesi aktif kemampuan itu
  (`cutoff/kill_switch`, settle elapsed) dan menolak sesi baru.

## 7. Audio web saat ini (acuan perilaku native)

### Capture: `getUserMedia` → PCM16 16 kHz

`acquireMicrophone()` (`voiceLive.ts:345`):

- `getUserMedia({audio:{echoCancellation:true, noiseSuppression:true,
  autoGainControl:true}})` — jumlah channel tidak dibatasi; yang
  dibaca hanya channel 0. `NotAllowedError/SecurityError` →
  `VoiceLiveError('mic-denied')`, kegagalan lain → `'mic-unavailable'`.
- `AudioContext` (atau `webkitAudioContext`) dibuat + `resume()`
  pada saat acquire, sample rate bawaan perangkat (lazim 44,1/48 kHz).

`startCapture()` (`voiceLive.ts:467`), dipanggil hanya sesudah
`session_active`:

- `MediaStreamSource → ScriptProcessor(4096,1,1) → Gain(0) →
  destination` (gain nol supaya learner tidak mendengar diri sendiri;
  ScriptProcessor dipilih karena tanpa modul worklet terpisah).
  Buffer 4.096 sampel ≈85 ms @48 kHz / ≈93 ms @44,1 kHz.
- Tiap `onaudioprocess`: bila `muted|ended|disposed` → frame dibuang.
  `event.inputBuffer.getChannelData(0)` (Float32 [-1,1]) masuk
  `resampleToPcm16(state, input, ctx.sampleRate, 16000)`.
- Hasil Int16 ditumpuk di `pendingPcm`; setiap ≥1.600 sampel,
  tepat 1.600 dipotong dan dikirim `ws.send(frame.buffer)` —
  **3.200 byte/100 ms**, sisa menunggu callback berikutnya. Frame
  hanya dikirim bila socket `OPEN`; tidak ada antrean offline.
- `setMuted(true)`: `track.enabled=false` untuk semua track audio,
  `pendingPcm` dikosongkan, kontrol `mute` dikirim. Unmute membalik
  ketiganya. `stopCapture()` melepas processor/source + kosongkan
  antrean; `dispose()` juga stop semua track + tutup ctx.

`resampleToPcm16()` (`pcm.ts:19`) persisnya:

- Streaming linear interpolation dengan state `{carry, pos}` supaya
  batas chunk tidak klik/drift: `ratio = inputRate/16000`, sampel
  keluaran = interpolasi dua sampel tetangga pada posisi pecahan.
- Clamp [-1,1], lalu kuantisasi asimetris standar:
  negatif `round(s × 0x8000)`, positif `round(s × 0x7fff)`.
  Tanpa dither, tanpa filter anti-alias selain interpolasi linear.
- **Endianness implisit**: yang dikirim `Int16Array.buffer` apa
  adanya — little-endian karena semua platform target LE, bukan
  karena ditulis eksplisit. Native wajib menulis s16**le** eksplisit.

### Playback: PCM16 24 kHz terjadwal

`playPcm24k(data)` (`voiceLive.ts:508`) per frame biner turun:

- `decodePcm16()` (`pcm.ts:46`): `DataView.getInt16(i*2, true)`
  (little-endian eksplisit) / `0x8000` → Float32 [-1, 0,99997].
- `ctx.createBuffer(1, len, 24000)` — WebAudio me-resample ke rate
  ctx saat diputar; `AudioBufferSourceNode` → `destination` langsung
  (tanpa gain/analyser).
- Penjadwalan gapless: `startAt = max(ctx.currentTime + 0.02,
  nextPlayAt)`; `nextPlayAt = startAt + buffer.duration`. Bantalan
  hanya 20 ms saat antrean kering (underrun), sesudah itu rapat
  tanpa celah. **Tidak ada batas antrean**: provider yang mengirim
  lebih cepat dari realtime menumpuk sumber terjadwal tanpa batas
  dan latensi ikut menumpuk sampai `interrupted`.
- `flushPlayback()` (`voiceLive.ts:525`): `stop()` semua sumber di
  set `playing`, kosongkan set, `nextPlayAt=0`. Dipanggil pada
  `interrupted` (sebelum event diteruskan ke layar) dan `dispose()`.
  **Tidak** dipanggil pada `session_ended` — audio terakhir yang
  sudah diterima tetap bunyi (D5 menunggu 900 ms karenanya).

## 8. Titik cabang platform saat ini

Hanya tiga tempat `Platform.OS` di seluruh `apps/mobile/src`, dan
hanya satu di jalur voice:

1. `data/voiceLive.ts:287` — `voiceLiveSupport()`: non-web langsung
   `supported:false` dengan alasan jujur "native audio module has not
   been built". Di web, dicek keberadaan `getUserMedia`,
   `AudioContext/webkitAudioContext`, `WebSocket`. D4 memakai hasil
   ini untuk banner + menonaktifkan Start; `acquireMicrophone()`
   melempar `VoiceLiveError('unsupported')` bila tidak support.
2. `data/tokenStore.ts:19,30` — refresh token: web `localStorage`,
   native `expo-secure-store`. Sudah beres, bukan bagian seam audio.

Selain gerbang itu, `VoiceLiveClient` sendiri **tidak** bercabang:
field dan metodenya bertipe web (`MediaStream`, `AudioContext`,
`ScriptProcessorNode`, `navigator.mediaDevices`, global `WebSocket`,
`WebSocket.OPEN`). Mengimpornya di native aman (tidak ada akses DOM
saat modul dimuat), tetapi mengkonstruksinya tidak akan pernah
berhasil karena `acquireMicrophone()` menolak duluan. Layar D4 juga
punya copy khusus browser ("Your browser will ask for microphone
permission…", `tutor.tsx:848` dan subtitle mic non-support) yang
perlu varian native saat support dibuka — perubahan teks UI, bukan
protokol. Cabang `DEMO_MODE` di entry point D4–D7 adalah demo vs
live, orthogonal terhadap platform.

## 9. Seam terkecil untuk implementasi native

Prinsip: **satu klien protokol, dua mesin audio.** Jangan menduplikasi
WebSocket/parse event/framing ke Kotlin — itu menggandakan permukaan
protokol yang harus dijaga sinkron dengan backend. Yang platform-
spesifik murni hanya: izin+ capture mic, dan playback+flush.

### 9.1 Interface yang harus dipenuhi (usulan, belum ada di kode)

Diekstrak dari persis pemakaian `VoiceLiveClient` terhadap
WebAudio saat ini:

```ts
interface VoiceAudioEngine {
  // Izin mic + siapkan perangkat. Dipanggil SEBELUM createVoiceSession.
  // Lempar VoiceLiveError('mic-denied' | 'mic-unavailable' | 'unsupported').
  acquire(): Promise<void>;
  // Mulai capture; dipanggil klien hanya sesudah session_active.
  // onPcm menerima PCM s16le mono 16 kHz, chunk ukuran bebas —
  // klien yang memotong tepat 1.600 sampel/3.200 byte per frame WS.
  startCapture(onPcm: (pcm16k: ArrayBuffer) => void): void;
  stopCapture(): void;
  // true = berhenti menghasilkan frame (bukan silence) + buang sisa.
  setMuted(muted: boolean): void;
  // Satu frame turun apa adanya: PCM s16le mono 24 kHz, ukuran variabel.
  // Wajib antre gapless berurutan, tidak memblokir pemanggil.
  play(pcm24k: ArrayBuffer): void;
  // Barge-in/dispose: hentikan yang sedang bunyi + buang semua antrean,
  // sinkron terhadap urutan frame (lihat §5.2).
  flushPlayback(): void;
  // Lepas mic/perangkat; idempoten; sesudah ini engine tidak dipakai lagi.
  dispose(): void;
}
```

Pembagian tanggung jawab yang membuat wire identik di kedua platform:

- **Tetap di `VoiceLiveClient` (dibagi web+native)**: konstruksi
  socket + subprotocol token, `binaryType='arraybuffer'`,
  `parseStreamEvent`, urutan reaksi `interrupted→flush`,
  `session_ended→ended`, resolve/reject `connect()`, kontrol
  `mute/unmute/end`, akumulator chunk naik 1.600 sampel (digeneralisasi
  dari `pendingPcm: number[]` menjadi akumulator sampel/byte yang
  menerima `ArrayBuffer` dari engine), guard `muted/ended/disposed`
  sebelum kirim, `onClose({ended})`.
- **Di engine web**: isi `acquireMicrophone/startCapture/
  stopCapture/playPcm24k/flushPlayback` yang sekarang, apa adanya,
  termasuk `resampleToPcm16`/`decodePcm16` dari `pcm.ts`.
- **Di engine native Android**: izin `RECORD_AUDIO`, capture
  16 kHz mono s16le (idealnya langsung di rate itu; bila perangkat
  memaksa rate lain, resample di native atau pakai ulang
  `resampleToPcm16` di JS — fungsi itu murni dan sudah teruji
  perilakunya), AEC/NS/AGC setara constraint web
  (`VOICE_COMMUNICATION` + `AcousticEchoCanceler`/
  `NoiseSuppressor`/`AutomaticGainControl` bila tersedia), playback
  streaming 24 kHz mono s16le dengan antrean yang bisa di-flush
  seketika, routing speaker/headset + audio focus.
- **Pemilihan engine** satu-satunya titik cabang baru, menggantikan
  penolakan di `voiceLiveSupport()`: web → engine web; Android
  dengan modul terpasang → engine native; selain itu tetap
  `supported:false` jujur (iOS sampai modulnya ada). Layar D4–D7,
  `VoiceLiveHandlers`, dan permukaan publik `VoiceLiveClient` tidak
  berubah.

### 9.2 Yang harus diverifikasi sebelum mengandalkan seam ini

- **WebSocket React Native**: konstruktor `(url, protocols)`,
  `binaryType='arraybuffer'`, kirim `ArrayBuffer`, terima biner
  sebagai `ArrayBuffer` (bukan Blob/base64), dan header
  `Sec-WebSocket-Protocol` benar-benar terkirim berisi token —
  buktikan di perangkat/emulator Android terhadap backend fake,
  jangan diasumsikan dari API web. Bila RN WS tidak memenuhi,
  transport ikut masuk seam (engine menyediakan socket), tetapi
  protokol frame-nya tetap yang di §5.
- **Origin**: pastikan handshake native tidak mengirim `Origin` di
  luar allowlist (§4).
- **`streamUrl` ws:// di build native**: Android cleartext policy
  bisa memblokir `ws://` non-TLS ke host dev; produksi `wss://`
  dari `X-Forwarded-Proto`. Ini konfigurasi build, bukan backend.
- Izin runtime ditolak permanen / mic dipakai aplikasi lain /
  interupsi telepon / audio focus hilang / pindah background:
  belum ada perilaku terdefinisi di klien web untuk ini; native
  harus memetakannya ke `VoiceLiveError`/akhiri sesi jujur
  (`end()` lalu D6), bukan diam menggantung — socket yang mati
  sendiri sudah ditangani server sebagai `disconnected`.

## 10. Checklist kontrak implementasi native Android

1. Manifest/plugin: `RECORD_AUDIO` (+ `MODIFY_AUDIO_SETTINGS` bila
   routing/focus memerlukannya) lewat config plugin Expo di
   `app.json`; saat ini belum ada.
2. `acquire()` = minta izin runtime + buka perangkat; penolakan →
   `mic-denied` sebelum sesi dibuat (§2 langkah 2).
3. Capture: mono s16le **16.000 Hz**; kirim ke klien sebagai
   `ArrayBuffer` LE eksplisit; klien memotong 3.200 byte/100 ms.
   Frame maks yang pernah ke wire 3.200 byte (batas server 64 KiB).
4. Mute = berhenti menghasilkan frame + buang sisa buffer; unmute
   lanjut. Kontrol `mute/unmute` tetap dikirim klien (§5.1, §6 idle).
5. Playback: mono s16le **24.000 Hz**, frame variabel apa adanya,
   antre gapless berurutan di thread sendiri, bantalan awal kecil
   setara 20 ms web; putuskan batas antrean sadar (web tanpa batas,
   §7) dan catat pilihannya.
6. `flushPlayback()` membatalkan yang bunyi + yang antre, sinkron
   urutan frame; `session_ended` **tidak** mem-flush.
7. `dispose()` idempoten: stop capture, flush, lepas perangkat/focus.
   Klien menutup socket; engine tidak menyentuh socket/token.
8. Tidak ada heartbeat, settle, atau klaim durasi dari klien;
   tidak ada reconnect sesi sama; token hanya lewat subprotocol.
9. AEC wajib dipikirkan serius: tanpa headphone, speaker tutor
   masuk mic dan memicu barge-in/transkrip palsu — web mengandalkan
   `echoCancellation` browser; native harus membuktikan setaranya
   di perangkat fisik (gap `11` §6 belum tertutup oleh audit ini).

## 11. Inkonsistensi & jebakan yang ditemukan audit

- **Chunking dokumen vs kode**: `09` §4.2 mengasumsikan ±40 ms/
  1.280 byte per frame naik; kode web yang terbukti mengirim
  **100 ms/3.200 byte**. Ikuti kode.
- **Jam sesi**: `08` §4.2 menyebut jam mulai "audio pertama diterima
  server"; kode mulai saat provider terbuka, sebelum
  `session_active`. Selisihnya kecil tetapi menentukan cutoff/settle.
- **Tutor tidak menyapa duluan** (`11` §6): sesudah `session_active`
  learner bicara dulu; native jangan menunggu audio pembuka sebagai
  tanda live — tandanya `session_active`.
- **`error` hanya pra-aktif**: kegagalan provider di tengah sesi
  datang sebagai `session_ended{reason:"provider_error"}` tanpa
  frame `error`. Klien yang hanya menunggu `error` akan menggantung.
- **Mute + idle** (§6): mute lama mengakhiri sesi; UI D5 sudah
  menyatakan jam tetap jalan, tetapi tidak menyebut idle — perilaku
  server apa adanya untuk kedua platform.
- **Endianness naik implisit** di web (§7): native jangan meniru
  "kirim buffer mentah", tulis LE eksplisit.
- **Antrean playback web tanpa batas** (§7): meniru persis berarti
  meniru latensi menumpuknya; membatasi antrean adalah deviasi
  perilaku yang harus disadari, bukan diam-diam.
- **Dispose sesudah end**: unmount mengirim `end` lalu menutup
  socket seketika; server bisa mencatat `disconnected` alih-alih
  `completed` bila frame end kalah balapan dengan penutupan.
  Settle-nya sama (elapsed), label alasannya bisa beda. Native
  mewarisi perilaku ini selama memakai klien yang sama.
- **Deskriptor `audio` server diabaikan klien** (§3): mengganti
  sample rate di backend saja tidak akan mengubah klien mana pun;
  rate adalah konstanta kontrak dua sisi.

## 12. Bukti yang harus dihasilkan implementasi native

Mengikuti standar `11` (fake provider dulu, nyata kemudian, tanpa
klaim perangkat dari bukti web):

1. Terhadap `cmd/fakegemini`: frame naik tertangkap persis
   3.200 byte s16le 16 kHz berirama ±100 ms; mute menghentikan
   frame; `end` menghasilkan `session_ended/completed` + D7 cocok
   `GET` sesi.
2. Playback 24 kHz gapless tanpa klik antar-frame; `interrupted`
   membungkam tutor seketika termasuk audio yang baru diantrekan.
3. Izin ditolak → tidak ada sesi/reservasi tercipta (cek quota);
   token kedaluwarsa/terpakai → penolakan jujur, bukan hang.
4. Cutoff + `wrap_up` pada reservasi pendek; idle warning/end;
   putus jaringan di tengah → hasil server terbaca di D6/D7.
5. Perangkat fisik Android: AEC speaker tanpa headphone, headset
   Bluetooth/kabel, interupsi telepon, background/foreground,
   izin dicabut di tengah sesi. Sampai ini terbukti, label
   "belum terbukti di perangkat fisik" dari `11` §6 tetap berlaku.
