# 56 — Adapter Deepgram Voice Agent (testing)

Tanggal: 26 Desember 2026. Arahan Juragan: "Tambahkan deepgram juga
karena lumayan free nya untuk testing." Develop di VM, tanpa
kredensial nyata.

## Kenapa

Riset provider 23 Des (`docs/RISET_PROVIDER_VOICE.md`): Deepgram
Voice Agent ±$0,075/menit all-in, free credit ±$200 ≈ **2.666 menit
≈ 44 jam** — cukup untuk spike/beta, tapi ±6× biaya Gemini Live
setelah credit habis. Keputusan semula "Deepgram spike-only" kini
diwujudkan sebagai adapter nyata berlabel testing, bukan engine
produksi utama. Gemini Live tetap primer, OpenAI Realtime fallback.

## Yang dibangun

| Provider | Kemampuan | Wire protocol | File |
|---|---|---|---|
| Deepgram Voice Agent | `realtime_conversation` (prioritas 3, seed **disabled**) | WS `wss://agent.deepgram.com/v1/agent/converse`, `Authorization: Token <key>` (Bearer hanya untuk JWT pendek), tunggu `Welcome` → kirim `Settings` → tunggu `SettingsApplied` → audio biner dua arah. Settings: linear16 masuk 16 kHz (frame learner apa adanya) / keluar 24 kHz `container:none`, listen Flux STT `flux-general-en` v2, think managed LLM dari field model admin format `<provider>/<model>` (seed `open_ai/gpt-4o-mini`; provider `open_ai`/`anthropic`/`google`/`groq` ditagih lewat akun Deepgram), speak TTS Deepgram dari field voice (seed `flux-kit-en` v2; `aura-*` = v1), `mip_opt_out:true`. Event dinormalisasi sama seperti Gemini/OpenAI: biner = audio tutor, `ConversationText` role user/assistant = transkrip final per turn, `UserStartedSpeaking` = barge-in, `AgentAudioDone` = turn complete, `Error` fatal berkode, `Warning` non-fatal | `internal/voiceprovider/deepgram.go` |

Routing/prioritas admin, cost guard harian, kill switch, key
terenkripsi write-only, dan quota Go-checked berlaku persis seperti
provider lain karena adapter terdaftar di registry yang sama
(`httpapi/server.go`). Seed: prioritas 3, cost 75.000 micro-USD/menit
($0,075 tarif riset), budget harian $20, `on_budget_exceeded=reject`,
disabled sampai admin memasukkan key dan meng-enable. Label admin:
"Deepgram Voice Agent (testing)". Override endpoint dev/test
(diabaikan di produksi): `DEEPGRAM_AGENT_WS_URL`.

Catatan format model: pemisah `/` bukan `:` karena validator admin
menolak `:` di model/voice (model diinterpolasi ke URL provider);
temuan ini tertangkap tes integrasi dan formatnya disesuaikan.

Tidak ada event usage dari Deepgram; biaya settle dari durasi sesi ×
`cost_per_minute` admin, pola yang sama dengan provider lain.

## Bukti

- Fake provider setia protokol:
  `voiceprovider/deepgram_test.go` — auth Token, isi Settings
  (sample rate, Flux STT/TTS, think provider/model, prompt,
  mip_opt_out), audio learner biner 16 kHz tanpa resample, transkrip
  dua arah final, barge-in, Warning non-fatal, turn complete; dan
  `Error INVALID_SETTINGS` sebelum SettingsApplied menggagalkan Open.
- Integrasi DB nyata: `httpapi/deepgram_test.go` — seed disabled
  prioritas 3, tampil di admin, tidak terpilih saat disabled maupun
  enabled-tanpa-key, terpilih setelah key terenkripsi + prioritas 1,
  kill switch memutus reservasi aktif.
- Suite: `gofmt` bersih, `go vet ./...` bersih, `go test ./...`
  hijau dengan PostgreSQL lokal; admin `npm test` 17/17 + build.

## Cara memakai untuk testing

1. Buat API key di console Deepgram (free credit ±$200).
2. Admin dashboard → Providers → Deepgram Voice Agent (testing):
   masukkan key, enable, naikkan prioritas ke 1 untuk memaksa
   routing ke Deepgram (atau turunkan budget Gemini untuk fallback).
3. Sesi voice berikutnya berjalan lewat Deepgram; kembalikan
   prioritas/enable untuk kembali ke Gemini.

## Batas jujur

- **Belum terbukti ke provider asli**: tidak ada key Deepgram Juragan
  di VM; yang terbukti wire protocol terhadap fake server sesuai
  dokumentasi resmi (message flow + configure, dibaca 26 Des 2026).
  Smoke test pertama dengan key asli wajib sebelum mengklaim siap —
  terutama ketersediaan model think `gpt-4o-mini` dan voice
  `flux-kit-en` di akun, dan latensi turn Flux.
- Free credit dan tarif $0,075/menit dari riset 23 Des, belum
  diverifikasi ulang ke halaman pricing saat adapter ini dibangun.
- Greeting tidak diset: tutor menunggu learner bicara dulu, konsisten
  dengan Gemini/OpenAI.
