-- 003_rls.sql
-- Row-Level Security & Append-Only Audit Enforcement

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE request_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE waitlist_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE availability_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE briefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY users_self_select ON users
  FOR SELECT USING (auth.uid() = id);

CREATE POLICY requests_owner_all ON requests
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY request_shares_owner_select ON request_shares
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY request_shares_owner_update ON request_shares
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY waitlist_owner_select ON waitlist_entries
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY availability_owner_all ON availability_blocks
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY offers_owner_select ON offers
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY checkins_owner_all ON checkins
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY briefs_owner_select ON briefs
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY briefs_owner_update ON briefs
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY notifications_owner_all ON notifications
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY support_items_read_all ON support_items
  FOR SELECT USING (TRUE);

-- Append-only audit_log: INSERT/SELECT only for API service role; UPDATE/DELETE revoked.
REVOKE UPDATE, DELETE ON audit_log FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON audit_log FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON audit_log FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE UPDATE, DELETE ON audit_log FROM service_role;
    GRANT SELECT, INSERT ON audit_log TO service_role;
  END IF;
END $$;
