-- Deploy the matching application before running this migration.
-- Preserves all existing CRM records and account IDs. No passwords are changed.
begin;
create table if not exists public.workspace_super_admins (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
alter table public.workspace_super_admins enable row level security;
revoke all on public.workspace_super_admins from public, anon, authenticated;
grant all on public.workspace_super_admins to service_role;

-- Bootstrap only the explicitly approved, existing and joined account.
do $$
begin
  if not exists (
    select 1 from public.organization_members m join auth.users u on u.id=m.user_id
    where lower(u.email)='mohsin@zerogridhomes.com' and m.joined_at is not null
  ) then
    raise exception 'Super Admin account mohsin@zerogridhomes.com must be an existing joined workspace member. No changes applied.';
  end if;
  insert into public.workspace_super_admins (org_id,user_id)
    select m.org_id,m.user_id from public.organization_members m join auth.users u on u.id=m.user_id
    where lower(u.email)='mohsin@zerogridhomes.com' and m.joined_at is not null
    on conflict do nothing;
end $$;
update public.organization_members m set role='admin'
  where exists(select 1 from public.workspace_super_admins s where s.org_id=m.org_id and s.user_id=m.user_id);

-- Theme contains wholesale pricing, saved quotes and role assignments. Read and
-- write it only from authorized server functions; browser receives safe DTOs.
revoke select, insert, update on public.organizations from authenticated, anon;
revoke select (theme), insert (theme), update (theme) on public.organizations from authenticated, anon;
grant select (id,name,slug,logo_url,status,owner_id,created_at,updated_at)
  on public.organizations to authenticated;

-- Membership writes go through the server's role-escalation and removal guards.
revoke insert, update, delete on public.organization_members from authenticated, anon;
grant select on public.organization_members to authenticated;
grant all on public.organizations, public.organization_members to service_role;

create or replace function public.set_workspace_member_role(
  p_org_id uuid, p_actor uuid, p_user_id uuid, p_role_id text
) returns void language plpgsql security definer set search_path=public as $$
declare
  org_theme jsonb; base public.org_role; definition jsonb; actor_super boolean; target_super boolean;
begin
  select coalesce(theme,'{}'::jsonb) into org_theme from public.organizations where id=p_org_id for update;
  if not found then raise exception 'Workspace not found'; end if;
  if not exists(select 1 from public.organization_members where org_id=p_org_id and user_id=p_actor and joined_at is not null)
    then raise exception 'Active membership required'; end if;
  if not exists(select 1 from public.organization_members where org_id=p_org_id and user_id=p_user_id and joined_at is not null)
    then raise exception 'Only joined members can be assigned a role'; end if;
  actor_super := exists(select 1 from public.workspace_super_admins where org_id=p_org_id and user_id=p_actor);
  target_super := exists(select 1 from public.workspace_super_admins where org_id=p_org_id and user_id=p_user_id);
  if (target_super or p_role_id='super_admin') and not actor_super
    then raise exception 'Only a Super Admin can change Super Admin assignments'; end if;
  if target_super and p_role_id<>'super_admin' and
    (select count(*) from public.workspace_super_admins where org_id=p_org_id)<=1
    then raise exception 'Keep at least one Super Admin'; end if;
  if p_role_id in ('super_admin','admin') then base:='admin';
  elsif p_role_id in ('sales','manager','viewer') then base:='sales';
  else
    select r into definition from jsonb_array_elements(coalesce(org_theme->'custom_roles','[]'::jsonb)) r where r->>'id'=p_role_id;
    if definition is null then raise exception 'Role not found'; end if;
    base := (definition->>'baseRole')::public.org_role;
  end if;
  if exists(select 1 from public.organizations where id=p_org_id and owner_id=p_user_id) and base<>'admin'
    then raise exception 'Workspace owner must remain an admin'; end if;
  update public.organization_members set role=base where org_id=p_org_id and user_id=p_user_id;
  if p_role_id='super_admin' then insert into public.workspace_super_admins(org_id,user_id) values(p_org_id,p_user_id) on conflict do nothing;
  else delete from public.workspace_super_admins where org_id=p_org_id and user_id=p_user_id; end if;
  update public.organizations set theme=jsonb_set(org_theme,'{member_roles}',
    coalesce(org_theme->'member_roles','{}'::jsonb)||jsonb_build_object(p_user_id::text,p_role_id)) where id=p_org_id;
  insert into public.audit_log(org_id,actor_id,action,target_table,target_id,metadata)
    select p_org_id,p_actor,'member.access_changed','organization_members',m.id,
      jsonb_build_object('user_id',p_user_id,'role',p_role_id)
    from public.organization_members m where m.org_id=p_org_id and m.user_id=p_user_id;
end $$;
revoke all on function public.set_workspace_member_role(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.set_workspace_member_role(uuid,uuid,uuid,text) to service_role;

-- Extra restrictive policies complement existing row ownership checks. A
-- read-only/custom role must not bypass application permissions via REST.
create or replace function public.workspace_has_permission(p_org uuid, p_permission text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  member_role text; assigned text; org_theme jsonb; definition jsonb;
begin
  select m.role::text,coalesce(o.theme,'{}'::jsonb) into member_role,org_theme
    from public.organization_members m join public.organizations o on o.id=m.org_id
    where m.org_id=p_org and m.user_id=auth.uid() and m.joined_at is not null and o.status='active';
  if not found then return false; end if;
  if exists(select 1 from public.workspace_super_admins where org_id=p_org and user_id=auth.uid()) then return true; end if;
  if p_permission in ('finances.view','proposals.manage_catalog') then return false; end if;
  assigned:=coalesce(org_theme->'member_roles'->>auth.uid()::text,member_role);
  select r into definition from jsonb_array_elements(coalesce(org_theme->'custom_roles','[]'::jsonb)) r where r->>'id'=assigned;
  if assigned in ('admin','super_admin') or definition->>'baseRole'='admin' then return true; end if;
  if definition is not null then return coalesce(definition->'permissions' ? p_permission,false); end if;
  if assigned='manager' then return p_permission=any(array['leads.view','leads.create','leads.edit','leads.delete','inbox.view','inbox.qualify','team.view','team.invite','settings.view','proposals.view','proposals.create']); end if;
  if assigned='sales' then return p_permission=any(array['leads.view','leads.create','leads.edit','inbox.view','inbox.qualify','team.view','proposals.view']); end if;
  return p_permission=any(array['leads.view','inbox.view','team.view']);
end $$;
revoke all on function public.workspace_has_permission(uuid,text) from public,anon;
grant execute on function public.workspace_has_permission(uuid,text) to authenticated;

drop policy if exists crm_lead_read_permission on public.leads;
create policy crm_lead_read_permission on public.leads as restrictive for select to authenticated
  using ((is_prelead and public.workspace_has_permission(org_id,'inbox.view'))
    or (not is_prelead and public.workspace_has_permission(org_id,'leads.view')));

drop policy if exists crm_lead_insert_permission on public.leads;
create policy crm_lead_insert_permission on public.leads as restrictive for insert to authenticated
  with check(public.workspace_has_permission(org_id,'leads.create'));
drop policy if exists crm_lead_update_permission on public.leads;
create policy crm_lead_update_permission on public.leads as restrictive for update to authenticated
  using(public.workspace_has_permission(org_id,'leads.edit'))
  with check(public.workspace_has_permission(org_id,'leads.edit'));
drop policy if exists crm_lead_delete_permission on public.leads;
create policy crm_lead_delete_permission on public.leads as restrictive for delete to authenticated
  using(public.workspace_has_permission(org_id,'leads.delete'));
drop policy if exists crm_task_insert_permission on public.lead_tasks;
create policy crm_task_insert_permission on public.lead_tasks as restrictive for insert to authenticated
  with check(public.workspace_has_permission(org_id,'leads.edit'));
drop policy if exists crm_task_update_permission on public.lead_tasks;
create policy crm_task_update_permission on public.lead_tasks as restrictive for update to authenticated
  using(public.workspace_has_permission(org_id,'leads.edit'))
  with check(public.workspace_has_permission(org_id,'leads.edit'));
drop policy if exists crm_task_delete_permission on public.lead_tasks;
create policy crm_task_delete_permission on public.lead_tasks as restrictive for delete to authenticated
  using(public.workspace_has_permission(org_id,'leads.edit'));
drop policy if exists crm_note_insert_permission on public.lead_notes;
create policy crm_note_insert_permission on public.lead_notes as restrictive for insert to authenticated
  with check(public.workspace_has_permission(org_id,'leads.edit'));
drop policy if exists crm_activity_insert_permission on public.lead_activities;
create policy crm_activity_insert_permission on public.lead_activities as restrictive for insert to authenticated
  with check(public.workspace_has_permission(org_id,'leads.edit') or public.workspace_has_permission(org_id,'inbox.qualify'));
notify pgrst, 'reload schema';
commit;
