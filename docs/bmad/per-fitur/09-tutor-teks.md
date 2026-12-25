# Per-fitur 09 — Tutor teks (24 Des 2026, malam WIB)

Stack VM (API 18190, web 18191, PG 55450). Dua kondisi dibuktikan:
(1) provider belum terkonfigurasi — kondisi nyata produksi saat ini,
key Gemini belum masuk admin; (2) fake Gemini `generateContent`
lokal VM (127.0.0.1:18098, mode normal/fail500/badjson) +
`GEMINI_TEXT_BASE_URL` + key palsu dev saja. Chromium 390×844 +
1440×900, light + dark. Tidak deploy, tidak push, screenshot
untracked.

## Yang ditelusuri

Tutor home → setup → Text chat, starter chip mengisi draft, kirim
tanpa consent (banner agree → retry otomatis), provider mati
(penolakan 503 jujur, bubble gagal utuh + label alasan, quota tetap
0/30, retry tetap gagal jujur), pesan >2000 char (validasi klien,
draft utuh), report dialog + pilihan alasan, regenerate saat ada
bubble gagal (toast guard), end <3 turn (0 XP), live fake provider:
3 pesan (klik ganda Send = 1 pesan), balasan + koreksi +
penjelasan, quota 3/30, regenerate (quota 4), refresh tengah
percakapan, recent conversations resume, offline kirim (bubble
gagal + alasan jaringan) → online retry sukses, end ≥3 turn
(+20 XP, history tercatat), provider 500 (502 jujur, quota 0,
pesan tidak tersimpan), provider bad-JSON (repair gagal → 502
jujur), quota habis 30/30 (API 403 QUOTA_EXHAUSTED + UI bubble
gagal beralasan), browser back, deep-link conversationId sampah,
API: consent 403, kosong/panjang 400, conv sampah 404, mode/
scenario sampah 400, mode Pro 403, kirim sesudah end 409, end
ganda idempoten, user lain get/send/end 404.

## Temuan & perbaikan (0 kritis, 0 tinggi, 4 sedang, 4 rendah)

### PF09-S1 (sedang) Refresh membuat percakapan baru yatim
Hash TextConversation hanya membawa setup, bukan conversationId
server — refresh tengah chat membuat percakapan kosong baru dan
meninggalkan thread lama "in progress". Perbaikan: sesudah create,
route di-`replace` dengan `conversationId` (hash ikut), refresh
memulihkan thread yang sama; terbukti URL sama, isi utuh, jumlah
percakapan user tetap 1.

### PF09-S2 (sedang) Report membuang alasan dan pesan yang dipilih
Dialog memilih alasan (Inaccurate/Inappropriate/Off-topic/Other)
tetapi yang terkirim report generik "Reported from the app"
terhadap id percakapan saja (terbukti di DB `content_reports`).
Perbaikan ujung-ke-ujung: `reportContent(id, reason)` diteruskan
AppContext → API; target `conversationId:messageId`; bubble tutor
kini memakai id pesan server (bukan uid lokal) supaya targetnya
nyata. Terbukti DB: target `…:…`, reason `Off-topic`.

### PF09-S3 (sedang) Farming XP percakapan
+20 XP per percakapan ≥3 turn, quota 30 pesan/hari → sampai
200 XP/hari dari chat 3-turn berulang (terbukti 2× +20). Perbaikan:
XP percakapan sekali per hari (ledger ref
`conversation:YYYY-MM-DD` UTC, pola yang sama dengan assessment
PF07), summary jujur "Today's conversation XP was already
awarded.", copy dialog End menyebut sekali sehari.

### PF09-S4 (sedang) Regenerate menduplikasi balasan + koreksi
Regenerate menambah bubble tutor baru tanpa menghapus yang lama —
transkrip berisi dua balasan sama dan koreksi terhitung ganda di
summary end. Perbaikan: server menghapus balasan tutor sesudah
turn learner terakhir di transaksi sukses yang sama (provider
gagal → balasan lama utuh), klien mengganti bubble di tempat
(`replaceRegeneratedReply`, termasuk demo).

### PF09-R1..R4 (rendah)
- R1 Bubble gagal di percakapan ended tetap "Not sent — tap to
  retry" padahal tap tidak melakukan apa-apa. Kini "Not sent —
  conversation ended", tidak bisa ditap.
- R2 Deep-link conversationId sampah/milik orang: banner error
  tetapi composer + tombol End tetap aktif dan hanya bisa gagal.
  Kini footer "Back to AI Tutor", tanpa composer/End.
- R3 Summary end "1 corrections" / "1 learner turns". Kini
  pluralisasi benar.
- R4 Dua kartu intro bertumpuk mendorong pesan pembuka Leri dan
  starter ketiga ke bawah fold di 390px. Kini satu kartu intro
  ringkas (objektif + 3 starter), pesan pembuka terlihat.

## Design (screenshot dilihat sendiri)

390 light: kartu intro soft violet-peach + Leri 3D, starter chip
putih, bubble learner gradien violet-coral, bubble Leri putih
dengan avatar + koreksi hijau, footer hint chip + composer +
mic/Send gradien, bottom nav pill orb Speak. Keadaan gagal/quota:
bubble tetap, label merah beralasan terbaca. 1440 dark: sidebar,
panel chat tengah, kartu/bubble gelap terbaca, overflow 0.
Playful premium, tidak flat/sempit; sesudah R4 tidak ada kartu
kosong dan pembuka Leri terlihat tanpa scroll.

## Bukti

- Screenshot (untracked): `09-text-start-390-light`,
  `09-consent-needed-390-light`, `09-send-failed-390-light`,
  `09-long-validation-390-light`, `09-report-dialog-390-light`,
  `09-ended-390-light`, `09-live-chat-390-light`,
  `09-after-refresh-390-light`, `09-recent-390-light`,
  `09-offline-send-390-light`, `09-ended-xp-390-light`,
  `09-quota-exhausted-390-light`, `09-bogus-conversation-390-light`,
  `09-text-start-1440-dark`, `09-live-chat-1440-dark`, dan sesudah
  perbaikan `09fix-text-start-390-light`,
  `09fix-regenerate-390-light`, `09fix-after-refresh-390-light`,
  `09fix-ended-390-light`, `09fix-ended-failed-390-light`,
  `09fix-bogus-conversation-390-light`.
- Verifikasi ulang: URL memuat conversationId, refresh = thread
  sama (1 percakapan), regenerate = 1 balasan, report DB
  reason/target tepat, end 3 turn "1 correction" +20 XP,
  percakapan kedua hari sama XP 0 + summary jujur, deep-link
  sampah tanpa composer, bubble gagal ended berlabel jujur,
  nol pageerror.
- Tes regresi: Go `pf09_test.go` 2 tes (regenerate mengganti +
  grammar/count summary; XP sekali per hari) — `go test ./...`
  hijau. Mobile `tests/pf09TextTutor.test.ts` 5 tes; `tsc` hijau;
  `npm test` penuh hijau 20 suite.

## Sisa jujur

- Provider produksi belum terkonfigurasi (key Gemini belum masuk
  admin): tutor teks nyata belum bisa jalan di produksi; yang
  terbukti adalah penolakan jujur (bubble utuh, quota tidak
  berkurang) + jalur penuh melawan fake provider lokal.
- XP harian memakai tanggal UTC (sama seperti assessment).
- Perangkat fisik/iOS tidak diuji; bukti dari Chromium headless VM.
