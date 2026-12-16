-- Run in Supabase SQL Editor after 0060. No location history is collected.
begin;
create table if not exists public.canvass_blocks (
  org_id uuid not null references public.organizations(id) on delete cascade,
  parcel_key text not null,
  blocked_by uuid not null,
  blocked_at timestamptz not null default now(),
  lifted_by uuid,
  lifted_at timestamptz,
  primary key (org_id, parcel_key)
);
alter table public.canvass_blocks enable row level security;
revoke all on public.canvass_blocks from public,anon,authenticated;

-- Preserve the 0005 contact checks for browser writes.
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
    auth.role() IS NOT DISTINCT FROM 'service_role' AND NEW.event_type='visit_logged'
    AND coalesce(NEW.metadata ? 'door_action',false) AND NEW.actor_id IS NOT NULL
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

-- Check linked assessments as well as direct assignments, including older records.
create or replace function public.crm_knock_blocked(p_org uuid,p_lead uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
   select 1 from public.canvass_blocks b where b.org_id=p_org and b.lifted_at is null
   and b.parcel_key in (
     select property_key from public.leads where org_id=p_org and id=p_lead
     union all select parcel_key from public.property_prospects where org_id=p_org and lead_id=p_lead
     union all select parcel_key from public.estimate_households where org_id=p_org and evaluation_lead_id=p_lead
     union all select parcel_key from public.property_evaluation_intakes where org_id=p_org and (lead_id=p_lead or evaluation_lead_id=p_lead)
   )
 );
$$;
revoke all on function public.crm_knock_blocked(uuid,uuid) from public,anon,authenticated;

-- Applies to legacy contact forms and direct authenticated activity inserts too.
create or replace function public.crm_guard_knock() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.org_id::text||l.property_key,0))
   from public.leads l where l.id=new.lead_id and l.org_id=new.org_id and l.property_key is not null;
 if public.crm_knock_blocked(new.org_id,new.lead_id) then
   raise exception 'Do Not Knock' using errcode='P0001';
 end if;
 return new;
end $$;
revoke all on function public.crm_guard_knock() from public,anon,authenticated;
drop trigger if exists crm_guard_knock on public.lead_activities;
create trigger crm_guard_knock before insert on public.lead_activities
 for each row when (new.event_type='visit_logged') execute function public.crm_guard_knock();

create index if not exists crm_daily_visits on public.lead_activities(org_id,actor_id,created_at)
 where event_type='visit_logged';

create or replace function public.crm_field_summary(p_org uuid,p_actor uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 with visits as (
   select lead_id,metadata from public.lead_activities
   where org_id=p_org and actor_id=p_actor and event_type='visit_logged'
     and created_at >= (date_trunc('day',now() at time zone 'America/New_York') at time zone 'America/New_York')
     and coalesce((metadata->>'occurred_at')::timestamptz,created_at) >=
       (date_trunc('day',now() at time zone 'America/New_York') at time zone 'America/New_York')
 )
 select jsonb_build_object(
   'attempted', coalesce((select jsonb_agg(distinct l.property_key) from public.leads l
     where l.org_id=p_org and l.property_key is not null and l.deleted_at is null and l.is_prelead
       and l.outreach_status='not_contacted' and (l.assigned_to=p_actor or exists(
         select 1 from public.organization_members m where m.org_id=p_org and m.user_id=p_actor and m.role::text='admin' and m.joined_at is not null))
       and exists(select 1 from public.lead_activities a where a.org_id=p_org and a.lead_id=l.id
         and a.event_type='visit_logged' and (a.metadata->>'outcome'='No one home' or a.metadata->>'door_action'='flyer'))),'[]'),
   'blocked', coalesce((select jsonb_agg(parcel_key) from public.canvass_blocks
     where org_id=p_org and lifted_at is null),'[]'),
   'visited', coalesce(jsonb_agg(distinct lead_id),'[]'),
   'knocks',count(*),
   'conversations',count(*) filter(where metadata->>'outcome'='Completed' and coalesce(metadata->>'door_action','') <> 'block'),
   'missed',count(*) filter(where metadata->>'outcome'='No one home'),
   'interested',count(*) filter(where metadata->>'door_action'='interested'),
   'followups',count(*) filter(where metadata->>'door_action'='follow_up')
 ) from visits;
$$;

-- Only server-resolved residential snapshots may reach this service-role RPC.
create or replace function public.crm_claim_door(p_org uuid,p_actor uuid,p_key text,p_unit text,p_snapshot jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare lid uuid; addr text:=p_snapshot->'properties'->>'address';
begin
 if not exists(select 1 from public.organization_members m join public.organizations o on o.id=m.org_id
   where m.org_id=p_org and m.user_id=p_actor and m.role::text='sales' and m.joined_at is not null and o.status='active')
   or p_snapshot->'properties'->>'key' is distinct from p_key or p_snapshot->'properties'->>'category' is distinct from 'residential'
   then raise exception 'Cannot claim'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key,0));
 -- Same identity lock used by crm_assign_households.
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key||p_unit,0));
 if exists(select 1 from public.canvass_blocks where org_id=p_org and parcel_key=p_key and lifted_at is null)
   or exists(select 1 from public.leads where org_id=p_org and property_key=p_key and deleted_at is null
     and (property_unit is null or property_unit in ('building','single',p_unit) or p_unit='single'))
   or exists(select 1 from public.estimate_households where org_id=p_org and parcel_key=p_key and evaluation_lead_id is not null)
   or exists(select 1 from public.property_evaluation_intakes where org_id=p_org and parcel_key=p_key and (lead_id is not null or evaluation_lead_id is not null))
   or exists(select 1 from public.property_prospects p join public.leads l on l.org_id=p.org_id and l.id=p.lead_id
     where p.org_id=p_org and p.parcel_key=p_key and l.property_key is distinct from p_key)
   then raise exception 'Unavailable'; end if;
 insert into public.leads(org_id,created_by,name,address,service_type,status,source,is_prelead,assigned_to,property_key,property_unit)
 values(p_org,p_actor,left(coalesce(nullif(addr,''),'Property household'),160),addr,'hvac','new','property-explorer',true,p_actor,p_key,p_unit)
 returning id into lid;
 insert into public.property_prospects(org_id,parcel_key,snapshot,retrieved_at,created_by,lead_id)
 values(p_org,p_key,p_snapshot,now(),p_actor,lid) on conflict(org_id,parcel_key) do nothing;
 insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
 values(p_org,lid,p_actor,'household_assigned','Household claimed',jsonb_build_object('assigned_to',p_actor));
 return lid;
end $$;

create or replace function public.crm_record_door(p_org uuid,p_actor uuid,p_lead uuid,p_key text,
 p_action text,p_note text,p_due date,p_request uuid)
returns void language plpgsql security definer set search_path='' as $$
declare r public.leads%rowtype; admin_actor boolean; result text;
begin
 select public.crm_actor_all(p_org,p_actor) into admin_actor from public.organization_members m join public.organizations o on o.id=m.org_id
 where m.org_id=p_org and m.user_id=p_actor and m.joined_at is not null and o.status='active';
 if not found then raise exception 'Membership required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key,0));
 if p_action='lift' then
   if admin_actor is not true then raise exception 'Administrator required'; end if;
   update public.canvass_blocks set lifted_by=p_actor,lifted_at=now()
   where org_id=p_org and parcel_key=p_key and lifted_at is null;
   return;
 end if;
 select * into r from public.leads where id=p_lead and org_id=p_org and deleted_at is null
   and property_key=p_key and is_prelead and status<>'lost' and assigned_to=p_actor for update;
 if not found then raise exception 'Unavailable'; end if;
 if exists(select 1 from public.lead_activities where id=p_request and actor_id=p_actor and org_id=p_org and lead_id=p_lead and event_type='visit_logged') then return; end if;
 if public.crm_knock_blocked(p_org,p_lead) then raise exception 'Do Not Knock'; end if;
 if p_action not in ('visited','missed','flyer','interested','not_interested','follow_up','block')
   or (p_action='follow_up' and (p_due is null or p_due<(now() at time zone 'America/New_York')::date))
   then raise exception 'Invalid outcome'; end if;
 result:=case p_action when 'missed' then 'No one home' when 'flyer' then null when 'block' then null else 'Completed' end;
 insert into public.lead_activities(id,org_id,lead_id,actor_id,event_type,description,metadata)
 values(p_request,p_org,p_lead,p_actor,'visit_logged','Visit logged: '||coalesce(result,case when p_action='flyer' then 'Left flyer' else 'Do Not Knock' end),
   jsonb_build_object('type','visit','outcome',result,'door_action',p_action,'occurred_at',statement_timestamp(),'note',p_note));
 if p_action='block' then
   insert into public.canvass_blocks(org_id,parcel_key,blocked_by) values(p_org,p_key,p_actor)
   on conflict(org_id,parcel_key) do update set blocked_by=p_actor,blocked_at=now(),lifted_by=null,lifted_at=null;
 end if;
 if p_action in ('interested','not_interested','follow_up') then
   perform public.crm_update_outreach(p_org,p_lead,p_actor,p_action,'',
     case when p_action='follow_up' then (p_due+time '12:00') at time zone 'UTC' end);
 end if;
end $$;
revoke all on function public.crm_field_summary(uuid,uuid),public.crm_claim_door(uuid,uuid,text,text,jsonb),
 public.crm_record_door(uuid,uuid,uuid,text,text,text,date,uuid) from public,anon,authenticated;
grant execute on function public.crm_field_summary(uuid,uuid),public.crm_claim_door(uuid,uuid,text,text,jsonb),
 public.crm_record_door(uuid,uuid,uuid,text,text,text,date,uuid) to service_role;
notify pgrst,'reload schema';
commit;
