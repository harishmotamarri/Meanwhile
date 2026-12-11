-- 002_triggers_rpcs.sql
-- Immutability triggers, SHA-256 hash-chained append-only audit log, and atomic slot rescue RPCs.

CREATE OR REPLACE FUNCTION fn_prevent_approved_text_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.approved_at IS NOT NULL AND NEW.approved_text IS DISTINCT FROM OLD.approved_text THEN
    RAISE EXCEPTION 'approved_text_immutable: cannot alter approved text once consent is recorded';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_request_shares_immutable ON request_shares;
CREATE TRIGGER trg_request_shares_immutable
  BEFORE UPDATE ON request_shares
  FOR EACH ROW
  EXECUTE FUNCTION fn_prevent_approved_text_mutation();

DROP TRIGGER IF EXISTS trg_briefs_immutable ON briefs;
CREATE TRIGGER trg_briefs_immutable
  BEFORE UPDATE ON briefs
  FOR EACH ROW
  EXECUTE FUNCTION fn_prevent_approved_text_mutation();

CREATE OR REPLACE FUNCTION fn_audit_no_mutate()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_log_append_only: UPDATE and DELETE are prohibited on audit_log';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_no_update ON audit_log;
CREATE TRIGGER trg_audit_no_update
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW
  EXECUTE FUNCTION fn_audit_no_mutate();

CREATE OR REPLACE FUNCTION fn_audit_hash_chain()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_prev_seq BIGINT;
  v_prev_hash TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(7281901);

  SELECT seq, row_hash
    INTO v_prev_seq, v_prev_hash
    FROM audit_log
   ORDER BY seq DESC
   LIMIT 1;

  NEW.seq := COALESCE(v_prev_seq, 0) + 1;
  NEW.prev_hash := COALESCE(v_prev_hash, 'GENESIS');
  NEW.row_hash := encode(
    digest(
      NEW.prev_hash || '|' ||
      NEW.seq::text || '|' ||
      to_char(NEW.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' ||
      NEW.actor_ref || '|' ||
      NEW.action || '|' ||
      NEW.entity_type || '|' ||
      NEW.entity_id || '|' ||
      NEW.metadata_json::text,
      'sha256'
    ),
    'hex'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_hash_chain ON audit_log;
CREATE TRIGGER trg_audit_hash_chain
  BEFORE INSERT ON audit_log
  FOR EACH ROW
  EXECUTE FUNCTION fn_audit_hash_chain();

CREATE OR REPLACE FUNCTION append_audit(
  p_actor_ref TEXT,
  p_action TEXT,
  p_entity_type TEXT,
  p_entity_id TEXT,
  p_metadata JSONB,
  p_occurred_at TIMESTAMPTZ
)
RETURNS audit_log
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_row audit_log;
BEGIN
  INSERT INTO audit_log (seq, occurred_at, actor_ref, action, entity_type, entity_id, metadata_json, prev_hash, row_hash)
  VALUES (0, p_occurred_at, p_actor_ref, p_action, p_entity_type, p_entity_id, COALESCE(p_metadata, '{}'::jsonb), '', '')
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION allocate_initial_slot(
  p_user_id UUID,
  p_now TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_slot slots;
BEGIN
  SELECT s.*
    INTO v_slot
    FROM slots s
    JOIN availability_blocks ab
      ON ab.user_id = p_user_id
     AND ab.day_of_week = s.day_of_week
     AND ab.block_code = s.block_code
     AND ab.available = TRUE
   WHERE s.status = 'open'
     AND s.starts_at > p_now
   ORDER BY s.starts_at ASC
   LIMIT 1
   FOR UPDATE OF s SKIP LOCKED;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allocated', FALSE);
  END IF;

  UPDATE slots
     SET status = 'booked',
         booked_by_user_id = p_user_id
   WHERE id = v_slot.id;

  UPDATE waitlist_entries
     SET status = 'booked'
   WHERE user_id = p_user_id;

  PERFORM append_audit(
    p_user_id::text,
    'slot.allocated_initial',
    'slot',
    v_slot.id::text,
    jsonb_build_object('day_of_week', v_slot.day_of_week, 'block_code', v_slot.block_code),
    p_now
  );

  RETURN jsonb_build_object('allocated', TRUE, 'slot_id', v_slot.id);
END;
$$;

CREATE OR REPLACE FUNCTION create_offer(
  p_slot_id UUID,
  p_now TIMESTAMPTZ,
  p_ttl_seconds INTEGER,
  p_cascade_depth SMALLINT DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_slot slots;
  v_candidate waitlist_entries;
  v_offer offers;
BEGIN
  IF p_cascade_depth > 3 THEN
    UPDATE slots SET status = 'open', held_by_user_id = NULL WHERE id = p_slot_id;
    RETURN jsonb_build_object('created', FALSE, 'reason', 'cascade_exhausted');
  END IF;

  SELECT * INTO v_slot
    FROM slots
   WHERE id = p_slot_id
     AND status IN ('open', 'released', 'held')
   FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('created', FALSE, 'reason', 'slot_unavailable');
  END IF;

  SELECT we.*
    INTO v_candidate
    FROM waitlist_entries we
    JOIN availability_blocks ab
      ON ab.user_id = we.user_id
     AND ab.day_of_week = v_slot.day_of_week
     AND ab.block_code = v_slot.block_code
     AND ab.available = TRUE
   WHERE we.status = 'waiting'
     AND NOT EXISTS (
       SELECT 1 FROM offers o
        WHERE o.slot_id = p_slot_id AND o.user_id = we.user_id
     )
     AND NOT EXISTS (
       SELECT 1 FROM offers op
        WHERE op.user_id = we.user_id AND op.status = 'pending'
     )
   ORDER BY
     (CASE WHEN we.worse_flag OR we.adviser_priority = 'high' THEN 1 ELSE 2 END) ASC,
     we.joined_at ASC
   LIMIT 1
   FOR UPDATE OF we SKIP LOCKED;

  IF NOT FOUND THEN
    UPDATE slots SET status = 'open', held_by_user_id = NULL WHERE id = p_slot_id;
    RETURN jsonb_build_object('created', FALSE, 'reason', 'no_matching_student');
  END IF;

  INSERT INTO offers (slot_id, user_id, waitlist_entry_id, cascade_depth, status, offered_at, expires_at)
  VALUES (
    p_slot_id,
    v_candidate.user_id,
    v_candidate.id,
    p_cascade_depth,
    'pending',
    p_now,
    p_now + make_interval(secs => p_ttl_seconds)
  )
  RETURNING * INTO v_offer;

  UPDATE slots
     SET status = 'held',
         held_by_user_id = v_candidate.user_id
   WHERE id = p_slot_id;

  UPDATE waitlist_entries
     SET status = 'offered'
   WHERE id = v_candidate.id;

  PERFORM append_audit(
    'system:scheduler',
    'offer.created',
    'offer',
    v_offer.id::text,
    jsonb_build_object('slot_id', p_slot_id, 'cascade_depth', p_cascade_depth, 'tier', CASE WHEN v_candidate.worse_flag OR v_candidate.adviser_priority = 'high' THEN 1 ELSE 2 END),
    p_now
  );

  RETURN jsonb_build_object(
    'created', TRUE,
    'offer_id', v_offer.id,
    'user_id', v_candidate.user_id,
    'cascade_depth', p_cascade_depth
  );
END;
$$;

CREATE OR REPLACE FUNCTION accept_offer(
  p_offer_id UUID,
  p_user_id UUID,
  p_now TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer offers;
BEGIN
  SELECT * INTO v_offer
    FROM offers
   WHERE id = p_offer_id
     AND user_id = p_user_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'offer_not_found');
  END IF;

  IF v_offer.status <> 'pending' OR v_offer.expires_at <= p_now THEN
    IF v_offer.status = 'pending' AND v_offer.expires_at <= p_now THEN
      UPDATE offers SET status = 'expired', responded_at = p_now WHERE id = v_offer.id;
    END IF;
    RETURN jsonb_build_object('ok', FALSE, 'error', 'offer_expired');
  END IF;

  UPDATE offers
     SET status = 'accepted',
         responded_at = p_now
   WHERE id = v_offer.id;

  UPDATE slots
     SET status = 'booked',
         held_by_user_id = NULL,
         booked_by_user_id = p_user_id
   WHERE id = v_offer.slot_id;

  UPDATE waitlist_entries
     SET status = 'booked'
   WHERE id = v_offer.waitlist_entry_id;

  PERFORM append_audit(
    p_user_id::text,
    'offer.accepted',
    'offer',
    v_offer.id::text,
    jsonb_build_object('slot_id', v_offer.slot_id),
    p_now
  );

  RETURN jsonb_build_object('ok', TRUE, 'offer_id', v_offer.id, 'slot_id', v_offer.slot_id);
END;
$$;

CREATE OR REPLACE FUNCTION decline_or_expire_offer(
  p_offer_id UUID,
  p_action TEXT,
  p_now TIMESTAMPTZ,
  p_ttl_seconds INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer offers;
  v_next_depth SMALLINT;
  v_cascade JSONB;
BEGIN
  IF p_action NOT IN ('declined', 'expired') THEN
    RAISE EXCEPTION 'invalid_action: %', p_action;
  END IF;

  SELECT * INTO v_offer
    FROM offers
   WHERE id = p_offer_id
     AND status = 'pending'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'offer_not_pending');
  END IF;

  UPDATE offers
     SET status = p_action,
         responded_at = p_now
   WHERE id = v_offer.id;

  UPDATE waitlist_entries
     SET status = 'waiting'
   WHERE id = v_offer.waitlist_entry_id
     AND status = 'offered';

  PERFORM append_audit(
    'system:scheduler',
    'offer.' || p_action,
    'offer',
    v_offer.id::text,
    jsonb_build_object('slot_id', v_offer.slot_id, 'cascade_depth', v_offer.cascade_depth),
    p_now
  );

  v_next_depth := v_offer.cascade_depth + 1;
  v_cascade := create_offer(v_offer.slot_id, p_now, p_ttl_seconds, v_next_depth);

  RETURN jsonb_build_object('ok', TRUE, 'action', p_action, 'cascade', v_cascade);
END;
$$;
