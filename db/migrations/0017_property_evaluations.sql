-- Persistent intake queue; saved estimates continue to use migration 0010.
begin;
create table if not exists public.property_evaluation_intakes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  origin_key text not null check (length(origin_key) between 1 and 280),
  lead_id uuid references public.leads(id) on delete cascade,
  parcel_key text,
  parcel_snapshot jsonb,
  household_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, origin_key),
  foreign key (org_id, household_id) references public.estimate_households(org_id, id),
  check ((parcel_key is null) = (parcel_snapshot is null)),
  check (lead_id is not null or parcel_key is not null)
);
create index if not exists property_evaluation_intakes_org_updated
  on public.property_evaluation_intakes(org_id, updated_at desc);
alter table public.property_evaluation_intakes enable row level security;
revoke all on public.property_evaluation_intakes from public, anon, authenticated, service_role;
grant select, insert, update on public.property_evaluation_intakes to service_role;

create or replace view public.property_evaluation_queue with (security_invoker = true) as
select h.org_id, h.id, 'completed'::text as status,
       h.parcel_snapshot #>> '{properties,address}' as address,
       h.parcel_snapshot #>> '{properties,town}' as town,
       h.unit_label as label, h.updated_at, v.payload #>> '{inputs,scope}' as system
from public.estimate_households h
join public.household_estimate_versions v
  on v.org_id = h.org_id and v.household_id = h.id and v.version = h.latest_version
union all
select i.org_id, i.id, 'pending'::text,
       coalesce(i.parcel_snapshot #>> '{properties,address}', l.address),
       i.parcel_snapshot #>> '{properties,town}', l.name, i.updated_at, null::text
from public.property_evaluation_intakes i
left join public.leads l on l.org_id = i.org_id and l.id = i.lead_id
where i.household_id is null and (i.lead_id is null or (l.id is not null and l.deleted_at is null))
  and (i.lead_id is not null or not exists (
    select 1 from public.estimate_households h
    where h.org_id = i.org_id and h.parcel_key = i.parcel_key and h.latest_version > 0
  ));
revoke all on public.property_evaluation_queue from public, anon, authenticated, service_role;
grant select on public.property_evaluation_queue to service_role;

create or replace function public.finish_property_evaluation(
  p_intake_id uuid, p_org_id uuid, p_parcel_key text, p_footprint text, p_unit_key text,
  p_unit_label text, p_snapshot jsonb, p_payload jsonb, p_actor uuid, p_request_id uuid,
  p_expected_version integer
) returns public.household_estimate_versions
language plpgsql security invoker set search_path = '' as $$
declare
  intake public.property_evaluation_intakes;
  version public.household_estimate_versions;
begin
  select * into intake from public.property_evaluation_intakes
  where id = p_intake_id and org_id = p_org_id for update;
  if not found or intake.parcel_key is distinct from p_parcel_key then
    raise exception 'Evaluation property changed';
  end if;
  if intake.lead_id is not null and intake.household_id is not null and not exists (
    select 1 from public.estimate_households h
    where h.org_id = p_org_id and h.id = intake.household_id and h.unit_key = p_unit_key
  ) then
    raise exception 'Evaluation household changed';
  end if;
  select * into version from public.append_household_estimate(
    p_org_id, p_parcel_key, p_footprint, p_unit_key, p_unit_label, p_snapshot, p_payload,
    p_actor, p_request_id, p_expected_version
  );
  update public.property_evaluation_intakes
  set household_id = version.household_id, parcel_snapshot = p_snapshot, updated_at = version.created_at
  where id = intake.id and (
    intake.household_id is null or intake.updated_at <= version.created_at
  );
  return version;
end;
$$;
revoke all on function public.finish_property_evaluation(uuid,uuid,text,text,text,text,jsonb,jsonb,uuid,uuid,integer)
  from public, anon, authenticated;
grant execute on function public.finish_property_evaluation(uuid,uuid,text,text,text,text,jsonb,jsonb,uuid,uuid,integer)
  to service_role;
notify pgrst, 'reload schema';
commit;
