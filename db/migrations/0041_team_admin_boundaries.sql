begin;

create or replace function public.set_workspace_member_role(
  p_org_id uuid, p_actor uuid, p_user_id uuid, p_role_id text
) returns void language plpgsql security definer set search_path=public as $$
declare
  org_theme jsonb; base public.org_role; definition jsonb; actor_super boolean; target_super boolean;
begin
  if p_actor=p_user_id then raise exception 'You cannot change your own role' using errcode='42501'; end if;
  select coalesce(theme,'{}'::jsonb) into org_theme from public.organizations where id=p_org_id for update;
  if not found then raise exception 'Workspace not found'; end if;
  if not exists(select 1 from public.organization_members where org_id=p_org_id and user_id=p_actor and joined_at is not null)
    then raise exception 'Active membership required'; end if;
  if not exists(select 1 from public.organization_members where org_id=p_org_id and user_id=p_user_id and joined_at is not null)
    then raise exception 'Only joined members can be assigned a role'; end if;
  actor_super := exists(select 1 from public.workspace_super_admins where org_id=p_org_id and user_id=p_actor);
  target_super := exists(select 1 from public.workspace_super_admins where org_id=p_org_id and user_id=p_user_id);
  if (target_super or exists(select 1 from public.organization_members
    where org_id=p_org_id and user_id=p_user_id and role='admin') or p_role_id='super_admin') and not actor_super
    then raise exception 'Only a Super Admin can change an Admin role' using errcode='42501'; end if;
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
  if base='admin' and not actor_super
    then raise exception 'Only a Super Admin can assign an administrator role' using errcode='42501'; end if;
  if exists(select 1 from public.organizations where id=p_org_id and owner_id=p_user_id)
    then raise exception 'The workspace owner role is protected'; end if;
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
  if assigned in ('admin','super_admin') or definition->>'baseRole'='admin' then
    if p_permission='proposals.create' and org_theme #> array['admin_proposal_access',auth.uid()::text] = 'false'::jsonb then
      return false;
    end if;
    return true;
  end if;
  if definition is not null then return coalesce(definition->'permissions' ? p_permission,false); end if;
  if assigned='manager' then return p_permission=any(array['leads.view','leads.create','leads.edit','leads.delete','inbox.view','inbox.qualify','team.view','team.invite','settings.view','proposals.view','proposals.create']); end if;
  if assigned='sales' then return p_permission=any(array['leads.view','leads.create','leads.edit','inbox.view','inbox.qualify','team.view','proposals.view']); end if;
  return p_permission=any(array['leads.view','inbox.view','team.view']);
end $$;
revoke all on function public.workspace_has_permission(uuid,text) from public,anon;
grant execute on function public.workspace_has_permission(uuid,text) to authenticated;

-- Keep Admin overrides separate from legacy Proposal Tool toggles. Previous
-- toggles for Admins were ignored and must not start changing access.
create function public.set_workspace_member_proposal_access(
  p_org uuid, p_actor uuid, p_target uuid, p_allowed boolean
) returns void language plpgsql security definer set search_path='' as $$
declare
  workspace_theme jsonb;
  workspace_owner uuid;
  target_role text;
  override_key text;
begin
  if p_actor=p_target then
    raise exception 'You cannot change your own Proposal Tool access' using errcode='42501';
  end if;
  select coalesce(theme,'{}'::jsonb),owner_id into workspace_theme,workspace_owner
    from public.organizations where id=p_org and status='active' for update;
  if not found then raise exception 'Workspace unavailable'; end if;
  if not exists(select 1 from public.organization_members
      where org_id=p_org and user_id=p_actor and joined_at is not null)
    then raise exception 'Active membership required' using errcode='42501'; end if;
  select role::text into target_role from public.organization_members
    where org_id=p_org and user_id=p_target and joined_at is not null;
  if not found then raise exception 'Choose an active workspace member'; end if;
  if p_target=workspace_owner or exists (
    select 1 from public.workspace_super_admins where org_id=p_org and user_id=p_target
  ) then raise exception 'This member’s Proposal Tool access is protected' using errcode='42501'; end if;
  if target_role='admin' and not exists (
    select 1 from public.workspace_super_admins where org_id=p_org and user_id=p_actor
  ) then raise exception 'Only a Super Admin can change an Admin’s Proposal Tool access' using errcode='42501'; end if;
  override_key := case when target_role='admin' then 'admin_proposal_access' else 'proposal_access' end;
  update public.organizations set theme=jsonb_set(workspace_theme,array[override_key],
    coalesce(workspace_theme->override_key,'{}'::jsonb)||jsonb_build_object(p_target::text,p_allowed))
    where id=p_org;
end;
$$;
revoke all on function public.set_workspace_member_proposal_access(uuid,uuid,uuid,boolean)
  from public,anon,authenticated;
grant execute on function public.set_workspace_member_proposal_access(uuid,uuid,uuid,boolean)
  to service_role;

notify pgrst, 'reload schema';
commit;
