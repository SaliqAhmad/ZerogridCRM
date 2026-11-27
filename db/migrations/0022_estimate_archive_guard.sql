-- Apply after 0021. One estimate container per org/parcel/unit is already
-- enforced by 0010's unconditional UNIQUE constraint, including archived rows.
-- Revisions append history; deleting the container frees its identity.
begin;
create or replace function public.guard_archived_estimate_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare archived timestamptz;
begin
  select h.archived_at into archived from public.estimate_households h
    where h.org_id = new.org_id and h.id = new.household_id for update;
  if not found then raise exception 'Estimate household unavailable'; end if;
  if archived is not null then
    raise exception 'Restore this estimate before updating it';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_archived_estimate_revision() from public, anon, authenticated;
drop trigger if exists household_estimate_archive_guard on public.household_estimate_versions;
create trigger household_estimate_archive_guard before insert on public.household_estimate_versions
  for each row execute function public.guard_archived_estimate_revision();
notify pgrst, 'reload schema';
commit;
