-- 001_schema.sql
-- Meanwhile: Postgres 15 / Supabase schema
-- DPDP Act 2023 & non-clinical triage principles: zero risk, score, or diagnosis fields.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_ref TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'adviser', 'demo_admin')),
  is_minor BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  raw_text TEXT NOT NULL CHECK (char_length(raw_text) BETWEEN 20 AND 2000),
  safety_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  needs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending_consent'
    CHECK (status IN ('draft', 'pending_consent', 'partially_approved', 'approved', 'withdrawn', 'urgent_triggered')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS request_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_code TEXT NOT NULL CHECK (recipient_code IN ('wellbeing', 'academic', 'finance', 'accommodation', 'other')),
  category TEXT NOT NULL,
  draft_text TEXT NOT NULL CHECK (char_length(draft_text) <= 500),
  approved_text TEXT CHECK (approved_text IS NULL OR char_length(approved_text) <= 500),
  status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval', 'approved', 'withheld', 'sent', 'declined', 'escalated', 'signposted')),
  sn_sys_id TEXT,
  sn_number TEXT,
  decline_reason TEXT,
  sla_due_at TIMESTAMPTZ,
  escalated_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS waitlist_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'offered', 'booked', 'withdrawn')),
  worse_flag BOOLEAN NOT NULL DEFAULT FALSE,
  worse_flagged_at TIMESTAMPTZ,
  adviser_priority TEXT NOT NULL DEFAULT 'standard' CHECK (adviser_priority IN ('standard', 'high')),
  tier SMALLINT NOT NULL DEFAULT 2 CHECK (tier IN (1, 2)),
  last_checkin_at TIMESTAMPTZ,
  next_checkin_due_at TIMESTAMPTZ,
  reminder_sent_at TIMESTAMPTZ,
  withdrawn_at TIMESTAMPTZ,
  withdrawal_reason TEXT
);

CREATE TABLE IF NOT EXISTS availability_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 5),
  block_code TEXT NOT NULL CHECK (block_code IN ('morning', 'midday', 'afternoon')),
  available BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (user_id, day_of_week, block_code)
);

CREATE TABLE IF NOT EXISTS slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  counsellor_label TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 5),
  block_code TEXT NOT NULL CHECK (block_code IN ('morning', 'midday', 'afternoon')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'held', 'booked', 'released')),
  held_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  booked_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  sn_slot_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id UUID NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  waitlist_entry_id UUID NOT NULL REFERENCES waitlist_entries(id) ON DELETE CASCADE,
  cascade_depth SMALLINT NOT NULL DEFAULT 1 CHECK (cascade_depth BETWEEN 1 AND 3),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
  offered_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  responded_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_offers_one_pending_per_slot
  ON offers (slot_id) WHERE status = 'pending';

CREATE UNIQUE INDEX IF NOT EXISTS uq_offers_one_accepted_per_slot
  ON offers (slot_id) WHERE status = 'accepted';

CREATE UNIQUE INDEX IF NOT EXISTS uq_offers_one_pending_per_user
  ON offers (user_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS checkins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mood TEXT NOT NULL CHECK (mood IN ('same', 'better', 'worse')),
  note_text TEXT CHECK (note_text IS NULL OR char_length(note_text) <= 280),
  safety_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS briefs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot_id UUID NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  draft_text TEXT NOT NULL CHECK (char_length(draft_text) <= 500),
  approved_text TEXT CHECK (approved_text IS NULL OR char_length(approved_text) <= 500),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'withheld', 'sent')),
  approved_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS support_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL CHECK (category IN ('urgent', 'wellbeing', 'academic', 'finance', 'accommodation', 'peer', 'other')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  contact_label TEXT NOT NULL,
  contact_value TEXT NOT NULL,
  is_urgent BOOLEAN NOT NULL DEFAULT FALSE,
  is_placeholder BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sn_sync_cursor (
  id TEXT PRIMARY KEY,
  cursor_token TEXT,
  last_polled_at TIMESTAMPTZ,
  last_status TEXT NOT NULL DEFAULT 'idle',
  error_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS virtual_clock_state (
  id TEXT PRIMARY KEY DEFAULT 'singleton',
  offset_seconds BIGINT NOT NULL DEFAULT 0,
  timer_profile TEXT NOT NULL DEFAULT 'demo' CHECK (timer_profile IN ('demo', 'standard')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  seq BIGINT NOT NULL UNIQUE,
  occurred_at TIMESTAMPTZ NOT NULL,
  actor_ref TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  prev_hash TEXT NOT NULL,
  row_hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_waitlist_rescue_order
  ON waitlist_entries (tier ASC, joined_at ASC)
  WHERE status = 'waiting';

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON notifications (user_id, created_at DESC);
