-- Public assessor observations only. No owners, contacts, estimates or household confirmations.
begin;
create table if not exists public.parcel_heating_fuel (
  parcel_key text primary key check (length(parcel_key) between 1 and 250),
  fuel text not null check (fuel in ('gas','oil','electricity','propane','other','mixed','unknown')),
  source_url text,
  checked_at timestamptz not null default now(),
  constraint parcel_fuel_source check (source_url is null or source_url like 'https://gis.vgsi.com/%')
);
alter table public.parcel_heating_fuel enable row level security;
revoke all on table public.parcel_heating_fuel from public, anon, authenticated;
grant select, insert, update on table public.parcel_heating_fuel to service_role;
create or replace function public.get_parcel_heating_fuel(p_keys text[])
returns setof public.parcel_heating_fuel language sql stable security invoker set search_path='' as $$
  select p.* from public.parcel_heating_fuel p where p.parcel_key = any(p_keys);
$$;
revoke all on function public.get_parcel_heating_fuel(text[]) from public, anon, authenticated;
grant execute on function public.get_parcel_heating_fuel(text[]) to service_role;
notify pgrst, 'reload schema';
commit;
