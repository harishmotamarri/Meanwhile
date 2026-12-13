-- Add backward-compatible clarification conversation storage to requests
ALTER TABLE requests
  ADD COLUMN IF NOT EXISTS clarification_json JSONB DEFAULT NULL;
