-- +goose Up
-- QA32 T1: abandon/expire sebelum submit tidak mengunci retake;
-- cooldown 14 hari hanya sesudah hasil tersubmit. Teks policy
-- menyatakan itu eksplisit, dan attempt abandoned lama tidak lagi
-- dihitung cooldown oleh query baru (submitted saja).
UPDATE assessment_types SET
  retake_policy='After you submit, you can retake after 14 days. Abandoning before you submit does not lock you out — you can start again right away.'
  WHERE slug='placement';
-- +goose Down
UPDATE assessment_types SET retake_policy='You can retake after 14 days.' WHERE slug='placement';
