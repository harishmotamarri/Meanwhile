CREATE OR REPLACE FUNCTION withdraw_waitlist(
  p_user_id UUID,
  p_reason TEXT,
  p_now TIMESTAMPTZ,
  p_ttl_seconds INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entry waitlist_entries;
  v_offer offers;
BEGIN
  UPDATE waitlist_entries
     SET status = 'withdrawn',
         withdrawn_at = p_now,
         withdrawal_reason = p_reason
   WHERE user_id = p_user_id
   RETURNING * INTO v_entry;

  FOR v_offer IN
    SELECT * FROM offers
     WHERE user_id = p_user_id AND status = 'pending'
     FOR UPDATE
  LOOP
    PERFORM decline_or_expire_offer(v_offer.id, 'declined', p_now, p_ttl_seconds);
  END LOOP;

  PERFORM append_audit(
    p_user_id::text,
    'waitlist.withdrawn',
    'user',
    p_user_id::text,
    jsonb_build_object('has_reason', COALESCE(p_reason <> '', FALSE)),
    p_now
  );

  RETURN jsonb_build_object(
    'withdrawn', TRUE,
    'withdrawn_at', p_now,
    'waitlist_entry_id', v_entry.id
  );
END;
$$;
