-- +goose Up
-- Aktivasi (keputusan Juragan 27 Des 2026): trial Premium 7 hari
-- sejak daftar (sekali seumur akun, tanpa kartu/tagihan otomatis),
-- sesudah trial kuota voice gratis 20 menit sekali saja (tanpa
-- refill bulanan), streak freeze Premium 1/bulan otomatis.
-- Legal tetap draf apa adanya (0.3-draft), bukan teks final.

-- Source entitlement baru: 'trial'.
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('auto','manual_grant','app_store','google_play','midtrans','trial'));

-- Streak freeze: satu baris per hari terlewat yang diselamatkan.
-- month_key = bulan lokal hari terlewat (YYYY-MM); cap 1/bulan
-- ditegakkan UNIQUE, bukan hanya handler. daily_activity tidak
-- pernah diisi hari palsu; freeze hanya digabung saat hitung streak.
CREATE TABLE streak_freezes (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  freeze_date date NOT NULL,
  month_key text NOT NULL CHECK (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  entitlement_id uuid NOT NULL REFERENCES entitlements(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, freeze_date),
  UNIQUE (user_id, month_key)
);

-- Event analitik aktivasi (allowlist DB + handler). Event server
-- hanya dicatat bila consent analytics terkini ada (analytics.go).
ALTER TABLE analytics_events DROP CONSTRAINT IF EXISTS analytics_events_event_name_check;
ALTER TABLE analytics_events ADD CONSTRAINT analytics_events_event_name_check
  CHECK (event_name IN (
    'app_opened','onboarding_started','onboarding_completed',
    'lesson_started','lesson_completed','voice_started','voice_completed',
    'paywall_viewed','checkout_started','premium_activated',
    'review_completed','notification_opened',
    'trial_started','trial_ended','streak_freeze_used'));

-- Plan free: 20 menit sekali sesudah trial (bukan 10/bulan).
UPDATE plans SET voice_seconds=1200 WHERE slug='free';
UPDATE plans SET benefits=(
    SELECT jsonb_agg(CASE
      WHEN elem LIKE '%voice tutor minutes per month%'
        THEN to_jsonb('20 voice tutor minutes once after your 7-day Premium trial'::text)
      ELSE to_jsonb(elem) END ORDER BY ord)
    FROM jsonb_array_elements_text(benefits) WITH ORDINALITY AS t(elem, ord))
  WHERE slug='free' AND benefits::text LIKE '%voice tutor minutes per month%';
UPDATE plans SET limits=(
    SELECT jsonb_agg(CASE
      WHEN elem->>'label'='Voice minutes'
        THEN jsonb_set(elem,'{value}','"20 once after trial"')
      ELSE elem END ORDER BY ord)
    FROM jsonb_array_elements(limits) WITH ORDINALITY AS t(elem, ord))
  WHERE slug='free' AND limits::text LIKE '%Voice minutes%';

-- Premium (termasuk tahunan): trial + streak freeze di benefits.
UPDATE plans SET benefits=benefits ||
    '["7-day free Premium trial for new accounts","1 streak freeze per month (automatic)"]'::jsonb
  WHERE slug IN ('premium','premium-annual')
    AND NOT benefits @> '["1 streak freeze per month (automatic)"]'::jsonb;

-- FAQ: jawaban kuota lama (refill bulanan untuk semua) diganti rezim
-- baru; FAQ trial + freeze baru (idempoten).
UPDATE faqs SET
  answer='Lessons, reviews, and saved words stay available. New accounts start with a 7-day Premium trial with 300 voice minutes. After the trial you get 20 voice minutes once — they do not refill monthly. Premium voice minutes refill monthly on the reset date shown in Usage; text and writing limits reset daily.'
  WHERE slug='f6' AND answer LIKE '%Voice minutes refill on the reset date%';
INSERT INTO faqs(slug,category,question,answer,sort_order) VALUES
('f9','Subscription','How does the 7-day Premium trial work?',
 'Every new account gets Premium free for 7 days from sign-up, with the full 300 voice minutes. No card is asked and there is no automatic charge when the trial ends — it simply stops, and you then get 20 voice minutes once. Buying Premium during the trial extends your access from the end of the trial. The trial is once per account and cannot be cancelled because there is nothing to bill.',
 9),
('f10','Learning','What is a streak freeze?',
 'Premium (including the trial) includes 1 streak freeze per calendar month in your timezone. If you miss a day, it is used automatically to keep your streak alive and you get a notification. Free accounts do not get a freeze.',
 10)
ON CONFLICT (slug) DO NOTHING;

-- Legal 0.2 -> 0.3-draft: klausul trial/20 menit/freeze tanpa
-- tagihan otomatis. Tetap berlabel draf; hanya baris versi 0.2
-- yang dikenal yang diubah, teks operator lain tidak ditimpa.
UPDATE legal_documents SET
  version='0.3-draft',
  title='Terms of Service (draft)',
  body=replace(body,
    'Versi 0.2 — diperbarui 26 Desember 2026. Teks ini masih menunggu persetujuan final sebelum rilis produksi;',
    'Versi 0.3-draft — diperbarui 27 Desember 2026. DRAF — belum final. Teks ini masih menunggu persetujuan final sebelum rilis produksi;')
    || chr(10) || chr(10) ||
    'Akun baru mendapat trial Premium 7 hari sejak pendaftaran, sekali per akun, tanpa kartu dan tanpa tagihan otomatis: trial berakhir sendiri dan tidak dapat dibatalkan karena tidak ada yang ditagih. Sesudah trial berakhir kamu mendapat kuota voice gratis 20 menit sekali saja yang tidak terisi ulang bulanan. Premium (termasuk trial) mendapat 1 streak freeze otomatis per bulan kalender menurut zona waktumu bila kamu melewatkan satu hari belajar. Membeli Premium saat trial memperpanjang aksesmu dari akhir masa trial.',
  updated_at=now()
  WHERE doc='terms' AND version='0.2';
UPDATE legal_documents SET
  version='0.3-draft',
  title='Privacy Policy (draft)',
  body=replace(body,
    'Versi 0.2 — diperbarui 26 Desember 2026. Teks ini masih menunggu persetujuan final sebelum rilis produksi;',
    'Versi 0.3-draft — diperbarui 27 Desember 2026. DRAF — belum final. Teks ini masih menunggu persetujuan final sebelum rilis produksi;')
    || chr(10) || chr(10) ||
    'Kami juga menyimpan catatan trial dan entitlement paketmu serta tanggal streak freeze yang terpakai; keduanya termasuk dalam ekspor JSON datamu. Event analitik trial/streak freeze hanya dicatat bila kamu memberi consent analitik.',
  updated_at=now()
  WHERE doc='privacy' AND version='0.2';

-- +goose Down
UPDATE legal_documents SET
  version='0.2',
  title='Privacy Policy',
  body=replace(replace(body,
    chr(10) || chr(10) ||
    'Kami juga menyimpan catatan trial dan entitlement paketmu serta tanggal streak freeze yang terpakai; keduanya termasuk dalam ekspor JSON datamu. Event analitik trial/streak freeze hanya dicatat bila kamu memberi consent analitik.',
    ''),
    'Versi 0.3-draft — diperbarui 27 Desember 2026. DRAF — belum final. Teks ini masih menunggu persetujuan final sebelum rilis produksi;',
    'Versi 0.2 — diperbarui 26 Desember 2026. Teks ini masih menunggu persetujuan final sebelum rilis produksi;'),
  updated_at=now()
  WHERE doc='privacy' AND version='0.3-draft';
UPDATE legal_documents SET
  version='0.2',
  title='Terms of Service',
  body=replace(replace(body,
    chr(10) || chr(10) ||
    'Akun baru mendapat trial Premium 7 hari sejak pendaftaran, sekali per akun, tanpa kartu dan tanpa tagihan otomatis: trial berakhir sendiri dan tidak dapat dibatalkan karena tidak ada yang ditagih. Sesudah trial berakhir kamu mendapat kuota voice gratis 20 menit sekali saja yang tidak terisi ulang bulanan. Premium (termasuk trial) mendapat 1 streak freeze otomatis per bulan kalender menurut zona waktumu bila kamu melewatkan satu hari belajar. Membeli Premium saat trial memperpanjang aksesmu dari akhir masa trial.',
    ''),
    'Versi 0.3-draft — diperbarui 27 Desember 2026. DRAF — belum final. Teks ini masih menunggu persetujuan final sebelum rilis produksi;',
    'Versi 0.2 — diperbarui 26 Desember 2026. Teks ini masih menunggu persetujuan final sebelum rilis produksi;'),
  updated_at=now()
  WHERE doc='terms' AND version='0.3-draft';
DELETE FROM faqs WHERE slug IN ('f9','f10');
UPDATE faqs SET
  answer='Lessons, reviews, and saved words stay available. Voice minutes refill on the reset date shown in Usage and quota; text and writing limits reset daily.'
  WHERE slug='f6'
    AND answer LIKE '%After the trial you get 20 voice minutes once%';
UPDATE plans SET benefits=(
    SELECT jsonb_agg(to_jsonb(elem) ORDER BY ord)
    FROM jsonb_array_elements_text(benefits) WITH ORDINALITY AS t(elem, ord)
    WHERE elem NOT IN ('7-day free Premium trial for new accounts',
                       '1 streak freeze per month (automatic)'))
  WHERE slug IN ('premium','premium-annual')
    AND benefits @> '["1 streak freeze per month (automatic)"]'::jsonb;
UPDATE plans SET limits=(
    SELECT jsonb_agg(CASE
      WHEN elem->>'label'='Voice minutes'
        THEN jsonb_set(elem,'{value}','"10 / month"')
      ELSE elem END ORDER BY ord)
    FROM jsonb_array_elements(limits) WITH ORDINALITY AS t(elem, ord))
  WHERE slug='free' AND limits::text LIKE '%20 once after trial%';
UPDATE plans SET benefits=(
    SELECT jsonb_agg(CASE
      WHEN elem='20 voice tutor minutes once after your 7-day Premium trial'
        THEN to_jsonb('10 voice tutor minutes per month'::text)
      ELSE to_jsonb(elem) END ORDER BY ord)
    FROM jsonb_array_elements_text(benefits) WITH ORDINALITY AS t(elem, ord))
  WHERE slug='free'
    AND benefits @> '["20 voice tutor minutes once after your 7-day Premium trial"]'::jsonb;
UPDATE plans SET voice_seconds=600 WHERE slug='free' AND voice_seconds=1200;
DELETE FROM analytics_events
  WHERE event_name IN ('trial_started','trial_ended','streak_freeze_used');
ALTER TABLE analytics_events DROP CONSTRAINT IF EXISTS analytics_events_event_name_check;
ALTER TABLE analytics_events ADD CONSTRAINT analytics_events_event_name_check
  CHECK (event_name IN (
    'app_opened','onboarding_started','onboarding_completed',
    'lesson_started','lesson_completed','voice_started','voice_completed',
    'paywall_viewed','checkout_started','premium_activated',
    'review_completed','notification_opened'));
DROP TABLE IF EXISTS streak_freezes;
UPDATE entitlements SET source='manual_grant' WHERE source='trial';
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('auto','manual_grant','app_store','google_play','midtrans'));
