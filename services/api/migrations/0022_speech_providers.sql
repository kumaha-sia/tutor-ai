-- +goose Up
-- Adapter OpenAI/Azure/Cartesia: ai_usage_events kinds for
-- pronunciation assessment and TTS material (budget reservation +
-- daily quota claim, same pattern as text tutor).
ALTER TABLE ai_usage_events DROP CONSTRAINT IF EXISTS ai_usage_events_kind_check;
ALTER TABLE ai_usage_events ADD CONSTRAINT ai_usage_events_kind_check
  CHECK (kind IN ('text_message','writing_feedback','pronunciation_assessment','tts_material'));

-- +goose Down
ALTER TABLE ai_usage_events DROP CONSTRAINT IF EXISTS ai_usage_events_kind_check;
ALTER TABLE ai_usage_events ADD CONSTRAINT ai_usage_events_kind_check
  CHECK (kind IN ('text_message','writing_feedback'));
