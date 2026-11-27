-- Apply after 0047. Existing lead-linked tasks keep their foreign key and history.
begin;

create or replace function public.is_workspace_dev(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_org = '33fd5846-363f-4c53-8eb5-dd492c732aaf'
    and auth.uid() in ('ae9f1ffe-19bf-447d-a0a9-e8e98adb279e','c248dde8-24f6-4860-9428-23905aa49cd7')
    and exists(select 1 from public.workspace_super_admins s
      join public.organization_members m using (org_id,user_id)
      join public.organizations o on o.id=s.org_id
      where s.org_id=p_org and s.user_id=auth.uid() and m.joined_at is not null and o.status='active');
$$;
revoke all on function public.is_workspace_dev(uuid) from public,anon;
grant execute on function public.is_workspace_dev(uuid) to authenticated;
drop policy if exists crm_dev_keys on public.organization_api_keys;
create policy crm_dev_keys on public.organization_api_keys as restrictive for all to authenticated
  using (public.is_workspace_dev(org_id)) with check (public.is_workspace_dev(org_id));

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
  if assigned='manager' then return p_permission=any(array['leads.view','leads.create','leads.edit','leads.delete','inbox.view','inbox.qualify','team.view','team.invite','settings.view','proposals.view','proposals.create']); end if;
  if assigned='sales' then return p_permission=any(array['leads.view','leads.create','leads.edit','inbox.view','inbox.qualify','proposals.view']); end if;
  return p_permission=any(array['leads.view','inbox.view','team.view']);
end $$;
revoke all on function public.workspace_has_permission(uuid,text) from public,anon;
grant execute on function public.workspace_has_permission(uuid,text) to authenticated;

-- Co-ownership here grants task linking only. Lead and workspace ownership remain separate.
create table if not exists public.lead_task_coowners (
  org_id uuid not null,
  lead_id uuid not null references public.leads(id) on delete cascade,
  user_id uuid not null,
  primary key (org_id,lead_id,user_id),
  foreign key (org_id,user_id) references public.organization_members(org_id,user_id) on delete cascade
);
create index if not exists task_coowners_by_member on public.lead_task_coowners(org_id,user_id,lead_id);
alter table public.lead_task_coowners enable row level security;
revoke all on public.lead_task_coowners from public,anon,authenticated;
grant select on public.lead_task_coowners to authenticated;
grant all on public.lead_task_coowners to service_role;
drop policy if exists task_coowners_read on public.lead_task_coowners;
create policy task_coowners_read on public.lead_task_coowners for select to authenticated
  using (public.is_org_member(auth.uid(),org_id) and (user_id=auth.uid() or public.has_org_role(auth.uid(),org_id,'admin')));

-- Return only the fields needed by the task picker, including for a co-owner who
-- has no permission to open the full lead. Use the signed-in identity in every check.
create or replace function public.crm_task_targets(p_org uuid,p_search text,p_lead uuid default null)
returns table(id uuid,name text,address text)
language sql stable security definer set search_path='' as $$
  select l.id,l.name,l.address from public.leads l
  where l.org_id=p_org and l.deleted_at is null
    and public.workspace_has_permission(p_org,'leads.edit')
    and (p_lead is null or l.id=p_lead)
    and (p_lead is not null or not l.is_prelead)
    and strpos(lower(l.name),lower(coalesce(p_search,'')))>0
    and (public.crm_can_read_lead(p_org,l.id) or exists(
      select 1 from public.lead_task_coowners c
      where c.org_id=p_org and c.lead_id=l.id and c.user_id=auth.uid()))
  order by l.name,l.id limit 30;
$$;
revoke all on function public.crm_task_targets(uuid,text,uuid) from public,anon;
grant execute on function public.crm_task_targets(uuid,text,uuid) to authenticated;

-- All writes go through an admin-authorized server action. Validate both ends
-- under row locks so concurrent membership changes cannot leave stale grants.
create or replace function public.guard_task_coowner()
returns trigger language plpgsql set search_path='' as $$
begin
  perform 1 from public.leads where id=new.lead_id and org_id=new.org_id and deleted_at is null for key share;
  if not found then raise exception 'Lead unavailable in this workspace.'; end if;
  perform 1 from public.organization_members where org_id=new.org_id and user_id=new.user_id and joined_at is not null for share;
  if not found then raise exception 'Select an active workspace member.'; end if;
  return new;
end $$;
drop trigger if exists guard_task_coowner on public.lead_task_coowners;
create trigger guard_task_coowner before insert or update on public.lead_task_coowners
  for each row execute function public.guard_task_coowner();

alter table public.lead_tasks alter column lead_id drop not null;
create or replace function public.enforce_task_scope()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='UPDATE' and (new.org_id is distinct from old.org_id or new.lead_id is distinct from old.lead_id) then
    raise exception 'Task workspace and linked record cannot be changed.';
  end if;
  if tg_op='UPDATE' and auth.role()='authenticated' and pg_trigger_depth()=1 and new.created_by is distinct from old.created_by then
    raise exception 'Task creator cannot be changed.';
  end if;
  if new.lead_id is not null and not exists(select 1 from public.leads where id=new.lead_id and org_id=new.org_id) then
    raise exception 'Lead does not belong to workspace.';
  end if;
  if new.assigned_to is not null and not public.is_org_member(new.assigned_to,new.org_id) then
    raise exception 'Assignee must be a workspace member.';
  end if;
  if auth.role()='authenticated' and not public.crm_all_households(new.org_id) then
    if tg_op='INSERT' and new.assignee_ids is distinct from array[auth.uid()] then
      raise exception 'You can only create tasks assigned to yourself.' using errcode='42501';
    elsif tg_op='UPDATE' and new.assignee_ids is distinct from old.assignee_ids and pg_trigger_depth()=1 then
      raise exception 'Team assignment permission required.' using errcode='42501';
    end if;
  end if;
  return new;
end $$;

drop policy if exists crm_assigned_task_insert on public.lead_tasks;
create policy crm_assigned_task_insert on public.lead_tasks as restrictive for insert to authenticated
  with check ((lead_id is null or exists(select 1 from public.crm_task_targets(org_id,'',lead_id)))
    and (public.crm_all_households(org_id) or assignee_ids = array[auth.uid()]));
drop policy if exists crm_assigned_task_read on public.lead_tasks;
create policy crm_assigned_task_read on public.lead_tasks as restrictive for select to authenticated
  using (public.crm_can_read_lead(org_id,lead_id) or auth.uid()=any(assignee_ids)
    or (lead_id is null and (created_by=auth.uid() or public.crm_all_households(org_id))));
drop policy if exists crm_assigned_task_update on public.lead_tasks;
create policy crm_assigned_task_update on public.lead_tasks as restrictive for update to authenticated
  using (public.crm_can_read_lead(org_id,lead_id) or auth.uid()=any(assignee_ids)
    or (lead_id is null and (created_by=auth.uid() or public.crm_all_households(org_id))));
drop policy if exists crm_assigned_task_delete on public.lead_tasks;
create policy crm_assigned_task_delete on public.lead_tasks as restrictive for delete to authenticated
  using (public.crm_can_read_lead(org_id,lead_id) or (created_by=auth.uid() and auth.uid()=any(assignee_ids))
    or (lead_id is null and (created_by=auth.uid() or public.crm_all_households(org_id))));

create or replace view public.workspace_notification_feed with (security_invoker = true) as
select n.org_id,n.user_id,n.kind,n.target_id,n.occurred_at,n.read_at,
  case when l.is_prelead then 'Household assigned' else 'Lead assigned' end as title,l.name as detail,l.id as lead_id,null::uuid as room_id
from public.workspace_notifications n join public.leads l
  on n.kind = 'lead' and l.id::text = n.target_id and l.org_id = n.org_id
where l.deleted_at is null
union all
select n.org_id,n.user_id,n.kind,n.target_id,n.occurred_at,n.read_at,
  'Chat mention',coalesce(r.name,'General'),null::uuid,m.room_id
from public.workspace_notifications n join public.chat_messages m
  on n.kind = 'mention' and m.id::text = n.target_id and m.org_id = n.org_id
left join public.chat_rooms r on r.id = m.room_id and r.org_id = m.org_id
where m.deleted_at is null
union all
select n.org_id,n.user_id,'task',n.task_id::text,n.assigned_at,n.read_at,
  'Task assigned',t.title,l.id,null::uuid
from public.task_assignment_notifications n join public.lead_tasks t
  on t.id = n.task_id and t.org_id = n.org_id
left join public.leads l on l.id = t.lead_id and l.org_id = n.org_id and l.deleted_at is null
where t.status = 'open' and (t.lead_id is null or l.id is not null or exists(select 1 from public.crm_task_targets(n.org_id,'',t.lead_id))) and public.can_use_workspace_chat(n.org_id)
union all
select n.org_id,n.user_id,n.kind,n.target_id,n.occurred_at,n.read_at,
  'Support activity',c.subject,null::uuid,null::uuid
from public.workspace_notifications n join public.support_conversations c
  on n.kind = 'support' and c.id::text = n.target_id and c.org_id = n.org_id;
notify pgrst, 'reload schema';
commit;
