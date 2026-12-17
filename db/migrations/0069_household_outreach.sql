-- Apply after 0067. Independent of the deferred 0068 privilege change.
begin;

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

  -- The field RPC authenticates the rep on the CRM server and verifies ownership under lock.
  IF (auth.uid() IS NULL OR NEW.actor_id IS DISTINCT FROM auth.uid()) AND NOT (
    auth.role() IS NOT DISTINCT FROM 'service_role' AND NEW.actor_id IS NOT NULL AND (
      (NEW.event_type='visit_logged' AND coalesce(NEW.metadata ? 'door_action',false))
      OR coalesce(current_setting('crm.outreach_actor',true),'') = NEW.actor_id::text
    )
  ) THEN
    RAISE EXCEPTION 'Contact activity actor must be the authenticated user';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.org_id = NEW.org_id AND m.user_id = NEW.actor_id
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

-- Identify reminders by the matching system event, never by title alone.
-- Both rows use the same transaction timestamp, including on legacy records.
create or replace function public.crm_sync_followup(p_org uuid,p_lead uuid,p_due date)
returns boolean language plpgsql security definer set search_path='' as $$
declare reminder uuid; kept boolean := false;
begin
  for reminder in
    select t.id from public.lead_tasks t
    where t.org_id=p_org and t.lead_id=p_lead and t.status='open'
      and t.title='Household follow-up' and exists (
        select 1 from public.lead_activities a where a.org_id=p_org and a.lead_id=p_lead
          and a.event_type='outreach_updated' and a.metadata->>'status'='follow_up'
          and a.created_at=t.created_at and a.actor_id=t.created_by)
    order by t.created_at desc,t.id for update
  loop
    if p_due is not null and not kept then
      update public.lead_tasks set due_date=p_due where id=reminder and due_date<>p_due;
      kept := true;
    else
      update public.lead_tasks set status='done',completed_at=now() where id=reminder;
    end if;
  end loop;
  return kept;
end $$;
revoke all on function public.crm_sync_followup(uuid,uuid,date) from public,anon,authenticated,service_role;

-- Shared by online contacts and the existing offline visit replay.
create or replace function public.crm_update_outreach(p_org uuid,p_lead uuid,p_actor uuid,p_status text,p_note text,p_followup timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare prior text; recipient uuid; due date := (p_followup at time zone 'UTC')::date;
begin
  select outreach_status,assigned_to into prior,recipient from public.leads
    where org_id=p_org and id=p_lead and deleted_at is null and is_prelead and status<>'lost' for update;
  if not found then raise exception 'Household unavailable'; end if;
  if (p_status='follow_up') <> (due is not null) then raise exception 'Invalid follow-up date'; end if;
  if due is not null and recipient is null then raise exception 'Assign an owner first'; end if;
  update public.leads set outreach_status=p_status where org_id=p_org and id=p_lead;
  insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
    values(p_org,p_lead,p_actor,'outreach_updated','Outreach status updated',
      jsonb_build_object('previous_status',prior,'status',p_status,'note',p_note,'followup',due));
  if due is null then
    perform public.crm_sync_followup(p_org,p_lead,null);
  elsif not public.crm_sync_followup(p_org,p_lead,due) then
    insert into public.lead_tasks(org_id,lead_id,title,due_date,assigned_to,assignee_ids,created_by,status)
      values(p_org,p_lead,'Household follow-up',due,recipient,array[recipient],p_actor,'open');
  end if;
end $$;

create or replace function public.crm_finish_followup() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.crm_sync_followup(new.org_id,new.id,null);
  return new;
end $$;
drop trigger if exists crm_finish_followup on public.leads;
create trigger crm_finish_followup after update of is_prelead on public.leads
  for each row when (old.is_prelead and not new.is_prelead) execute function public.crm_finish_followup();

create or replace function public.crm_save_outreach(p_org uuid,p_lead uuid,p_actor uuid,
  p_expected text,p_status text,p_note text,p_followup timestamptz,p_contact jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare actor_role text; current_status text; recipient uuid;
  prior_actor text := coalesce(current_setting('crm.outreach_actor',true),'');
begin
  select m.role::text into actor_role from public.organization_members m
    join public.organizations o on o.id=m.org_id and o.status='active'
    where m.org_id=p_org and m.user_id=p_actor and m.joined_at is not null for share of m;
  if not found then raise exception 'Household unavailable'; end if;
  select outreach_status,assigned_to into current_status,recipient from public.leads
    where org_id=p_org and id=p_lead and deleted_at is null and is_prelead and status<>'lost' for update;
  if not found or current_status is distinct from p_expected
    or (actor_role<>'admin' and recipient is distinct from p_actor) then
    raise exception 'Household changed';
  end if;
  if p_followup is not null and (p_followup at time zone 'UTC')::date <
      (statement_timestamp() at time zone 'America/New_York')::date then
    raise exception 'Past follow-up date';
  end if;
  if p_contact is not null then
    if (p_contact->>'type') not in ('call','text','visit') then raise exception 'Invalid contact'; end if;
    perform set_config('crm.outreach_actor',p_actor::text,true);
    insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
      values(p_org,p_lead,p_actor,(p_contact->>'type')||'_logged',p_contact->>'description',
        (p_contact-'description')||jsonb_build_object('note',p_note));
    perform set_config('crm.outreach_actor',prior_actor,true);
  end if;
  perform public.crm_update_outreach(p_org,p_lead,p_actor,p_status,
    case when p_contact is null then p_note else '' end,p_followup);
end $$;
revoke all on function public.crm_save_outreach(uuid,uuid,uuid,text,text,text,timestamptz,jsonb)
  from public,anon,authenticated;
grant execute on function public.crm_save_outreach(uuid,uuid,uuid,text,text,text,timestamptz,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
