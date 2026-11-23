-- Run after the Super Admin and Team protection migrations.
begin;

do $$
declare
  workspace_id constant uuid := '33fd5846-363f-4c53-8eb5-dd492c732aaf';
  hanan_id constant uuid := 'ae9f1ffe-19bf-447d-a0a9-e8e98adb279e';
  saliq_id constant uuid := 'c248dde8-24f6-4860-9428-23905aa49cd7';
begin
  perform 1 from public.organizations where id = workspace_id for update;
  if not found then return; end if;

  if (select count(*) from public.organization_members m join auth.users u on u.id = m.user_id
      where m.org_id = workspace_id and m.joined_at is not null and u.email_confirmed_at is not null
        and ((u.id = hanan_id and lower(u.email) = 'hanan@evecture.com')
          or (u.id = saliq_id and lower(u.email) = 'saliq@evecture.com'))) <> 2 then
    raise exception 'Both designated Dev accounts must be verified and joined to the ZeroGrid workspace.';
  end if;

  update public.organization_members set role = 'admin'
  where org_id = workspace_id and user_id in (hanan_id, saliq_id) and role <> 'admin';

  insert into public.workspace_super_admins (org_id, user_id)
  values (workspace_id, hanan_id), (workspace_id, saliq_id)
  on conflict do nothing;
end;
$$;

create or replace function public.protect_workspace_dev_access()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() = 1
    and old.org_id = '33fd5846-363f-4c53-8eb5-dd492c732aaf'
    and old.user_id in ('ae9f1ffe-19bf-447d-a0a9-e8e98adb279e', 'c248dde8-24f6-4860-9428-23905aa49cd7') then
    if tg_table_name = 'workspace_super_admins' then
      raise exception 'This Dev grant is protected.' using errcode = '42501';
    elsif new.role <> 'admin' or new.joined_at is null
      or new.org_id is distinct from old.org_id or new.user_id is distinct from old.user_id then
      raise exception 'This Dev membership is protected.' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.protect_workspace_dev_access() from public, anon, authenticated;

drop trigger if exists protect_workspace_dev_grant on public.workspace_super_admins;
create trigger protect_workspace_dev_grant
  before update or delete on public.workspace_super_admins
  for each row execute function public.protect_workspace_dev_access();

drop trigger if exists protect_workspace_dev_membership on public.organization_members;
create trigger protect_workspace_dev_membership
  before update on public.organization_members
  for each row execute function public.protect_workspace_dev_access();

commit;
