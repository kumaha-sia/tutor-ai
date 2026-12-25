# Audit per fitur LERIVO — indeks

Audit satu persatu dari Welcome sampai semua fitur, berurutan per fitur supaya mudah
di-trace. Tiap fitur ditelusuri di browser VM (390 + 1440, light default + dark),
semua kontrol diklik, alur ujung-ke-ujung ke backend + DB, kasus tepi dicoba,
design dinilai terhadap standar Juragan (playful premium violet-coral, 3D Leri,
tidak flat/sempit/kartu kosong, label seperlunya, default light), temuan
diperbaiki dan diverifikasi ulang bersih sebelum lanjut fitur berikutnya.
Tes regresi ditambahkan untuk bug yang ditemukan. Commit lokal per fitur.
Tidak deploy InstaBox.

| # | Fitur | Laporan | Commit | Temuan diperbaiki |
|---|---|---|---|---|
| 01 | Welcome | [01-welcome.md](01-welcome.md) | `c4fb416` | 2 sedang, 1 rendah |
| 02 | Onboarding | [02-onboarding.md](02-onboarding.md) | `57bd93b` | 3 sedang, 1 rendah |
| 03 | Auth | [03-auth.md](03-auth.md) | `775cbf4` | 1 sedang, 3 rendah |
| 04 | Home | [04-home.md](04-home.md) | `229b636` | 1 sedang, 5 rendah |
| 05 | Learn/katalog | [05-learn-katalog.md](05-learn-katalog.md) | `f2523d1` | 1 sedang, 4 rendah |
| 06 | Lesson | [06-lesson.md](06-lesson.md) | `ca60d8d` | 1 tinggi, 1 sedang, 2 rendah |
| 07 | Assessment/placement | [07-assessment.md](07-assessment.md) | `fea5f6b` | 3 tinggi, 2 sedang, 5 rendah |
| 08 | Voice live | [08-voice-live.md](08-voice-live.md) | `62be8b9` | 2 sedang, 4 rendah |
| 09 | Tutor teks | [09-tutor-teks.md](09-tutor-teks.md) | `416314b` | 4 sedang, 4 rendah |
| 10 | Writing | [10-writing.md](10-writing.md) | `83be6b7` | 1 tinggi, 4 sedang, 4 rendah |
| 11 | Vocabulary | [11-vocabulary.md](11-vocabulary.md) | `473266e` | 3 sedang, 4 rendah |
| 12 | Progress/milestones | [12-progress-milestones.md](12-progress-milestones.md) | `220b683` | 4 sedang, 4 rendah |
| 13 | Subscription | [13-subscription.md](13-subscription.md) | `14ac223` | 4 sedang, 4 rendah |
| 14 | Profile/settings | [14-profile-settings.md](14-profile-settings.md) | `9c15181` | 3 sedang, 5 rendah |
| 15 | Notifications/support/legal | [15-notifications-support-legal.md](15-notifications-support-legal.md) | `73df0ad` | 3 sedang, 3 rendah (2 diterima sadar) |

Total ±96 temuan, semua yang bisa diperbaiki di VM diperbaiki terbukti.
Temuan terberat: Assessment matching benar selalu dinilai 0 dan listening
mustahil dijawab (07), lesson writing tak terjangkau dari katalog nyata (10),
XP lesson lulus-sesudah-gagal menampilkan +0 (06).

## Sisa jujur (bukan bug, belum terhubung — UI menyatakannya)

- Key Gemini produksi belum masuk admin InstaBox: voice/tutor teks/writing
  menolak 503 jujur di produksi; jalur penuh terbukti melawan fake lokal.
- Email produksi (verify/reset kode manual operator, ganti email belum ada),
  pembayaran/IAP (Premium via grant operator), push notification, social
  login, Azure pronunciation, Cartesia, LiveKit — belum terhubung.
- Konten masih starter: 1 course A1, lesson MCQ, 12 kata, legal draft 0.1.
- Perangkat fisik/iOS tidak diuji; InstaBox masih build lama (tidak deploy
  sesuai arahan, deploy menunggu izin jaringan SSH).
