-- Apply after 0058 so retired roles cannot inherit team-wide access.
begin;

drop policy if exists crm_assigned_task_read on public.lead_tasks;
create policy crm_assigned_task_read on public.lead_tasks
  as restrictive for select to authenticated
  using (public.crm_all_households(org_id) or assignee_ids @> array[auth.uid()]);

drop policy if exists crm_assigned_task_update on public.lead_tasks;
create policy crm_assigned_task_update on public.lead_tasks
  as restrictive for update to authenticated
  using (public.crm_all_households(org_id) or assignee_ids @> array[auth.uid()])
  with check (public.crm_all_households(org_id) or assignee_ids @> array[auth.uid()]);

drop policy if exists crm_assigned_task_delete on public.lead_tasks;
create policy crm_assigned_task_delete on public.lead_tasks
  as restrictive for delete to authenticated
  using (
    public.crm_all_households(org_id)
    or (created_by = auth.uid() and assignee_ids @> array[auth.uid()])
  );

-- Historical task audit entries contain titles and cannot be matched to task IDs.
drop policy if exists crm_team_task_activity_read on public.lead_activities;
create policy crm_team_task_activity_read on public.lead_activities
  as restrictive for select to authenticated
  using (
    event_type not in ('task_created', 'task_completed', 'task_updated', 'task_deleted')
    or public.crm_all_households(org_id)
  );

commit;
