begin;
alter table public.parcel_heating_fuel
  add column if not exists heating_type text,
  add column if not exists heating_checked_at timestamptz;

create or replace function public.save_parcel_heating_systems(observations jsonb)
returns void language sql security invoker set search_path = '' as $$
  update public.parcel_heating_fuel as parcel
  set heating_type = nullif(left(btrim(observation.heating_type), 120), ''),
      heating_checked_at = observation.heating_checked_at
  from jsonb_to_recordset(observations) as observation(
    parcel_key text, heating_type text, heating_checked_at timestamptz
  )
  where parcel.parcel_key = observation.parcel_key
    and observation.heating_checked_at is not null
    and (parcel.heating_checked_at is null or parcel.heating_checked_at < observation.heating_checked_at)
    and (observation.heating_type is not null or parcel.heating_type is null);
$$;
revoke all on function public.save_parcel_heating_systems(jsonb) from public, anon, authenticated;
grant execute on function public.save_parcel_heating_systems(jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
