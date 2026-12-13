-- AI Support Assistant: adviser-configurable threshold, pathway routing, and chat persistence
CREATE TABLE IF NOT EXISTS ai_support_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  threshold INTEGER NOT NULL DEFAULT 50 CHECK (threshold >= 1 AND threshold <= 100),
  updated_by_ref TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  history_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

ALTER TABLE requests
  ADD COLUMN IF NOT EXISTS selected_pathway TEXT,
  ADD COLUMN IF NOT EXISTS recommended_pathway TEXT,
  ADD COLUMN IF NOT EXISTS pathway_threshold_used INTEGER;

CREATE TABLE IF NOT EXISTS ai_support_conversations (
  id UUID PRIMARY KEY,
  request_id UUID NOT NULL,
  user_id UUID NOT NULL,
  selected_pathway TEXT NOT NULL,
  threshold_used INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  human_escalated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_support_messages (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES ai_support_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('student', 'assistant')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
