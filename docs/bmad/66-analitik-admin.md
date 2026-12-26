# 66 — Analitik admin (halaman Analytics)

Tanggal: 2026-12-26. Slice admin dari rencana
`63-push-notifikasi-analitik-rencana.md`. Hanya `apps/admin` +
dokumen ini; backend (`services/`) dan mobile tidak disentuh slice
ini, jadi halaman menunggu endpoint backend slice lain untuk data
nyata. Belum commit/push, belum deploy.

## Kontrak yang dikonsumsi

`GET /v1/admin/analytics?days=30` (rentang UI: 7 / 30 / 90):

```json
{
  "generatedAt": "…", "days": 30,
  "funnel": { "registered": 0, "onboardingCompleted": 0,
    "lessonCompleted": 0, "voiceCompleted": 0,
    "premiumPaid": 0, "premiumActive": 0 },
  "retention": {
    "d1":  { "eligible": 0, "retained": 0, "rate": null, "suppressed": false },
    "d7":  { "…": "…" }, "d30": { "…": "…" } },
  "events": [{ "eventName": "…", "count": 0, "users": 0 }],
  "daily": [{ "date": "2026-12-26", "registered": 0, "activeUsers": 0,
    "lessonCompleted": 0, "voiceCompleted": 0, "premiumPaid": 0 }],
  "push": { "devices": 0, "activeDevices": 0,
    "deliveriesByStatus": {}, "byKind": {} }
}
```

Tipe di `apps/admin/src/domain/types.ts` (`AnalyticsResponse` dkk),
client di `src/infrastructure/api/analytics.ts`, hook
`src/features/analytics/useAnalytics.ts` (data lama tetap tampil
selama rentang baru dimuat; error rentang baru tampil sebagai alert
di atas data lama berlabel rentangnya, bukan membuang data).

## Halaman

Sidebar "Analytics" (ikon bar baru `chart`) sesudah Dashboard,
routing hash `#/analytics`, dark premium mengikuti design admin yang
ada (card, segmented, badge, tabel yang sama).

- **Funnel aktivasi**: 6 tahap, bar relatif tahap terbesar, konversi
  antar tahap + persen dari terdaftar. Denominator nol tampil "—"
  dengan alasan, tidak pernah NaN/0% karangan. Tahap lanjut yang
  melebihi tahap awal (aktivitas historis) persennya tampil apa
  adanya (>100% mungkin), bar visual yang di-clamp; catatan itu
  tertulis di panel.
- **Retensi D1/D7/D30**: rate + "x dari y eligible" bila ok;
  `suppressed` tampil "Disembunyikan" + alasan + eligible/kembali
  (rate tidak pernah diteruskan ke UI walau server mengirimnya);
  eligible 0 tampil "— belum ada pengguna cukup umur", bukan 0%.
- **Aktivitas harian**: grafik bar SVG satu seri terpilih
  (terdaftar/aktif/lesson/voice/premium), tooltip hover+fokus,
  total per seri di bawah. Hari yang tidak dikirim server tidak
  digambar dan tidak dikarang jadi nol; bar nol yang memang dikirim
  tampil sebagai garis dasar bertooltip 0.
- **Event produk**: tabel urut jumlah desc, pengguna unik, bagian
  dari total event; kosong = empty state yang menyebut consent.
- **Push notifikasi**: perangkat terdaftar/aktif, pengiriman per
  status dan per jenis (label Indonesia untuk kunci dikenal, kunci
  tak dikenal tampil apa adanya + kunci mentah), bagian dari total.
  Catatan jujur: token tidak pernah tampil; skipped/belum
  dikonfigurasi berarti provider belum aktif, inbox tetap jalan.
- **Keadaan**: loading, error + coba lagi, dan banner kosong jujur
  bila semuanya nol (panel tetap menampilkan nol apa adanya).
  Agregat saja — tidak ada drill-down per pengguna di halaman ini,
  dan teks privasi/consent tertulis di kepala halaman.

Model murni `src/domain/analytics.ts` (funnelStages,
retentionDisplay, eventRows, normalizeDaily, pushStatusRows,
pushKindRows, isAnalyticsEmpty, ratio/pctText) — normalisasi:
hitungan negatif/NaN jadi 0, tanggal rusak dibuang, duplikat tanggal
digabung, urut naik.

## Label provider push

`src/domain/providers.ts`: capability `push_notifications` =
"Push Notifications", provider `expo_push` = "Expo Push", `fcm` =
"Firebase Cloud Messaging (FCM)". Status jujur mengikuti aturan
yang ada (nonaktif/kill switch, siap, adapter belum dibangun) dan
khusus push tanpa kredensial labelnya "Kredensial belum diatur"
(bukan "API key", karena FCM memakai service account). Urutan
capability di halaman Providers ditambah `push_notifications`
terakhir (`useProviders.ts`).

Batas yang disadari: kartu form provider masih generik
(model/voice/cost-per-minute/budget) untuk semua capability
termasuk push; slice ini hanya label + status sesuai rencana 63.
Menyesuaikan form push (mis. menyembunyikan voice/cost) perlu
keputusan/ slice sendiri agar tidak mengarang semantik konfigurasi
backend yang belum terlihat dari admin.

## Bukti

- `npm test`: 32/32 hijau, termasuk 15 tes baru
  `tests/analyticsModel.test.ts` (terdaftar di script `test`
  package.json): ratio/pct denominator nol, funnel normal/nol/
  historis >100%/nilai rusak, retensi ok/suppressed/empty, event
  share, daily urut/duplikat/gap/tanggal rusak, push label/share,
  isAnalyticsEmpty, label+status provider push.
- `npm run typecheck` dan `npm run build` hijau
  (dist JS 304,61 kB / gzip 94,33 kB).
- Screenshot `docs/bmad/screenshots-66/66-analytics-admin.png`
  (folder `screenshots-*/` memang gitignored di repo ini)
  (1440×2400): build produksi dilayani fake API lokal sekali pakai
  di `/tmp` (data seed 30 hari, D30 suppressed) + token palsu di
  sessionStorage, chromium headless. Ini bukti tampilan, bukan data
  produksi; endpoint nyata belum diuji dari halaman ini karena
  backend slice terpisah.

## Batas / belum

- Belum ada bukti terhadap backend nyata (funnel/retensi dari seed
  PostgreSQL adalah bukti slice backend di rencana 63).
- Rentang hanya 7/30/90; tidak ada ekspor analitik, tidak ada
  perbandingan periode, tidak ada drill-down (sengaja, privasi).
- Form provider push masih generik (di atas).
- Belum commit/push/deploy; InstaBox tidak disentuh.
