-- Apply after 0043. Enforce Sales visibility even with previously saved role permissions.
begin;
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
  if assigned='sales' and p_permission=any(array['team.view','team.invite','team.manage_roles','api_keys.manage']) then return false; end if;
  select r into definition from jsonb_array_elements(coalesce(org_theme->'custom_roles','[]'::jsonb)) r where r->>'id'=assigned;
  if assigned in ('admin','super_admin') or definition->>'baseRole'='admin' then
    if p_permission='proposals.create' and org_theme #> array['admin_proposal_access',auth.uid()::text] = 'false'::jsonb then
      return false;
    end if;
    return true;
  end if;
  if definition is not null then return coalesce(definition->'permissions' ? p_permission,false); end if;
  if assigned='manager' then return p_permission=any(array['leads.view','leads.create','leads.edit','leads.delete','inbox.view','inbox.qualify','team.view','team.invite','settings.view','proposals.view','proposals.create']); end if;
  if assigned='sales' then return p_permission=any(array['leads.view','leads.create','leads.edit','inbox.view','inbox.qualify','proposals.view']); end if;
  return p_permission=any(array['leads.view','inbox.view','team.view']);
end $$;
revoke all on function public.workspace_has_permission(uuid,text) from public,anon;
grant execute on function public.workspace_has_permission(uuid,text) to authenticated;

create or replace function public.check_member_removal(p_org uuid, p_actor uuid, p_target uuid)
returns void language plpgsql set search_path='' as $$
declare
  actor_role text;
  assigned_role text;
  config jsonb;
  owner uuid;
  actor_super boolean;
begin
  if p_actor=p_target then raise exception 'You cannot remove yourself from Team.' using errcode='42501'; end if;
  select o.theme,o.owner_id into config,owner from public.organizations o
    where o.id=p_org and o.status='active';
  if not found then raise exception 'Workspace unavailable.'; end if;
  select m.role::text into actor_role from public.organization_members m
    where m.org_id=p_org and m.user_id=p_actor and m.joined_at is not null;
  if not found then raise exception 'Active membership required.' using errcode='42501'; end if;
  actor_super := exists(select 1 from public.workspace_super_admins where org_id=p_org and user_id=p_actor);
  assigned_role := coalesce(config->'member_roles'->>p_actor::text,actor_role);
  if assigned_role='sales' and not actor_super then raise exception 'Permission to manage team members is required.' using errcode='42501'; end if;
  if not actor_super and actor_role<>'admin' and not exists(
    select 1 from jsonb_array_elements(coalesce(config->'custom_roles','[]'::jsonb)) r
    where r->>'id'=assigned_role and r->'permissions' ? 'team.manage_roles'
  ) then raise exception 'Permission to manage team members is required.' using errcode='42501'; end if;
  if owner=p_target then raise exception 'The workspace owner cannot be removed.' using errcode='42501'; end if;
  if exists(select 1 from public.workspace_super_admins where org_id=p_org and user_id=p_target)
    then raise exception 'Demote this Super Admin before removing them.' using errcode='42501'; end if;
  select m.role::text into assigned_role from public.organization_members m
    where m.org_id=p_org and m.user_id=p_target and m.joined_at is not null;
  if not found then raise exception 'Active member not found. Refresh Team.'; end if;
  if assigned_role='admin' and not actor_super
    then raise exception 'Only a Super Admin can remove an Admin.' using errcode='42501'; end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
