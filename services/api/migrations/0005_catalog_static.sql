-- +goose Up
-- Gelombang 1 (docs/bmad/20 §4): katalog statis server berversi —
-- milestones, FAQ, legal, frasa pronunciation. Konten seed starter
-- (dari seed demo mobile, jawaban FAQ disesuaikan fakta); legal
-- berstatus draft sampai teks produksi disetujui.
CREATE TABLE milestones (
  slug text PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT '',
  target int NOT NULL CHECK (target > 0),
  metric text NOT NULL CHECK (metric IN ('xp','lessons','streak','conversations','words')),
  sort_order int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived'))
);
CREATE TABLE user_milestones (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  milestone_slug text NOT NULL REFERENCES milestones(slug) ON DELETE CASCADE,
  achieved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, milestone_slug)
);
CREATE TABLE faqs (
  slug text PRIMARY KEY,
  category text NOT NULL DEFAULT '',
  question text NOT NULL,
  answer text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived'))
);
CREATE TABLE legal_documents (
  doc text PRIMARY KEY CHECK (doc IN ('terms','privacy')),
  version text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pronunciation_phrases (
  slug text PRIMARY KEY,
  phrase text NOT NULL,
  focus text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'A2',
  sort_order int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived'))
);
INSERT INTO milestones(slug,title,description,icon,target,metric,sort_order) VALUES
('m-xp-500','500 XP','Earn 500 total XP.','flash-outline',500,'xp',1),
('m-xp-1000','1,000 XP','Earn 1,000 total XP.','trophy-outline',1000,'xp',2),
('m-lessons-5','Five lessons','Complete five lessons.','book-outline',5,'lessons',3),
('m-streak-7','Seven-day streak','Learn seven days in a row.','flame-outline',7,'streak',4),
('m-streak-14','Fourteen-day streak','Learn fourteen days in a row.','flame',14,'streak',5),
('m-words-10','Word collector','Save ten vocabulary words.','bookmark-outline',10,'words',6),
('m-conv-5','Conversation starter','Finish five tutor conversations.','chatbubbles-outline',5,'conversations',7)
ON CONFLICT (slug) DO NOTHING;
INSERT INTO faqs(slug,category,question,answer,sort_order) VALUES
('f1','Learning','How is my level estimated?','From placement answers, lesson results, and tutor practice. It is a learning estimate, not an official CEFR certificate.',1),
('f2','Learning','Can I change my goal or daily target?','Yes. Open Profile → Learning preferences. Changes apply to your path immediately.',2),
('f3','Voice','When is the microphone active?','Only during a voice session you start, with a visible indicator. You can always choose text practice instead.',3),
('f4','Voice','Are my recordings kept?','Audio is streamed to the AI provider during the session and is not stored by LERIVO. The conversation transcript is stored with your account until you delete your account or export/delete your data.',4),
('f5','Subscription','How do I cancel Pro?','Profile → Subscription → Cancel. You keep Pro until the end of the current period; there is no automatic renewal charge while checkout is not yet available.',5),
('f6','Subscription','What happens when I reach my tutor minutes?','Text lessons and reviews stay available. Tutor minutes reset on the date shown in Usage.',6),
('f7','Account','How do I export or delete my data?','Profile → Privacy and data lets you download a JSON export of your data and permanently delete your account with your password.',7)
ON CONFLICT (slug) DO NOTHING;
INSERT INTO legal_documents(doc,version,title,body) VALUES
('terms','0.1-draft','Terms of Service (draft)',
 'DRAFT — belum final. Teks ini adalah draf versi 0.1 yang menunggu persetujuan sebelum rilis produksi.' || chr(10) || chr(10) ||
 'LERIVO adalah aplikasi belajar bahasa Inggris dengan tutor AI. Dengan membuat akun kamu setuju memakai layanan untuk belajar pribadi, menjaga kata sandi, dan tidak menyalahgunakan kuota tutor. Level CEFR yang ditampilkan adalah estimasi belajar, bukan sertifikat resmi. Paket berbayar saat ini hanya diberikan manual oleh operator; checkout pembayaran belum tersedia, jadi tidak ada tagihan otomatis. Layanan disediakan apa adanya selama masa beta; fitur dapat berubah.'),
('privacy','0.1-draft','Privacy Policy (draft)',
 'DRAFT — belum final. Teks ini adalah draf versi 0.1 yang menunggu persetujuan sebelum rilis produksi.' || chr(10) || chr(10) ||
 'Kami menyimpan data akun (nama, email, kata sandi ter-hash), jawaban onboarding, progres belajar, transkrip sesi voice dan percakapan teks tutor, serta catatan kuota. Audio sesi voice dikirim langsung ke provider AI untuk diproses dan tidak disimpan. Teks percakapan tutor dan writing dikirim ke provider AI hanya setelah kamu memberi consent pemrosesan AI. Kamu bisa mengunduh ekspor JSON datamu dan menghapus akun secara permanen dari Profile → Privacy and data.')
ON CONFLICT (doc) DO NOTHING;
INSERT INTO pronunciation_phrases(slug,phrase,focus,level,sort_order) VALUES
('p1','Could I have a coffee, please?','Polite request intonation','A2',1),
('p2','I would like to schedule a meeting.','Word stress: SCHE-dule, MEE-ting','A2',2),
('p3','Although it rained, we enjoyed the trip.','Linking: although_it','B1',3),
('p4','Thank you very much for your help.','th sound in thank','A2',4)
ON CONFLICT (slug) DO NOTHING;
-- +goose Down
DROP TABLE IF EXISTS pronunciation_phrases, legal_documents, faqs,
  user_milestones, milestones CASCADE;
