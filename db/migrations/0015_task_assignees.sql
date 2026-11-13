begin;
alter table public.lead_tasks add column if not exists assignee_ids uuid[] not null default '{}';
update public.lead_tasks set assignee_ids = array[assigned_to]
  where assigned_to is not null and cardinality(assignee_ids) = 0;
create index if not exists lead_tasks_assignee_ids on public.lead_tasks using gin(assignee_ids);

create or replace function public.sync_lead_task_assignees()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  previous uuid[] := '{}';
  member_id uuid;
begin
  if tg_op = 'INSERT' then
    if cardinality(new.assignee_ids) = 0 and new.assigned_to is not null then
      new.assignee_ids := array[new.assigned_to];
    end if;
  else
    previous := old.assignee_ids;
    if new.assignee_ids = previous and new.assigned_to is distinct from old.assigned_to then
      new.assignee_ids := array_remove(previous, old.assigned_to);
      if new.assigned_to is not null then
        new.assignee_ids := array_prepend(new.assigned_to, new.assignee_ids);
      end if;
    end if;
  end if;
  if new.assignee_ids is null or cardinality(new.assignee_ids) > 50
    or array_position(new.assignee_ids, null) is not null then
    raise exception 'Invalid task assignees' using errcode = '23514';
  end if;
  new.assignee_ids := array(
    select id from unnest(new.assignee_ids) with ordinality as picked(id, position)
    group by id order by min(position)
  );
  foreach member_id in array new.assignee_ids loop
    if not (member_id = any(previous)) then
      perform 1 from public.organization_members m
        where m.org_id = new.org_id and m.user_id = member_id and m.joined_at is not null
        for key share;
      if not found then
        raise exception 'Assignees must be active members of this workspace' using errcode = '23514';
      end if;
    end if;
  end loop;
  new.assigned_to := new.assignee_ids[1];
  return new;
end;
$$;
revoke all on function public.sync_lead_task_assignees() from public, anon, authenticated;
drop trigger if exists a_sync_lead_task_assignees on public.lead_tasks;
create trigger a_sync_lead_task_assignees before insert or update of assignee_ids, assigned_to
  on public.lead_tasks for each row execute function public.sync_lead_task_assignees();

create or replace function public.clear_removed_task_assignee()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.lead_tasks set assignee_ids = array_remove(assignee_ids, old.user_id)
    where org_id = old.org_id and assignee_ids @> array[old.user_id];
  return old;
end;
$$;
revoke all on function public.clear_removed_task_assignee() from public, anon, authenticated;
drop trigger if exists clear_removed_task_assignee on public.organization_members;
create trigger clear_removed_task_assignee after delete on public.organization_members
  for each row execute function public.clear_removed_task_assignee();

create table if not exists public.task_assignment_notifications (
  task_id uuid not null references public.lead_tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  assigned_at timestamptz not null default clock_timestamp(),
  read_at timestamptz,
  primary key (task_id, user_id)
);
create index if not exists task_assignment_notifications_unread
  on public.task_assignment_notifications (org_id, user_id) where read_at is null;
alter table public.task_assignment_notifications enable row level security;
revoke all on public.task_assignment_notifications from public, anon, authenticated;
grant select, update (read_at) on public.task_assignment_notifications to authenticated;
drop policy if exists own_task_assignment_alert on public.task_assignment_notifications;
create policy own_task_assignment_alert on public.task_assignment_notifications to authenticated
  using (user_id = auth.uid() and public.is_org_member(auth.uid(), org_id))
  with check (user_id = auth.uid() and public.is_org_member(auth.uid(), org_id));

create or replace function public.notify_new_task_assignees()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  previous uuid[] := '{}';
begin
  if tg_op = 'UPDATE' then previous := old.assignee_ids; end if;
  if previous = new.assignee_ids then return new; end if;
  delete from public.task_assignment_notifications
    where task_id = new.id and not (user_id = any(new.assignee_ids));
  insert into public.task_assignment_notifications(task_id, user_id, org_id)
    select new.id, member_id, new.org_id
    from unnest(new.assignee_ids) as added(member_id)
    where not (member_id = any(previous))
    on conflict (task_id, user_id) do update set read_at = null, assigned_at = clock_timestamp();
  return new;
end;
$$;
revoke all on function public.notify_new_task_assignees() from public, anon, authenticated;
drop trigger if exists notify_new_task_assignees on public.lead_tasks;
create trigger notify_new_task_assignees after insert or update of assignee_ids, assigned_to
  on public.lead_tasks for each row execute function public.notify_new_task_assignees();
notify pgrst, 'reload schema';
commit;
