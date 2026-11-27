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
  if assigned='sales' then return p_permission=any(array['leads.view','leads.create','leads.edit','inbox.view','inbox.qualify','team.view','proposals.view']); end if;
  return p_permission=any(array['leads.view','inbox.view','team.view']);
end $$;
revoke all on function public.workspace_has_permission(uuid,text) from public,anon;
grant execute on function public.workspace_has_permission(uuid,text) to authenticated;

notify pgrst, 'reload schema';
commit;
