# Scope Contract — LERIVO

Kontrak batas kerja repo `tutor-ai` (produk: **LERIVO**, nama final).
Ditulis sendiri untuk project ini, selaras `docs/BASE_KNOWLEDGE.md`,
`docs/BASE_KNOWLEDGE_MOBILE.md`, dan audit yang ada. Berlaku sampai diubah
atas keputusan Juragan; perubahan scope dicatat di dokumen ini, bukan
dilakukan diam-diam.

## Dalam scope

- Aplikasi belajar bahasa Inggris berpusat speaking: kurikulum CEFR,
  placement, learning engine adaptif + mastery, voice AI realtime,
  assessment, progress/gamifikasi, subscription.
- Mobile React Native + TypeScript (`apps/mobile/`), tanpa web learner.
- Backend Go modular monolith sebagai pemilik state kanonis; service AI
  Python/FastAPI internal bila terbukti perlu (keputusan terbuka, lihat
  `docs/KEPUTUSAN_TERBUKA.md`).
- Dokumen base knowledge, audit, dan keputusan di `docs/`.

## Di luar scope (sampai diputuskan lain)

- Web learner, desktop app, microservices/Kubernetes/Kafka.
- Fitur di luar jalur belajar inti (mis. marketplace tutor manusia,
  sertifikasi resmi) — bukan bagian rencana saat ini.
- Memasang skill/agent/framework pihak ketiga ke repo tanpa persetujuan
  Juragan; konsep boleh diadopsi, ditulis sendiri.

## Jalur yang boleh diubah

| Jalur | Catatan |
|---|---|
| `apps/mobile/` | UI mobile; data contoh hanya lewat data layer bertipe, layar tidak meng-hardcode data |
| `docs/` (selain `implementation-pack/`) | base knowledge, audit, keputusan, kontrak ini |
| `README.md` | ringkasan project |
| Jalur backend baru (mis. `apps/api/`, `services/`) | hanya setelah slice backend disetujui Juragan |

## Area read-only

- `docs/implementation-pack/` — 19 dokumen sumber apa adanya, tidak
  diubah, tidak dihapus. Koreksi/keputusan baru ditulis di dokumen
  turunan (`BASE_KNOWLEDGE*`, `AUDIT*`, `KEPUTUSAN_TERBUKA.md`), bukan
  dengan mengedit sumbernya.
- Aset referensi desain di `apps/mobile/assets/reference/` — referensi,
  bukan sumber yang diedit.

## Tindakan terlarang

- Mengklaim fitur selesai tanpa bukti verifikasi (test/build/screenshot
  yang benar-benar dijalankan); placeholder/mock tidak boleh disajikan
  sebagai fitur.
- Menyimpan rahasia (kredensial provider, token, kata sandi, kunci API)
  di repo, chat, atau log; rahasia hanya lewat vault/secret manager.
- Memberi kredensial provider permanen ke mobile; mobile hanya menerima
  token realtime berumur pendek dan terbatas scope.
- Mengubah keputusan terkunci (nama LERIVO, arsitektur di
  `BASE_KNOWLEDGE.md`) tanpa keputusan Juragan.
- Push paksa / menulis ulang riwayat remote; menghapus data pengguna
  atau konten published tanpa prosedur yang disetujui.
- Menebak keputusan terbuka lalu membangun di atasnya seolah sudah
  diputuskan — gunakan penanda di `docs/KEPUTUSAN_TERBUKA.md`.

## Dependensi yang disetujui

Sudah terpasang dan dipakai di `apps/mobile/`: Expo SDK 52, React Native
0.76.5, React 18.3.1, TypeScript strict, expo-status-bar,
@expo/vector-icons, react-native-safe-area-context.

Belum disetujui (perlu keputusan sebelum ditambah): library navigasi,
state management, dan persistensi lokal di mobile; seluruh dependensi
backend Go/Python; provider voice/AI; payment provider; queue provider.
Menambah dependensi baru = catat alasan dan alternatifnya di commit/PR,
bukan sekadar install.

## Aturan perubahan scope

Usulan di luar kontrak ini diajukan ke Juragan sebagai pilihan dengan
dampaknya, sebelum dikerjakan. Yang disetujui dicatat di dokumen ini
beserta tanggalnya.
