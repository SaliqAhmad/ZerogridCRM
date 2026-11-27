begin;

create function public.check_member_removal(p_org uuid, p_actor uuid, p_target uuid)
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

create function public.member_removal_impact(p_org uuid, p_actor uuid, p_target uuid)
returns jsonb language plpgsql set search_path='' as $$
declare
  leads jsonb;
  tasks jsonb;
  replacements jsonb;
begin
  perform public.check_member_removal(p_org,p_actor,p_target);
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'name',name,'isPrelead',is_prelead,'archived',deleted_at is not null,
    'updatedAt',updated_at
  ) order by id),'[]'::jsonb) into leads
  from public.leads where org_id=p_org and assigned_to=p_target;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'title',title,'status',status,'assignees',assignee_ids,'updatedAt',updated_at
  ) order by id),'[]'::jsonb) into tasks
  from public.lead_tasks where org_id=p_org and
    (assigned_to=p_target or assignee_ids @> array[p_target]);
  select coalesce(jsonb_agg(jsonb_build_object(
    'userId',m.user_id,'name',coalesce(nullif(p.full_name,''),u.email,'Team member')
  ) order by m.user_id),'[]'::jsonb) into replacements
  from public.organization_members m join auth.users u on u.id=m.user_id
  left join public.profiles p on p.id=m.user_id
  where m.org_id=p_org and m.user_id<>p_target and m.joined_at is not null;
  return jsonb_build_object(
    'leadCount',jsonb_array_length(leads),
    'preleadCount',(select count(*) from jsonb_array_elements(leads) item where (item->>'isPrelead')::boolean),
    'taskCount',jsonb_array_length(tasks),
    'openTaskCount',(select count(*) from jsonb_array_elements(tasks) item where item->>'status'='open'),
    'revision',md5(leads::text || tasks::text),
    'leads',(select coalesce(jsonb_agg(item),'[]'::jsonb) from
      (select item from jsonb_array_elements(leads) item limit 50) limited),
    'tasks',(select coalesce(jsonb_agg(item - 'assignees'),'[]'::jsonb) from
      (select item from jsonb_array_elements(tasks) item limit 50) limited),
    'replacements',replacements
  );
end;
$$;

create function public.remove_workspace_member(
  p_org uuid, p_actor uuid, p_target uuid, p_replacement uuid, p_revision text
)
returns jsonb language plpgsql set search_path='' as $$
declare
  impact jsonb;
  member_id uuid;
  invited_email text;
  account_email text;
begin
  -- Role changes and invitation acceptance use the same organization-first lock.
  perform 1 from public.organizations where id=p_org and status='active' for update;
  if not found then raise exception 'Workspace unavailable.'; end if;
  perform 1 from public.organization_members
    where org_id=p_org and user_id in (p_actor,p_target,p_replacement)
    order by user_id for update;
  perform public.check_member_removal(p_org,p_actor,p_target);
  perform 1 from public.leads where org_id=p_org and assigned_to=p_target order by id for update;
  perform 1 from public.lead_tasks where org_id=p_org and
    (assigned_to=p_target or assignee_ids @> array[p_target]) order by id for update;
  impact := public.member_removal_impact(p_org,p_actor,p_target);
  if p_revision is null or p_revision<>impact->>'revision' then
    raise exception 'Assignments changed. Refresh the removal preview before trying again.' using errcode='40001';
  end if;
  if (impact->>'leadCount')::int + (impact->>'taskCount')::int > 0 and p_replacement is null then
    raise exception 'Choose a replacement member for the assigned work.' using errcode='23514';
  end if;
  if p_replacement is not null and (p_replacement=p_target or not exists(
    select 1 from public.organization_members where org_id=p_org and user_id=p_replacement and joined_at is not null
  )) then raise exception 'Choose an active replacement member in this workspace.' using errcode='23514'; end if;

  select m.id,m.invited_email,u.email into member_id,invited_email,account_email
    from public.organization_members m join auth.users u on u.id=m.user_id
    where m.org_id=p_org and m.user_id=p_target;

  with transferred as (
    update public.leads set assigned_to=p_replacement
      where org_id=p_org and assigned_to=p_target
      returning id
  )
  insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
    select p_org,id,p_actor,'lead_updated','Owner transferred during team member removal',
      jsonb_build_object('previous_owner',p_target,'assigned_to',p_replacement)
    from transferred;
  update public.lead_tasks set
    assignee_ids=case when p_target=any(assignee_ids)
      then array_replace(assignee_ids,p_target,p_replacement)
      else array_append(assignee_ids,p_replacement) end,
    assigned_to=p_replacement
    where org_id=p_org and (assigned_to=p_target or assignee_ids @> array[p_target]);

  update public.organization_invitations set revoked_at=now()
    where org_id=p_org and accepted_at is null and revoked_at is null
      and email in (lower(account_email),lower(invited_email));
  delete from public.organization_members where id=member_id and org_id=p_org and user_id=p_target;
  update public.organizations set theme=coalesce(theme,'{}'::jsonb)
    #- array['member_roles',p_target::text]
    #- array['proposal_access',p_target::text]
    #- array['admin_proposal_access',p_target::text]
    where id=p_org;
  delete from public.workspace_notifications where org_id=p_org and user_id=p_target;
  delete from public.task_assignment_notifications where org_id=p_org and user_id=p_target;
  insert into public.audit_log(org_id,actor_id,action,target_table,target_id,metadata)
    values(p_org,p_actor,'member.work_transferred','organization_members',member_id,
      jsonb_build_object('user_id',p_target,'replacement',p_replacement,
        'leads_transferred',impact->'leadCount','tasks_transferred',impact->'taskCount'));
  return jsonb_build_object('leadsTransferred',impact->'leadCount','tasksTransferred',impact->'taskCount');
end;
$$;

-- Prevent an assignment racing removal from restoring a departed owner.
create function public.validate_lead_member_assignment()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.assigned_to is null then return new; end if;
  if tg_op='UPDATE' and new.assigned_to is not distinct from old.assigned_to then return new; end if;
  perform 1 from public.organization_members
    where org_id=new.org_id and user_id=new.assigned_to and joined_at is not null for key share;
  if not found then raise exception 'Choose an active workspace member as the owner.' using errcode='23514'; end if;
  return new;
end;
$$;
create trigger zzz_validate_lead_member_assignment before insert or update of assigned_to on public.leads
  for each row execute function public.validate_lead_member_assignment();

revoke all on function public.check_member_removal(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.member_removal_impact(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.remove_workspace_member(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.validate_lead_member_assignment() from public,anon,authenticated;
grant execute on function public.check_member_removal(uuid,uuid,uuid) to service_role;
grant execute on function public.member_removal_impact(uuid,uuid,uuid) to service_role;
grant execute on function public.remove_workspace_member(uuid,uuid,uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
