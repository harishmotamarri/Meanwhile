-- Persist consent routing choices required by the active API workflow.
ALTER TABLE request_shares
  ADD COLUMN IF NOT EXISTS send_to_servicenow BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE adviser_tasks
  ADD COLUMN IF NOT EXISTS sn_record_number TEXT;
