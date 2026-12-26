-- +goose Up
-- Doc 75 (review kacamata pengguna 72, P0-3 + P1-7): legal/FAQ seed
-- diselaraskan dengan kenyataan checkout Midtrans yang sudah hidup
-- (doc 57) — sebelumnya legal draft 0.1 dan FAQ pembatalan menyatakan
-- checkout belum tersedia dan paket hanya diberikan manual operator,
-- bertentangan dengan layar Paket yang menjual Premium Rp49.000.
-- Semua pernyataan di bawah idempoten dan hanya mengganti nilai seed
-- lama yang dikenal: DB lama yang legal/FAQ-nya sudah diubah operator
-- tidak ditimpa, dan menjalankan ulang migrasi ini tidak mengubah
-- apa pun. Harga/kuota/trial tidak berubah.
--
-- Legal naik ke versi 0.2. Catatan jujur di baris pertama dipertahankan:
-- teks final tetap menunggu persetujuan sebelum rilis produksi
-- (keputusan legal Juragan, bukan diubah migrasi ini).
UPDATE legal_documents SET
  version='0.2',
  title='Terms of Service',
  body='Versi 0.2 — diperbarui 26 Desember 2026. Teks ini masih menunggu persetujuan final sebelum rilis produksi; bila berubah secara material, versi akan naik dan perubahannya diumumkan di aplikasi.' || chr(10) || chr(10) ||
  'LERIVO adalah aplikasi belajar bahasa Inggris dengan tutor AI untuk pengguna berusia 16 tahun atau lebih. Dengan membuat akun kamu setuju memakai layanan untuk belajar pribadi, menjaga kata sandi, dan tidak menyalahgunakan kuota tutor. Level CEFR yang ditampilkan adalah estimasi belajar, bukan sertifikat resmi.' || chr(10) || chr(10) ||
  'Paket Premium Bulanan berharga Rp49.000 untuk satu bulan dan Premium Tahunan Rp399.000 untuk satu tahun. Bila checkout sudah dikonfigurasi operator, pembayaran dilakukan lewat halaman aman Midtrans (QRIS, e-wallet, virtual account, atau kartu) dan Premium aktif otomatis setelah pembayaran terkonfirmasi terverifikasi ke LERIVO. Bila checkout belum dikonfigurasi, aplikasi menyatakannya apa adanya dan tidak ada pembayaran yang diambil. Operator juga dapat memberikan Premium secara manual untuk dukungan atau promosi. Premium tidak diperpanjang otomatis: tidak ada tagihan perpanjangan diam-diam, dan membatalkan langganan membuat Premium tetap aktif sampai akhir periode yang sudah dibayar. Permintaan refund diajukan lewat Bantuan di aplikasi dan statusnya tercatat.' || chr(10) || chr(10) ||
  'Layanan disediakan apa adanya selama masa pengembangan; fitur dapat berubah. Batas kuota yang ditampilkan di aplikasi adalah batas nyata yang berlaku untuk paketmu.',
  updated_at=now()
  WHERE doc='terms' AND version='0.1-draft';
UPDATE legal_documents SET
  version='0.2',
  title='Privacy Policy',
  body='Versi 0.2 — diperbarui 26 Desember 2026. Teks ini masih menunggu persetujuan final sebelum rilis produksi; bila berubah secara material, versi akan naik dan perubahannya diumumkan di aplikasi.' || chr(10) || chr(10) ||
  'Kami menyimpan data akun (nama, email, tanggal lahir untuk memastikan usia 16+, kata sandi ter-hash), jawaban onboarding, progres belajar, transkrip sesi voice dan percakapan teks tutor, serta catatan kuota. Audio sesi voice dikirim langsung ke provider AI untuk diproses dan tidak disimpan. Teks percakapan tutor dan writing dikirim ke provider AI hanya setelah kamu memberi consent pemrosesan AI.' || chr(10) || chr(10) ||
  'Pembayaran Premium diproses oleh Midtrans di halaman checkout mereka. LERIVO menyimpan catatan order (paket, jumlah, status, metode pembayaran, dan waktu) untuk mengaktifkan Premium dan menangani refund; LERIVO tidak menyimpan nomor kartu atau kredensial pembayaranmu.' || chr(10) || chr(10) ||
  'Kamu bisa mengunduh ekspor JSON datamu dan menghapus akun secara permanen dari Profil → Privasi dan data.',
  updated_at=now()
  WHERE doc='privacy' AND version='0.1-draft';

-- FAQ pembatalan: hanya ganti jawaban seed lama yang masih menyebut
-- checkout belum tersedia.
UPDATE faqs SET
  answer='Profile → Subscription → Cancel subscription. You keep Premium until the end of the paid period. Premium does not renew automatically, so there is no surprise renewal charge; buy again when you want another period.'
  WHERE slug='f5' AND answer LIKE '%checkout is not yet available%';

-- FAQ pembayaran baru (idempoten).
INSERT INTO faqs(slug,category,question,answer,sort_order) VALUES
('f8','Subscription','How do I pay for Premium?',
 'Premium Monthly is Rp49.000 for one month. When checkout is configured, Plans opens a secure Midtrans page where you can pay by QRIS, e-wallet, virtual account, or card. Premium activates automatically after Midtrans confirms your payment to LERIVO; if checkout is not configured yet, the app says so and no payment is taken.',
 8)
ON CONFLICT (slug) DO NOTHING;

-- Milestone kemenangan hari pertama (72 P1-7): target 1, tercapai di
-- hari pertama lewat misi pertama atau percakapan tutor pertama.
-- Evaluasi milestone yang sudah ada (activity.go) memberikannya
-- tepat sekali dari aktivitas nyata, termasuk pengguna lama yang
-- sudah melewatinya (diberikan saat evaluasi berikutnya).
INSERT INTO milestones(slug,title,description,icon,target,metric,sort_order) VALUES
('m-first-lesson','First lesson','Complete your first lesson.','flag-outline',1,'lessons',0),
('m-first-conversation','First conversation','Finish your first tutor conversation.','chatbubble-outline',1,'conversations',0)
ON CONFLICT (slug) DO NOTHING;

-- +goose Down
DELETE FROM milestones WHERE slug IN ('m-first-lesson','m-first-conversation');
DELETE FROM faqs WHERE slug='f8'
  AND question='How do I pay for Premium?';
UPDATE faqs SET
  answer='Profile → Subscription → Cancel subscription. You keep Premium until the end of the current period; there is no automatic renewal charge while checkout is not yet available.'
  WHERE slug='f5'
    AND answer='Profile → Subscription → Cancel subscription. You keep Premium until the end of the paid period. Premium does not renew automatically, so there is no surprise renewal charge; buy again when you want another period.';
UPDATE legal_documents SET
  version='0.1-draft',
  title='Terms of Service (draft)',
  body='DRAFT — belum final. Teks ini adalah draf versi 0.1 yang menunggu persetujuan sebelum rilis produksi.' || chr(10) || chr(10) ||
  'LERIVO adalah aplikasi belajar bahasa Inggris dengan tutor AI. Dengan membuat akun kamu setuju memakai layanan untuk belajar pribadi, menjaga kata sandi, dan tidak menyalahgunakan kuota tutor. Level CEFR yang ditampilkan adalah estimasi belajar, bukan sertifikat resmi. Paket berbayar saat ini hanya diberikan manual oleh operator; checkout pembayaran belum tersedia, jadi tidak ada tagihan otomatis. Layanan disediakan apa adanya selama masa beta; fitur dapat berubah.',
  updated_at=now()
  WHERE doc='terms' AND version='0.2';
UPDATE legal_documents SET
  version='0.1-draft',
  title='Privacy Policy (draft)',
  body='DRAFT — belum final. Teks ini adalah draf versi 0.1 yang menunggu persetujuan sebelum rilis produksi.' || chr(10) || chr(10) ||
  'Kami menyimpan data akun (nama, email, kata sandi ter-hash), jawaban onboarding, progres belajar, transkrip sesi voice dan percakapan teks tutor, serta catatan kuota. Audio sesi voice dikirim langsung ke provider AI untuk diproses dan tidak disimpan. Teks percakapan tutor dan writing dikirim ke provider AI hanya setelah kamu memberi consent pemrosesan AI. Kamu bisa mengunduh ekspor JSON datamu dan menghapus akun secara permanen dari Profile → Privacy and data.',
  updated_at=now()
  WHERE doc='privacy' AND version='0.2';
