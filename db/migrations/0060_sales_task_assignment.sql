-- Apply after 0059. The existing assignee trigger validates active workspace
-- members and the notification trigger continues to notify new assignees.
begin;

create or replace function public.enforce_task_scope()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.org_id is distinct from old.org_id or new.lead_id is distinct from old.lead_id) then
    raise exception 'Task workspace and linked record cannot be changed.';
  end if;
  if tg_op = 'UPDATE' and auth.role() = 'authenticated' and pg_trigger_depth() = 1
     and new.created_by is distinct from old.created_by then
    raise exception 'Task creator cannot be changed.';
  end if;
  if new.lead_id is not null and not exists (
    select 1 from public.leads where id = new.lead_id and org_id = new.org_id
  ) then
    raise exception 'Lead does not belong to workspace.';
  end if;
  if new.assigned_to is not null and not public.is_org_member(new.assigned_to, new.org_id) then
    raise exception 'Assignee must be a workspace member.';
  end if;
  if tg_op = 'UPDATE' and auth.role() = 'authenticated' and pg_trigger_depth() = 1
     and not public.crm_all_households(new.org_id) then
    if old.created_by is distinct from auth.uid()
       and row(new.id, new.title, new.due_date, new.assigned_to, new.assignee_ids, new.created_at)
           is distinct from row(old.id, old.title, old.due_date, old.assigned_to, old.assignee_ids, old.created_at) then
      raise exception 'Only the task creator or a workspace admin can edit task details.' using errcode = '42501';
    end if;
    if new.assignee_ids is distinct from old.assignee_ids and cardinality(new.assignee_ids) = 0 then
      raise exception 'Choose at least one assignee.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

drop policy if exists crm_assigned_task_insert on public.lead_tasks;
create policy crm_assigned_task_insert on public.lead_tasks as restrictive for insert to authenticated
  with check (
    public.workspace_has_permission(org_id, 'leads.edit')
    and created_by = auth.uid()
    and (public.crm_all_households(org_id) or cardinality(assignee_ids) > 0)
    and (lead_id is null or exists (select 1 from public.crm_task_targets(org_id, '', lead_id)))
  );

drop policy if exists crm_assigned_task_read on public.lead_tasks;
create policy crm_assigned_task_read on public.lead_tasks as restrictive for select to authenticated
  using (
    public.crm_all_households(org_id) or assignee_ids @> array[auth.uid()]
    or (created_by = auth.uid() and public.workspace_has_permission(org_id, 'leads.edit'))
  );

drop policy if exists crm_assigned_task_update on public.lead_tasks;
create policy crm_assigned_task_update on public.lead_tasks as restrictive for update to authenticated
  using (
    public.workspace_has_permission(org_id, 'leads.edit')
    and (public.crm_all_households(org_id) or created_by = auth.uid() or assignee_ids @> array[auth.uid()])
  )
  with check (
    public.workspace_has_permission(org_id, 'leads.edit')
    and (public.crm_all_households(org_id) or created_by = auth.uid() or assignee_ids @> array[auth.uid()])
  );

drop policy if exists crm_assigned_task_delete on public.lead_tasks;
create policy crm_assigned_task_delete on public.lead_tasks as restrictive for delete to authenticated
  using (
    public.workspace_has_permission(org_id, 'leads.edit')
    and (public.crm_all_households(org_id) or created_by = auth.uid())
  );

commit;
