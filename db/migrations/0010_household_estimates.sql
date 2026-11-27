-- Run in your Supabase SQL Editor after review. Independent of proposal storage.
begin;
create table if not exists public.estimate_households (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  parcel_key text not null check (length(parcel_key) between 1 and 250),
  footprint text not null,
  unit_key text not null check (length(unit_key) between 1 and 100),
  unit_label text not null,
  parcel_snapshot jsonb not null check (jsonb_typeof(parcel_snapshot) = 'object'),
  latest_version integer not null default 0 check (latest_version >= 0),
  updated_at timestamptz not null default now(),
  unique(org_id, parcel_key, unit_key),
  unique(org_id, id)
);
create table if not exists public.household_estimate_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  household_id uuid not null,
  version integer not null check (version > 0),
  request_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  foreign key (org_id, household_id) references public.estimate_households(org_id, id) on delete cascade,
  unique(household_id, version),
  unique(org_id, request_id)
);
create index if not exists estimate_households_org_updated on public.estimate_households(org_id, updated_at desc, id);
create index if not exists estimate_households_org_footprint on public.estimate_households(org_id, footprint);
create index if not exists household_estimates_org_history on public.household_estimate_versions(org_id, household_id, version desc);
alter table public.estimate_households enable row level security;
alter table public.household_estimate_versions enable row level security;
revoke all on public.estimate_households, public.household_estimate_versions from public, anon, authenticated;
revoke all on public.estimate_households, public.household_estimate_versions from service_role;
grant select on public.estimate_households, public.household_estimate_versions to service_role;

-- One transaction: lock the household, reject stale edits, append history, advance latest.
-- Clients cannot call this function directly. Server checks membership/permissions first.
create or replace function public.append_household_estimate(
  p_org_id uuid, p_parcel_key text, p_footprint text, p_unit_key text, p_unit_label text,
  p_snapshot jsonb, p_payload jsonb, p_actor uuid, p_request_id uuid, p_expected_version integer
) returns public.household_estimate_versions
language plpgsql security definer set search_path = '' as $$
declare
  h public.estimate_households;
  v public.household_estimate_versions;
begin
  insert into public.estimate_households(org_id, parcel_key, footprint, unit_key, unit_label, parcel_snapshot)
  values(p_org_id, p_parcel_key, p_footprint, p_unit_key, p_unit_label, p_snapshot)
  on conflict (org_id, parcel_key, unit_key) do nothing;
  select * into strict h from public.estimate_households
    where org_id = p_org_id and parcel_key = p_parcel_key and unit_key = p_unit_key for update;
  select * into v from public.household_estimate_versions where org_id = p_org_id and request_id = p_request_id;
  if found then
    if v.household_id <> h.id then raise exception 'Request identifier belongs to another household'; end if;
    return v;
  end if;
  if h.latest_version <> p_expected_version then
    raise exception 'Estimate changed. Refresh history before generating another version.';
  end if;
  insert into public.household_estimate_versions(org_id, household_id, version, request_id, created_by, payload)
    values(p_org_id, h.id, h.latest_version + 1, p_request_id, p_actor, p_payload) returning * into v;
  update public.estimate_households set latest_version = v.version, updated_at = v.created_at,
    parcel_snapshot = p_snapshot, footprint = p_footprint, unit_label = p_unit_label where id = h.id;
  return v;
end;
$$;
revoke all on function public.append_household_estimate(uuid,text,text,text,text,jsonb,jsonb,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.append_household_estimate(uuid,text,text,text,text,jsonb,jsonb,uuid,uuid,integer) to service_role;
create or replace function public.household_estimate_status(p_org_id uuid, p_footprints text[])
returns table(footprint text, household_count bigint, recalculated boolean)
language sql stable security invoker set search_path = '' as $$
  select h.footprint, count(*), bool_or(h.latest_version > 1)
  from public.estimate_households h
  where h.org_id = p_org_id and h.footprint = any(p_footprints) and h.latest_version > 0
  group by h.footprint;
$$;
revoke all on function public.household_estimate_status(uuid,text[]) from public, anon, authenticated;
grant execute on function public.household_estimate_status(uuid,text[]) to service_role;
commit;
