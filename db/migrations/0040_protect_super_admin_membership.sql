begin;

create function public.protect_super_admin_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Organization or Auth-user cascades are handled by their parent operation.
  if pg_trigger_depth() = 1 and exists (
    select 1 from public.workspace_super_admins
    where org_id = old.org_id and user_id = old.user_id
  ) then
    raise exception 'Demote this Super Admin before removing them.' using errcode = '42501';
  end if;
  return old;
end;
$$;
revoke all on function public.protect_super_admin_membership() from public,anon,authenticated;
create trigger protect_super_admin_membership
  before delete on public.organization_members
  for each row execute function public.protect_super_admin_membership();

commit;
