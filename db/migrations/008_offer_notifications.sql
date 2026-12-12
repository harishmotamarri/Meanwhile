CREATE OR REPLACE FUNCTION notify_new_offer()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO notifications (user_id, kind, title, body, created_at)
  VALUES (
    NEW.user_id,
    'slot_offer',
    'An earlier session slot opened up',
    'You have a temporary hold on an open slot matching your availability.',
    NEW.offered_at
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS offers_notify_new ON offers;
CREATE TRIGGER offers_notify_new
  AFTER INSERT ON offers
  FOR EACH ROW
  WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION notify_new_offer();

CREATE OR REPLACE FUNCTION notify_accepted_offer()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'pending' AND NEW.status = 'accepted' THEN
    INSERT INTO notifications (user_id, kind, title, body, created_at)
    SELECT
      NEW.user_id,
      'slot_booked',
      'Session confirmed',
      'Your session with ' || s.counsellor_label || ' is confirmed.',
      COALESCE(NEW.responded_at, NOW())
    FROM slots s
    WHERE s.id = NEW.slot_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS offers_notify_accepted ON offers;
CREATE TRIGGER offers_notify_accepted
  AFTER UPDATE OF status ON offers
  FOR EACH ROW
  WHEN (NEW.status = 'accepted')
  EXECUTE FUNCTION notify_accepted_offer();
