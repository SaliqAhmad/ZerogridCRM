-- Apply after 0057. Memberships already use the Admin/Sales enum.
begin;

-- Fall back to each member's existing base role. Keep other theme settings intact.
update public.organizations o
set theme = jsonb_set(o.theme, '{member_roles}', (
  select coalesce(jsonb_object_agg(r.key, r.value), '{}'::jsonb)
  from jsonb_each(o.theme->'member_roles') r
  where r.value not in ('"manager"'::jsonb, '"viewer"'::jsonb)
))
where jsonb_typeof(o.theme->'member_roles') = 'object'
  and jsonb_path_exists(o.theme, '$.member_roles.* ? (@ == "manager" || @ == "viewer")');

update public.organizations o
set theme = jsonb_set(o.theme, '{custom_roles}', (
  select coalesce(jsonb_agg(r.value order by r.position), '[]'::jsonb)
  from jsonb_array_elements(o.theme->'custom_roles') with ordinality r(value, position)
  where r.value->>'id' is distinct from 'manager'
    and r.value->>'id' is distinct from 'viewer'
))
where jsonb_typeof(o.theme->'custom_roles') = 'array'
  and jsonb_path_exists(o.theme, '$.custom_roles[*] ? (@.id == "manager" || @.id == "viewer")');

-- Some installations also carry the original relational role catalog.
do $$
begin
  if to_regclass('public.organization_roles') is not null then
    delete from public.organization_roles where id in ('manager', 'viewer');
  end if;
end $$;

alter table if exists public.organization_roles drop constraint if exists organization_roles_no_retired_ids;
alter table if exists public.organization_roles add constraint organization_roles_no_retired_ids
  check (id not in ('manager', 'viewer'));

-- Preserve invitation history. Retired links must be reissued with a supported role.
update public.organization_invitations
set revoked_at = now()
where role_id in ('manager', 'viewer')
  and accepted_at is null
  and revoked_at is null;

-- Block older writers from restoring retired assignments or outstanding invitations.
alter table public.organizations drop constraint if exists organizations_no_retired_roles;
alter table public.organizations add constraint organizations_no_retired_roles check (
  not jsonb_path_exists(theme, '$.member_roles.* ? (@ == "manager" || @ == "viewer")')
  and not jsonb_path_exists(theme, '$.custom_roles[*] ? (@.id == "manager" || @.id == "viewer")')
);

alter table public.organization_invitations drop constraint if exists organization_invitations_no_retired_role;
alter table public.organization_invitations add constraint organization_invitations_no_retired_role check (
  role_id not in ('manager', 'viewer') or accepted_at is not null or revoked_at is not null
);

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
  elsif p_role_id='sales' then base:='sales';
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

create or replace function public.workspace_has_permission(p_org uuid, p_permission text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  member_role text; assigned text; org_theme jsonb; definition jsonb;
begin
  if p_permission='api_keys.manage' then return public.is_workspace_dev(p_org); end if;
  select m.role::text,coalesce(o.theme,'{}'::jsonb) into member_role,org_theme
    from public.organization_members m join public.organizations o on o.id=m.org_id
    where m.org_id=p_org and m.user_id=auth.uid() and m.joined_at is not null and o.status='active';
  if not found then return false; end if;
  if exists(select 1 from public.workspace_super_admins where org_id=p_org and user_id=auth.uid()) then return true; end if;
  if p_permission in ('finances.view','proposals.manage_catalog') then return false; end if;
  assigned:=coalesce(org_theme->'member_roles'->>auth.uid()::text,member_role);
  if assigned='sales' and p_permission=any(array['team.view','team.invite','team.manage_roles']) then return false; end if;
  select r into definition from jsonb_array_elements(coalesce(org_theme->'custom_roles','[]'::jsonb)) r where r->>'id'=assigned;
  if assigned in ('admin','super_admin') or definition->>'baseRole'='admin' then
    if p_permission='proposals.create' and org_theme #> array['admin_proposal_access',auth.uid()::text] = 'false'::jsonb then
      return false;
    end if;
    return true;
  end if;
  if definition is not null then return coalesce(definition->'permissions' ? p_permission,false); end if;
  if assigned='sales' then return p_permission=any(array['leads.view','leads.create','leads.edit','inbox.view','inbox.qualify','proposals.view']); end if;
  return p_permission=any(array['leads.view','inbox.view','team.view']);
end $$;

-- Share the same joined-member and Admin-base check between RLS and server actions.
create or replace function public.crm_actor_all(p_org uuid, p_actor uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.organization_members m
    join public.organizations o on o.id = m.org_id
    where m.org_id = p_org
      and m.user_id = p_actor
      and m.joined_at is not null
      and o.status = 'active'
      and (
        m.role = 'admin'
        or exists (
          select 1
          from jsonb_array_elements(coalesce(o.theme->'custom_roles', '[]'::jsonb)) r
          where r->>'id' = o.theme->'member_roles'->>p_actor::text
            and r->>'baseRole' = 'admin'
        )
      )
  );
$$;

create or replace function public.crm_all_households(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.crm_actor_all(p_org, auth.uid());
$$;

create or replace function public.crm_assign_households(p_org uuid,p_actor uuid,p_owner uuid,p_leads uuid[],p_properties jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare item jsonb; lid uuid; prior uuid; stamp timestamptz:=now(); effective text; candidates uuid[]; admin_owner boolean;
begin
 if cardinality(p_leads)+jsonb_array_length(p_properties)>100 or cardinality(p_leads)+jsonb_array_length(p_properties)=0 then raise exception 'Select 1-100 households'; end if;
 if not exists(select 1 from public.organization_members m join public.organizations o on o.id=m.org_id where m.org_id=p_org and m.user_id=p_actor and m.role::text='admin' and m.joined_at is not null and o.status='active') then raise exception 'Administrator access required'; end if;
 select case
   when exists(select 1 from public.workspace_super_admins where org_id=p_org and user_id=p_owner) then 'super_admin'
   when o.theme->'member_roles'->>p_owner::text='super_admin' then 'admin'
   else coalesce(o.theme->'member_roles'->>p_owner::text,m.role::text)
 end into effective
 from public.organization_members m join public.organizations o on o.id=m.org_id
 where m.org_id=p_org and m.user_id=p_owner and m.joined_at is not null;
 if effective is null then raise exception 'Choose an eligible joined team member'; end if;
 admin_owner := effective in ('admin','super_admin');
 -- A workspace super-admin can assign pre-leads to any active admin or super-admin in that workspace.
 if admin_owner and not exists(
   select 1 from public.workspace_super_admins where org_id=p_org and user_id=p_actor
 ) then raise exception 'Only a super-admin can assign pre-leads to an admin or super-admin' using errcode='42501'; end if;
 foreach lid in array p_leads loop
   select assigned_to into prior from public.leads where org_id=p_org and id=lid and deleted_at is null for update;
   if not found then raise exception 'Household unavailable'; end if;
   if admin_owner and exists(select 1 from public.leads where org_id=p_org and id=lid and is_prelead is not true) then
     raise exception 'Only pre-leads can be assigned to an administrator through this flow';
   end if;
   update public.leads set assigned_to=p_owner where org_id=p_org and id=lid;
   if prior is distinct from p_owner then update public.lead_tasks set assigned_to=p_owner,assignee_ids=array[p_owner] where org_id=p_org and lead_id=lid and title='Household follow-up' and status='open'; insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata) values(p_org,lid,p_actor,'household_assigned','Household assigned',jsonb_build_object('previous_owner',prior,'assigned_to',p_owner)); end if;
 end loop;
 for item in select value from jsonb_array_elements(p_properties) loop
   if nullif(item->>'key','') is null or nullif(item->>'unit','') is null then raise exception 'Property and unit identity required'; end if;
   perform pg_advisory_xact_lock(hashtextextended(p_org::text||(item->>'key')||(item->>'unit'),0));
   select id into lid from public.leads where org_id=p_org and property_key=item->>'key' and property_unit=item->>'unit' and deleted_at is null for update;
   if lid is null then
     select array_agg(distinct x.id) into candidates from (
       select h.evaluation_lead_id id from public.estimate_households h where h.org_id=p_org and h.parcel_key=item->>'key' and h.unit_key=item->>'unit'
       union select i.lead_id from public.property_evaluation_intakes i join public.estimate_households h on h.org_id=i.org_id and h.id=i.household_id where i.org_id=p_org and h.parcel_key=item->>'key' and h.unit_key=item->>'unit'
     ) x join public.leads l on l.id=x.id and l.org_id=p_org and l.deleted_at is null;
     if cardinality(candidates)>1 then raise exception 'Multiple linked inquiries match this household. Assign the intended inquiry instead.'; end if;
     if cardinality(candidates)=1 then
       lid:=candidates[1];
       update public.leads set property_key=item->>'key',property_unit=item->>'unit' where id=lid and org_id=p_org;
     end if;
   end if;
   if admin_owner and exists(select 1 from public.leads where org_id=p_org and id=lid and is_prelead is not true) then
     raise exception 'Only pre-leads can be assigned to an administrator through this flow';
   end if;
   if lid is null then
     insert into public.leads(org_id,created_by,name,address,service_type,status,source,is_prelead,assigned_to,property_key,property_unit)
     values(p_org,p_actor,left(coalesce(nullif(item->>'address',''),'Property household'),160),item->>'address','hvac','new','property-explorer',true,p_owner,item->>'key',item->>'unit') returning id into lid;
     prior:=null;
   else
     select assigned_to into prior from public.leads where id=lid;
     update public.leads set assigned_to=p_owner where id=lid;
   end if;
   insert into public.property_prospects(org_id,parcel_key,snapshot,retrieved_at,created_by,lead_id)
   values(p_org,item->>'key',item->'snapshot',stamp,p_actor,lid)
   on conflict(org_id,parcel_key) do nothing;
   if prior is distinct from p_owner then update public.lead_tasks set assigned_to=p_owner,assignee_ids=array[p_owner] where org_id=p_org and lead_id=lid and title='Household follow-up' and status='open'; insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata) values(p_org,lid,p_actor,'household_assigned','Household assigned',jsonb_build_object('previous_owner',prior,'assigned_to',p_owner)); end if;
 end loop;
end $$;

create or replace function public.crm_sales_performance(p_org uuid)
returns table(user_id uuid,assigned bigint,contacted bigint,visited bigint,hits bigint,followups bigint,interested bigint,converted bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.workspace_has_permission(p_org,'inbox.view') then raise exception 'Workspace permission required'; end if;
 return query
 with people as (
 select m.user_id from public.organization_members m
 where m.org_id=p_org and m.joined_at is not null and m.role::text='sales'
 and (public.crm_all_households(p_org) or m.user_id=auth.uid())
 ), work as (
 select l.assigned_to,count(*) n,count(*) filter(where l.outreach_status='interested') interested_n
 from public.leads l where l.org_id=p_org and l.deleted_at is null group by l.assigned_to
 ), activity as (
 select a.actor_id,
 count(distinct a.lead_id) filter(where (a.event_type='call_logged' and a.metadata->>'outcome'='Answered') or (a.event_type='text_logged' and a.metadata->>'outcome'='Replied')) contacted_n,
 count(distinct a.lead_id) filter(where a.event_type='visit_logged' and a.metadata->>'outcome'='Completed') visited_n,
 count(distinct a.lead_id) filter(where (a.event_type='call_logged' and a.metadata->>'outcome'='Answered') or (a.event_type='text_logged' and a.metadata->>'outcome'='Replied') or (a.event_type='visit_logged' and a.metadata->>'outcome'='Completed')) hit_n,
 count(distinct a.lead_id) filter(where a.event_type='household_converted') converted_n
 from public.lead_activities a where a.org_id=p_org group by a.actor_id
 ), followups as (
 select l.assigned_to,count(distinct t.id) n from public.lead_tasks t join public.leads l on l.id=t.lead_id and l.org_id=t.org_id
 where t.org_id=p_org and l.deleted_at is null and t.status='open' and t.title='Household follow-up' group by l.assigned_to
 )
 select p.user_id,coalesce(w.n,0),coalesce(a.contacted_n,0),coalesce(a.visited_n,0),coalesce(a.hit_n,0),coalesce(f.n,0),coalesce(w.interested_n,0),coalesce(a.converted_n,0)
 from people p left join work w on w.assigned_to=p.user_id left join activity a on a.actor_id=p.user_id left join followups f on f.assigned_to=p.user_id;
end $$;

commit;
