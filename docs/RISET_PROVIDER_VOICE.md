# Riset Provider Voice Realtime — LERIVO

Tanggal akses sumber: **23 Desember 2026**. Harga adalah harga publik yang
dikutip sumber di bawah (sebagian halaman harga resmi provider yang dibaca
ulang oleh sumber sekunder bertanggal Desember 2026); angka yang tidak bisa
diverifikasi dari halaman resmi ditandai **belum terverifikasi**. Harga
provider voice berubah cepat — verifikasi ulang sebelum kontrak/komitmen.

Konteks: `docs/AUDIT_DOKUMEN.md` menilai ekonomi voice kosong (tidak ada
biaya per menit, margin, batas gratis) dan quota tengah sesi tanpa mekanisme;
`docs/KEPUTUSAN_TERBUKA.md` #4/#5/#9 menunggu angka nyata dari spike.
Harga subscription contoh di UI: **$9.99/bulan**.

## Asumsi hitung (dinyatakan, bukan klaim provider)

- Satu menit sesi = pengguna bicara ±50%, tutor bicara ±50%, sisanya jeda.
- Tanpa telefoni PSTN (sesi in-app WebRTC/WebSocket), jadi biaya carrier
  Twilio dsb. tidak dihitung.
- Token audio OpenAI/Azure: input 600 token/menit bicara, output 1.200
  token/menit bicara; konteks percakapan yang dikirim ulang tiap turn
  membuat biaya nyata lebih tinggi dari hitungan dasar, terutama sesi
  panjang tanpa cache.
- TTS per karakter: ±600–800 karakter per menit bicara tutor.
- Margin kasar: dari $9.99, potongan store diasumsikan 15% → bersih ±$8.49;
  anggaran voice yang sehat diasumsikan **$3/pengguna/bulan** (±30% harga
  kotor) sebelum biaya LLM teks, infra, konten, dan support.

## Tabel perbandingan

| Provider | Model harga | Estimasi $/menit sesi | Sesi 5 / 10 mnt | Latensi diklaim | RN SDK | Pronunciation | Catatan |
|---|---|---|---|---|---|---|---|
| Google Gemini Live | Token audio $3/$12 per 1M (±$0.005 mnt in, $0.018 mnt out) | **0.012–0.014** | 0.06–0.07 / 0.12–0.14 | first audio ±0.39 dtk (klaim) | Tidak ada RN resmi; WebSocket/WebRTC + ephemeral token, transport tulis sendiri | Tidak ada skor fonem; nilai via LLM | Termurah speech-to-speech; free tier ada; model berganti cepat (preview) |
| Azure Voice Live / Azure OpenAI | Token; Lite native $4/$12, Standard $11/$22, Pro $32/$64 per 1M audio | **0.008–0.05** tergantung tier | 0.04–0.25 / 0.08–0.50 | tidak dipublikasikan setara | Tidak ada RN khusus; WebRTC + ephemeral, sideband server | **Ada**: Azure Pronunciation Assessment, STT $1/jam + prosody $0.30/jam | Satu-satunya dengan pronunciation assessment matang + region/enterprise; kompleksitas Azure |
| OpenAI Realtime | Token audio flagship $32/$64, mini $10/$20 per 1M; cache input $0.40/$0.30 | mini **0.02–0.05**, flagship **0.06–0.11** | mini 0.10–0.25 / 0.20–0.50 | rendah, speech-to-speech native | WebRTC + ephemeral secret; transport RN tulis sendiri | Tidak ada skor fonem | Kualitas percakapan teratas; biaya naik di sesi panjang bila cache gagal; transkripsi input ditagih terpisah |
| LiveKit Agents | Platform $0.01/mnt + STT/LLM/TTS pilihan sendiri | **0.038–0.05** | 0.19–0.25 / 0.38–0.50 | pipeline, tergantung model; turn detector bawaan | **Ya, resmi** + WebRTC | Tidak bawaan; bisa pasang Azure di pipeline | Open-source, self-host mungkin, ganti provider tanpa rombak; free 1.000 mnt agent; kita yang mengoperasikan agent |
| Cartesia (Sonic + Managed Agents) | TTS $37–50/1M karakter; managed agent ±$0.03/mnt + LLM (**belum terverifikasi**, sumber lain menyebut $0.06) | **±0.037** (managed, belum terverifikasi) | ±0.19 / ±0.37 | TTS first audio <90 ms (klaim) | Tidak ada RN agent resmi yang terverifikasi | Kamus pengucapan TTS, bukan assessment | Suara sangat cepat, 44 bahasa termasuk Indonesia; STT Ink hanya 5 bahasa |
| Deepgram Voice Agent | Bundel per menit koneksi: Standard $0.075, BYO LLM+TTS $0.05, Advanced $0.163 | **0.075** all-in | 0.38 / 0.75 | STT/TTS cepat, pipeline | Tidak ada RN resmi; WebSocket | Tidak ada skor fonem | Harga bundel paling prediktabel; kredit gratis $200; ditagih waktu koneksi termasuk diam; suara Aura 7 bahasa |
| ElevenLabs Agents | $0.08/mnt (STT+TTS+orkestrasi), LLM terpisah, burst $0.16 | **±0.087** dengan LLM murah | ±0.44 / ±0.87 | Flash TTS ±75 ms (klaim) | **Ya, resmi** (butuh dev build, bukan Expo Go) | Tidak ada skor fonem | Kualitas suara terbaik, 31+ bahasa; free 15 mnt; concurrency per plan, burst 2× harga |
| Vapi | Hosting $0.05/mnt + STT/LLM/TTS pass-through | **0.082–0.129** | 0.41–0.65 / 0.82–1.29 | pipeline, tergantung stack | **Ya** | Tidak bawaan | Paling konfigurable, BYO key; fokus telefoni; concurrency kecil di tier awal |
| Retell AI | Infra $0.055/mnt (termasuk STT) + TTS $0.015–0.10 + LLM | **0.07–0.105** | 0.35–0.53 / 0.70–1.05 | pipeline | Web SDK; mobile via resep WebRTC, bukan RN resmi | Tidak bawaan | 20 concurrent gratis, billing per detik; fokus contact-center/telefoni |
| Hume EVI | Dulu $0.04–0.07/mnt | — | — | — | — | — | **API EVI/Octave dimatikan 13 Nov 2026**; perusahaan pivot ke evaluasi suara. **Jangan dipilih** — pelajaran risiko lock-in/sunset |

## Margin terhadap $9.99/bulan

Menit voice per pengguna per bulan yang muat dalam anggaran voice $3
(±30% harga kotor; kolom kanan bila seluruh $9.99 habis untuk voice saja,
tidak realistis):

| Provider (estimasi tengah) | $/mnt | Menit @ $3 | Menit @ $9.99 |
|---|---|---|---|
| Gemini Live | 0.013 | ±230 | ±768 |
| Azure Voice Live Lite/Standard | 0.008–0.017 | ±176–375 | ±588–1.249 |
| OpenAI Realtime mini | 0.035 | ±86 | ±285 |
| Cartesia managed (belum terverifikasi) | 0.037 | ±81 | ±270 |
| LiveKit pipeline | 0.044 | ±68 | ±227 |
| Deepgram Standard | 0.075 | 40 | 133 |
| ElevenLabs Agents | 0.087 | ±34 | ±115 |
| Retell | 0.09 | ±33 | ±111 |
| Vapi | 0.105 | ±29 | ±95 |
| OpenAI Realtime flagship | 0.085 | ±35 | ±118 |

Bacaan produknya: di $9.99, quota voice yang masuk akal adalah
**±60–120 menit/bulan** hanya bila memakai provider murah (Gemini, Azure
Lite/Standard, OpenAI mini, LiveKit). Platform bundel $0.08–0.11/mnt hanya
memberi ±30 menit dalam anggaran sehat — cukup untuk sesi harian 1 menit,
tidak cukup untuk janji "ngobrol sepuasnya". Free tier harus sangat kecil
(mis. 3–5 menit total atau 1 menit/hari) di provider mana pun.

## Webhook, metering, dan quota tengah sesi

- Platform bundel (ElevenLabs, Vapi, Retell, Deepgram, LiveKit) menyediakan
  webhook/event akhir sesi dan usage per sesi — metering paling mudah, tapi
  cutoff tengah sesi tetap tanggung jawab kita: reservasi menit di awal,
  heartbeat, dan perintah berhenti saat quota habis (sesuai temuan audit).
- Speech-to-speech langsung (OpenAI, Gemini, Azure) memakai ephemeral
  token dari backend Go kita; usage datang sebagai event token per respons
  (OpenAI/Azure) — kita bisa menghitung dan memutus sesi dari sideband
  server. Gemini kontrolnya lebih client-side; webhook server belum
  sekuat OpenAI (**belum terverifikasi** penuh).
- Deepgram menagih waktu koneksi termasuk diam; ElevenLabs memberi diskon
  diam dan menagih burst concurrency 2× — keduanya memengaruhi desain
  cutoff dan batas sesi konkuren (target dokumen: 100 sesi konkuren perlu
  plan concurrency yang sesuai, bukan tier awal).

## Bahasa dan kualitas

- Inggris: semua provider kuat. Indonesia (untuk penjelasan tutor):
  ElevenLabs dan Cartesia Sonic (44 bahasa termasuk Indonesia) serta
  Gemini/OpenAI multilingual paling aman; Deepgram Aura hanya 7 bahasa
  untuk suara keluar, walau STT Nova-3 mengenali 55 bahasa.
- Pronunciation assessment berskor fonem/prosodi hanya Azure yang matang
  dan murah ($1/jam STT + $0.30/jam prosody ≈ $0.022/menit audio dinilai).
  Provider lain menilai pronunciation lewat LLM dari transkrip — berisiko
  mengoreksi kesalahan yang tidak dibuat pengguna (temuan audit #13).
  Arsitektur yang sehat: sesi percakapan di provider voice, penilaian
  pronunciation terpisah di Azure atas rekaman giliran pengguna.

## Rekomendasi spike (2 provider)

1. **LiveKit Agents** (pipeline Deepgram/AssemblyAI STT + LLM murah +
   Cartesia Sonic TTS, atau model realtime di dalamnya). Alasan: SDK React
   Native resmi, WebRTC matang, biaya ±$0.04/mnt, open-source/self-host
   menekan lock-in, dan pipeline-nya memberi tempat alami untuk menyisipkan
   Azure Pronunciation Assessment serta kontrol quota dari backend kita.
   Free tier 1.000 menit cukup untuk spike.
2. **Google Gemini Live** (speech-to-speech langsung). Alasan: termurah
   (±$0.013/mnt, ±230 menit dalam anggaran $3), latensi klaim terendah,
   free tier untuk spike. Risiko yang harus dibuktikan spike: transport
   RN tulis sendiri, kontrol server/webhook untuk quota, kualitas
   turn-taking bahasa Inggris pengguna Indonesia, dan kecepatan pergantian
   model Google.

Pembanding kualitas bila dua di atas mengecewakan: OpenAI Realtime mini
(±$0.035/mnt) untuk mutu percakapan, ElevenLabs Agents bila kualitas suara
jadi pembeda utama dan quota diturunkan ke ±30 menit.

Spike harus mengukur, bukan mengklaim: latensi turn-taking p50/p95 dari
Indonesia, barge-in, biaya nyata per sesi 5/10 menit (termasuk konteks
yang dikirim ulang), webhook usage dan ketepatan cutoff quota, transkrip
untuk assessment, dan perilaku saat koneksi mobile putus-nyambung.

## Sumber (diakses 23 Des 2026)

- OpenAI Realtime pricing dirangkum dari halaman harga OpenAI:
  https://cozzo.io/guides/openai-realtime-api-pricing ·
  https://www.forasoft.com/blog/article/openai-realtime-api-pricing
- ElevenLabs Agents: https://convocore.app/pricing/elevenlabs-pricing
  (dari elevenlabs.io/pricing/agents, dibaca 21 Des 2026)
- LiveKit: https://cozzo.io/guides/livekit-pricing ·
  https://www.forasoft.com/blog/article/livekit-vs-agora-cost-analysis
- Vapi vs Retell: https://www.bridgeside.ai/blog/vapi-vs-retell-ai ·
  https://kanopylabs.com/blog/how-much-does-it-cost-to-build-an-ai-voice-agent
- Deepgram: https://cozzo.io/tools/deepgram
- Gemini Live: https://wideedition.com/guides/gemini-live-1-cost/ ·
  https://straitly.ai/news/gemini-4-live
- Azure Speech/Voice Live (resmi): https://azure.microsoft.com/en-us/pricing/details/speech/
- Cartesia & sunset Hume: https://aitamer.news/posts/ai-voice-models-cartesia-vs-hume/ ·
  https://cozzo.io/guides/hume-ai-alternatives-tts-evi-sunset
- SDK React Native: https://micdrop.dev/blog/top-voice-ai-sdks-javascript
