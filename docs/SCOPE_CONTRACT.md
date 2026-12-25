# Scope Contract — LERIVO

Kontrak batas kerja repo `tutor-ai` (produk: **LERIVO**, nama final).
Ditulis sendiri untuk project ini, selaras `docs/BASE_KNOWLEDGE.md`,
`docs/BASE_KNOWLEDGE_MOBILE.md`, dan audit yang ada. Berlaku sampai diubah
atas keputusan Juragan; perubahan scope dicatat di dokumen ini, bukan
dilakukan diam-diam.

## Dalam scope

- Aplikasi belajar bahasa Inggris berpusat speaking: kurikulum CEFR
  A1–C1, placement, voice AI realtime, assessment,
  progress/gamifikasi, subscription. Learning engine adaptif +
  mastery adalah scope rencana (Tahap 5 doc 41), **belum dibangun** —
  jangan diklaim hidup sebelum ada buktinya.
- Mobile React Native + TypeScript (`apps/mobile/`) **dan web learner**
  dari basis kode yang sama (Expo web, hidup dan ter-deploy sebagai
  permukaan learner di `/`; diselaraskan 26 Des 2026, audit doc 49
  T-6 — larangan web learner lama sudah tidak berlaku).
- Admin web React + Vite + TypeScript (`apps/admin/`, di `/admin/`).
- Backend Go modular monolith (`services/api/`) sebagai pemilik state
  kanonis; service AI Python/FastAPI internal bila terbukti perlu
  (keputusan terbuka, lihat `docs/KEPUTUSAN_TERBUKA.md`).
- Konten kurikulum authoring (`content/curriculum/`) dan artefak
  deploy reproduksibel (`deploy/`, `.github/workflows/`).
- Dokumen base knowledge, audit, dan keputusan di `docs/`.

## Di luar scope (sampai diputuskan lain)

- Desktop app, microservices/Kubernetes/Kafka.
- Fitur di luar jalur belajar inti (mis. marketplace tutor manusia,
  sertifikasi resmi) — bukan bagian rencana saat ini.
- Memasang skill/agent/framework pihak ketiga ke repo tanpa persetujuan
  Juragan; konsep boleh diadopsi, ditulis sendiri.

## Jalur yang boleh diubah

| Jalur | Catatan |
|---|---|
| `apps/mobile/` | UI mobile + web learner; data contoh hanya lewat data layer bertipe, layar tidak meng-hardcode data |
| `apps/admin/` | admin web (provider, kurikulum, users, support, audit) |
| `services/api/` | backend Go modular monolith (sudah disetujui dan hidup) |
| `content/` | file authoring kurikulum A1–C1 tervalidasi |
| `deploy/`, `.github/workflows/` | artefak deploy reproduksibel + CI |
| `docs/` (selain `implementation-pack/`) | base knowledge, audit, keputusan, kontrak ini |
| `README.md`, `.gitignore` | ringkasan project, aturan ignore repo |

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

Sudah terpasang dan dipakai: di `apps/mobile/` Expo SDK 52, React
Native 0.76.5, React 18.3.1, TypeScript strict, expo-status-bar,
@expo/vector-icons, react-native-safe-area-context; di `apps/admin/`
React 19, Vite, TypeScript strict; di `services/api/` Go +
PostgreSQL (pgx) dengan provider Gemini Live di balik adapter dan
key server-only terenkripsi (keputusan terkunci 23 Des 2026).

Belum disetujui/terbangun (perlu keputusan sebelum ditambah):
library navigasi, state management, dan persistensi lokal baru di
mobile; service Python/FastAPI; adapter provider OpenAI/Azure/
Cartesia (konfigurasinya ada berlabel jujur, adapter-nya belum);
payment gateway lokal Rp49 ribu (keputusan harga terkunci, integrasi
belum); queue provider. Menambah dependensi baru = catat alasan dan
alternatifnya di commit/PR, bukan sekadar install.

## Aturan perubahan scope

Usulan di luar kontrak ini diajukan ke Juragan sebagai pilihan dengan
dampaknya, sebelum dikerjakan. Yang disetujui dicatat di dokumen ini
beserta tanggalnya.
