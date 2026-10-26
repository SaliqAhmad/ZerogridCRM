-- event_type is already text; metadata is already jsonb. No new columns or enum values.
-- Additive safeguard for new contact entries only; other activity types are unchanged.
CREATE OR REPLACE FUNCTION public.validate_quick_contact_activity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  contact_type text;
  contact_outcome text;
  contact_note text;
  happened_at timestamptz;
BEGIN
  IF NEW.event_type NOT IN ('call_logged', 'text_logged', 'visit_logged') THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL OR NEW.actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Contact activity actor must be the authenticated user';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.org_id = NEW.org_id AND m.user_id = auth.uid()
      AND m.role::text IN ('admin', 'sales')
  ) THEN
    RAISE EXCEPTION 'Only admin and sales members can log contact activity';
  END IF;

  -- Hold the lead stable through the insert, including concurrent archiving.
  PERFORM 1 FROM public.leads l
  WHERE l.id = NEW.lead_id AND l.org_id = NEW.org_id AND l.deleted_at IS NULL
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cannot log contact activity on an archived or missing lead';
  END IF;

  contact_type := replace(NEW.event_type, '_logged', '');
  IF jsonb_typeof(NEW.metadata) IS DISTINCT FROM 'object'
    OR NEW.metadata->>'type' IS DISTINCT FROM contact_type THEN
    RAISE EXCEPTION 'Invalid contact activity type';
  END IF;
  contact_outcome := NEW.metadata->>'outcome';
  IF contact_outcome IS NOT NULL AND contact_outcome <> '' AND NOT (
    (contact_type = 'call' AND contact_outcome IN ('Answered', 'No answer', 'Left voicemail')) OR
    (contact_type = 'text' AND contact_outcome IN ('Sent', 'Replied')) OR
    (contact_type = 'visit' AND contact_outcome IN ('Completed', 'No one home'))
  ) THEN
    RAISE EXCEPTION 'Outcome does not match contact activity type';
  END IF;
  IF NEW.metadata ? 'note' AND jsonb_typeof(NEW.metadata->'note') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Contact note must be text';
  END IF;
  contact_note := btrim(coalesce(NEW.metadata->>'note', ''));
  IF char_length(contact_note) > 500 THEN
    RAISE EXCEPTION 'Contact note must be 500 characters or fewer';
  END IF;
  happened_at := coalesce((NEW.metadata->>'occurred_at')::timestamptz, statement_timestamp());
  IF NOT isfinite(happened_at) OR happened_at > statement_timestamp() THEN
    RAISE EXCEPTION 'Contact time cannot be in the future';
  END IF;
  NEW.metadata := NEW.metadata || jsonb_build_object('note', contact_note, 'occurred_at', happened_at);
  NEW.created_at := statement_timestamp();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_quick_contact_activity ON public.lead_activities;
CREATE TRIGGER validate_quick_contact_activity
BEFORE INSERT ON public.lead_activities
FOR EACH ROW EXECUTE FUNCTION public.validate_quick_contact_activity();

-- Existing authenticated SELECT/INSERT grants and org-scoped RLS remain intact.
-- No UPDATE or DELETE permission is added for activity history.