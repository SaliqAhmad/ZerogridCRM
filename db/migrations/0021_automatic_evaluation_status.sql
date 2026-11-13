-- Run after 0018 and 0019. Existing estimate JSON storage holds both methods.
begin;
-- Keep archive checks inside the save transaction. Use the same intake-then-
-- household lock order as finish_property_evaluation and permanent deletion.
create or replace function public.save_automatic_property_evaluation(
  p_org_id uuid, p_parcel_key text, p_footprint text, p_unit_key text, p_unit_label text,
  p_snapshot jsonb, p_payload jsonb, p_actor uuid, p_request_id uuid,
  p_expected_version integer, p_intake_id uuid default null
) returns public.household_estimate_versions
language plpgsql security definer set search_path = '' as $$
declare
  intake public.property_evaluation_intakes;
  household public.estimate_households;
  saved public.household_estimate_versions;
begin
  if p_payload ->> 'method' is distinct from 'automatic-heating-screen-v1' and not exists (
    select 1 from public.household_estimate_versions v
    join public.estimate_households h on h.org_id = v.org_id and h.id = v.household_id
    where v.org_id = p_org_id and v.request_id = p_request_id
      and h.parcel_key = p_parcel_key and h.unit_key = p_unit_key
  ) then
    raise exception 'Automatic evaluation method required';
  end if;
  if p_intake_id is not null then
    select * into intake from public.property_evaluation_intakes
      where id = p_intake_id and org_id = p_org_id for update;
    if not found or intake.parcel_key is distinct from p_parcel_key or intake.archived_at is not null then
      raise exception 'Evaluation intake changed or archived';
    end if;
  end if;
  select * into household from public.estimate_households
    where org_id = p_org_id and parcel_key = p_parcel_key and unit_key = p_unit_key for update;
  if found and household.archived_at is not null then
    raise exception 'Restore this evaluation before recalculating';
  end if;
  if p_intake_id is null then
    select * into saved from public.append_household_estimate(
      p_org_id, p_parcel_key, p_footprint, p_unit_key, p_unit_label, p_snapshot,
      p_payload, p_actor, p_request_id, p_expected_version);
  else
    select * into saved from public.finish_property_evaluation(
      p_intake_id, p_org_id, p_parcel_key, p_footprint, p_unit_key, p_unit_label,
      p_snapshot, p_payload, p_actor, p_request_id, p_expected_version);
  end if;
  return saved;
end;
$$;
revoke all on function public.save_automatic_property_evaluation(uuid,text,text,text,text,jsonb,jsonb,uuid,uuid,integer,uuid)
  from public, anon, authenticated;
grant execute on function public.save_automatic_property_evaluation(uuid,text,text,text,text,jsonb,jsonb,uuid,uuid,integer,uuid)
  to service_role;
create or replace view public.property_evaluation_queue with (security_invoker = true) as
select h.org_id, h.id,
       case when v.payload ->> 'method' = 'automatic-heating-screen-v1'
         and v.payload ->> 'status' = 'needs_review' then 'needs_review' else 'completed' end::text as status,
       h.parcel_snapshot #>> '{properties,address}' as address,
       h.parcel_snapshot #>> '{properties,town}' as town,
       h.unit_label as label, h.updated_at, v.payload #>> '{inputs,scope}' as system,
       h.archived_at
from public.estimate_households h
join public.household_estimate_versions v
  on v.org_id = h.org_id and v.household_id = h.id and v.version = h.latest_version
union all
select i.org_id, i.id, 'pending'::text,
       coalesce(i.parcel_snapshot #>> '{properties,address}', l.address),
       i.parcel_snapshot #>> '{properties,town}', l.name, i.updated_at, null::text, i.archived_at
from public.property_evaluation_intakes i
left join public.leads l on l.org_id = i.org_id and l.id = i.lead_id
where i.household_id is null and (i.lead_id is null or (l.id is not null and l.deleted_at is null))
  and (i.lead_id is not null or i.archived_at is not null or i.evaluation_lead_id is not null or not exists (
    select 1 from public.estimate_households h
    where h.org_id = i.org_id and h.parcel_key = i.parcel_key and h.latest_version > 0
  ));
revoke all on public.property_evaluation_queue from public, anon, authenticated;
grant select on public.property_evaluation_queue to service_role;
notify pgrst, 'reload schema';
commit;
