-- Adviser-managed schedules and support directory records.
-- Server API uses the Supabase service role only after its adviser JWT guard.
ALTER TABLE slots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS slots_authenticated_read ON slots;
CREATE POLICY slots_authenticated_read ON slots
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS slots_adviser_manage ON slots;
CREATE POLICY slots_adviser_manage ON slots
  FOR ALL USING (
    EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role = 'adviser')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role = 'adviser')
  );

DROP POLICY IF EXISTS support_items_adviser_manage ON support_items;
CREATE POLICY support_items_adviser_manage ON support_items
  FOR ALL USING (
    EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role = 'adviser')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role = 'adviser')
  );
