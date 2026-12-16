-- Apply after 0064 in Supabase SQL Editor.
begin;

create or replace function public.crm_outreach_rank(s text)
returns integer language sql immutable set search_path='' as $$
  select array_position(array['not_contacted','contacted','visited','follow_up','interested','not_interested'],s)
$$;

-- Outreach events are written in the same transaction as the lead update,
-- including online door visits and replay of offline visits.
create or replace function public.crm_guard_outreach_progress()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if public.crm_outreach_rank(new.metadata->>'status') <
     public.crm_outreach_rank(new.metadata->>'previous_status') then
    if not public.crm_actor_all(new.org_id,new.actor_id) then
      raise exception 'Only admins can move outreach backwards';
    end if;
    new.metadata := new.metadata || '{"timer_reset":true}'::jsonb;
  end if;
  return new;
end $$;
drop trigger if exists crm_guard_outreach_progress on public.lead_activities;
create trigger crm_guard_outreach_progress before insert on public.lead_activities
for each row when (new.event_type='outreach_updated')
execute function public.crm_guard_outreach_progress();

-- Track actual row changes, including automatic promotions from contact logs.
-- Existing assignments start at rollout with no invented historical duration.
create table if not exists public.household_status_intervals (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  lead_id uuid not null references public.leads(id) on delete cascade,
  owner_id uuid not null,
  stage text not null,
  started_at timestamptz not null,
  assigned_at timestamptz,
  ended_at timestamptz,
  converted boolean not null default false,
  discarded boolean not null default false
);
alter table public.household_status_intervals enable row level security;
revoke all on public.household_status_intervals from public,anon,authenticated;
grant select on public.household_status_intervals to service_role;
create unique index if not exists household_open_interval
  on public.household_status_intervals(lead_id) where ended_at is null;
create index if not exists household_performance_owner
  on public.household_status_intervals(org_id,owner_id);

create or replace function public.crm_track_household_time()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  stamp timestamptz := clock_timestamp();
  baseline timestamptz;
  restarted boolean := true;
  converted_now boolean := false;
begin
  if tg_op='UPDATE' then
    if not old.is_prelead and not new.is_prelead then return new; end if;
    restarted := old.assigned_to is distinct from new.assigned_to
      or old.deleted_at is distinct from new.deleted_at
      or (new.status='lost') is distinct from (old.status='lost')
      or public.crm_outreach_rank(new.outreach_status)<public.crm_outreach_rank(old.outreach_status);
    converted_now := old.is_prelead and not new.is_prelead;
    if not restarted and not converted_now and old.outreach_status=new.outreach_status then return new; end if;
    update public.household_status_intervals
      set ended_at=stamp,discarded=restarted,converted=converted_now and not restarted
      where lead_id=new.id and ended_at is null returning assigned_at into baseline;
  end if;
  if new.is_prelead and new.assigned_to is not null and new.deleted_at is null and new.status<>'lost' then
    insert into public.household_status_intervals(org_id,lead_id,owner_id,stage,started_at,assigned_at)
    values(new.org_id,new.id,new.assigned_to,new.outreach_status,stamp,
      case when restarted then stamp else baseline end);
  end if;
  return new;
end $$;
drop trigger if exists crm_track_household_time on public.leads;
create trigger crm_track_household_time after insert or update of
  outreach_status,assigned_to,is_prelead,status,deleted_at on public.leads
  for each row execute function public.crm_track_household_time();

insert into public.household_status_intervals(org_id,lead_id,owner_id,stage,started_at,assigned_at)
select l.org_id,l.id,l.assigned_to,l.outreach_status,now(),(
  select a.created_at from public.lead_activities a
  where a.org_id=l.org_id and a.lead_id=l.id and a.event_type='household_assigned'
    and a.metadata->>'assigned_to'=l.assigned_to::text order by a.created_at desc limit 1
)
from public.leads l where l.is_prelead and l.assigned_to is not null
  and l.deleted_at is null and l.status<>'lost'
on conflict do nothing;

create or replace function public.crm_sales_timing(p_org uuid,p_users uuid[])
returns jsonb language sql stable security definer set search_path='' as $$
with finished as (
  select * from public.household_status_intervals
  where org_id=p_org and owner_id=any(p_users) and ended_at is not null and not discarded
), samples as (
  select owner_id,stage,ended_at-started_at as duration from finished
  union all
  select owner_id,'conversion',ended_at-assigned_at from finished where converted and assigned_at is not null
), averages as (
  select owner_id,stage,round(avg(extract(epoch from duration))) as seconds
  from samples group by owner_id,stage
), reports as (
  select owner_id,jsonb_object_agg(stage,seconds) as durations from averages group by owner_id
)
select coalesce(jsonb_object_agg(owner_id,durations),'{}'::jsonb) from reports
$$;
revoke all on function public.crm_sales_timing(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.crm_sales_timing(uuid,uuid[]) to service_role;

alter table public.sales_live_locations add column if not exists route jsonb;
-- Reuse the existing session, opt-in and expiry rules. A stopped share
-- deletes its route with the last fix.
create or replace function public.crm_live_routes(
  p_org uuid,p_actor uuid,p_session uuid default null,p_point double precision[] default null,
  p_simulated boolean default false,p_route jsonb default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare fixes jsonb;
begin
  fixes := public.crm_live_locations(p_org,p_actor,p_session,p_point,p_simulated);
  if p_session is null then
    return (select coalesce(jsonb_agg(f.value || jsonb_build_object('route',l.route) order by l.user_id),'[]'::jsonb)
      from jsonb_array_elements(fixes) f
      join public.sales_live_locations l on l.org_id=p_org and l.user_id=(f.value->>'userId')::uuid);
  end if;
  if p_point is not null then
    update public.sales_live_locations set route=p_route
    where org_id=p_org and user_id=p_actor and session_id=p_session and route is distinct from p_route;
  end if;
  return fixes;
end $$;
revoke all on function public.crm_live_routes(uuid,uuid,uuid,double precision[],boolean,jsonb) from public,anon,authenticated;
grant execute on function public.crm_live_routes(uuid,uuid,uuid,double precision[],boolean,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
