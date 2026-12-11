-- 005_adviser_workflow.sql
-- Extends Meanwhile for Wellbeing Adviser (x_mw.adviser) workflow, waitlist approval gate,
-- deduplicated critical safety alerts, clarification requests, and adviser tasks.

-- 1. Extend request_shares for clarification workflow & unanswered dept tracking
ALTER TABLE request_shares
  DROP CONSTRAINT IF EXISTS request_shares_status_check;

ALTER TABLE request_shares
  ADD CONSTRAINT request_shares_status_check
  CHECK (status IN (
    'pending_approval',
    'approved',
    'withheld',
    'sent',
    'declined',
    'escalated',
    'signposted',
    'clarification_requested'
  ));

ALTER TABLE request_shares
  ADD COLUMN IF NOT EXISTS clarification_note TEXT,
  ADD COLUMN IF NOT EXISTS clarification_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_dept_update_at TIMESTAMPTZ;

-- 2. Extend requests status constraint
ALTER TABLE requests
  DROP CONSTRAINT IF EXISTS requests_status_check;

ALTER TABLE requests
  ADD CONSTRAINT requests_status_check
  CHECK (status IN (
    'draft',
    'pending_consent',
    'partially_approved',
    'approved',
    'clarification_requested',
    'withdrawn',
    'urgent_triggered'
  ));

-- 3. Extend waitlist_entries status constraint for adviser approval gate
ALTER TABLE waitlist_entries
  DROP CONSTRAINT IF EXISTS waitlist_entries_status_check;

ALTER TABLE waitlist_entries
  ADD CONSTRAINT waitlist_entries_status_check
  CHECK (status IN ('awaiting_approval', 'waiting', 'offered', 'booked', 'withdrawn'));

ALTER TABLE waitlist_entries
  ADD COLUMN IF NOT EXISTS adviser_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS adviser_approved_by TEXT,
  ADD COLUMN IF NOT EXISTS last_checkin_mood TEXT CHECK (last_checkin_mood IN ('better', 'same', 'worse'));

DROP INDEX IF EXISTS idx_waitlist_rescue_order;
CREATE INDEX IF NOT EXISTS idx_waitlist_rescue_order
  ON waitlist_entries (tier ASC, joined_at ASC)
  WHERE status = 'waiting';

-- 4. Adviser operational tasks table (mirrors ServiceNow u_mw_task)
CREATE TABLE IF NOT EXISTS adviser_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger_key TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL CHECK (category IN ('waitlist_review', 'worse_checkin', 'critical_alert', 'dept_followup')),
  priority TEXT NOT NULL DEFAULT 'standard' CHECK (priority IN ('critical_p1', 'high', 'standard')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'awaiting_clarification', 'resolved')),
  student_ref TEXT NOT NULL,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  request_id UUID REFERENCES requests(id) ON DELETE CASCADE,
  share_id UUID REFERENCES request_shares(id) ON DELETE CASCADE,
  sn_task_id TEXT,
  title TEXT NOT NULL,
  approved_context TEXT NOT NULL DEFAULT '',
  internal_notes TEXT NOT NULL DEFAULT '',
  assigned_adviser_ref TEXT,
  sla_due_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_adviser_tasks_queue
  ON adviser_tasks (status, priority, sla_due_at, created_at);

-- 5. Seed institutional Wellbeing Adviser staff account (x_mw.adviser)
INSERT INTO users (id, student_ref, display_name, email, role, is_minor) VALUES
  ('10000000-0000-0000-0000-000000000099', 'ADV-MEERA-S', 'Meera Sharma (Adviser)', 'adviser.wellbeing@university.edu', 'adviser', FALSE)
ON CONFLICT (id) DO NOTHING;

-- 6. RLS policies for adviser role (never exposing withheld shares or private checkin notes)
ALTER TABLE adviser_tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY adviser_tasks_role_all ON adviser_tasks
  FOR ALL USING (
    EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role = 'adviser')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role = 'adviser')
  );

CREATE POLICY request_shares_adviser_select ON request_shares
  FOR SELECT USING (
    status <> 'withheld'
    AND EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role = 'adviser')
  );

CREATE POLICY waitlist_adviser_select ON waitlist_entries
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role = 'adviser')
  );
