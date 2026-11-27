begin;
set local "request.jwt.claim.role" = 'service_role';

create function public.active_lead_owner_fallback(
  p_org uuid, p_creator uuid, p_exclude uuid
) returns uuid language sql stable security definer set search_path = '' as $$
  select member.user_id
  from public.organization_members as member
  join public.organizations as org on org.id = member.org_id
  where member.org_id = p_org and org.status = 'active'
    and member.joined_at is not null and member.user_id is distinct from p_exclude
  order by (member.user_id is not distinct from p_creator) desc,
    (member.role::text = 'admin') desc, member.joined_at, member.user_id
  limit 1
$$;
revoke all on function public.active_lead_owner_fallback(uuid,uuid,uuid)
  from public,anon,authenticated;

with candidates as materialized (
  select id,org_id,public.active_lead_owner_fallback(org_id,created_by,null) as owner
  from public.leads
  where is_prelead is not true and deleted_at is null and assigned_to is null
), assigned as (
  update public.leads as lead set assigned_to=candidates.owner
  from candidates
  where lead.id=candidates.id and lead.org_id=candidates.org_id
    and lead.assigned_to is null and lead.is_prelead is not true and lead.deleted_at is null
    and candidates.owner is not null
  returning lead.id,lead.org_id,lead.assigned_to
)
insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
select org_id,id,null,'lead_updated','Lead owner assigned during ownership repair',
  jsonb_build_object('assigned_to',assigned_to,'reason','required_owner_backfill')
from assigned;

create function public.ensure_active_lead_has_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  departing_owner uuid;
begin
  if new.is_prelead is true or new.deleted_at is not null or new.assigned_to is not null then
    return new;
  end if;
  if tg_op='UPDATE' then departing_owner := old.assigned_to; end if;
  new.assigned_to := public.active_lead_owner_fallback(new.org_id,new.created_by,departing_owner);
  if new.assigned_to is null then
    raise exception 'This Lead needs an active workspace owner.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.ensure_active_lead_has_owner() from public,anon,authenticated;
-- Run after guard_prelead_placement so inbound Pre-Leads can remain unassigned.
create trigger zz_ensure_active_lead_has_owner
  before insert or update of assigned_to,is_prelead,deleted_at on public.leads
  for each row execute function public.ensure_active_lead_has_owner();

commit;
