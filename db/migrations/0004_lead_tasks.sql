-- Additive: tasks attached to leads, with an assignee and a due date.
do $$ begin
  create type public.task_status as enum ('open', 'done');
exception when duplicate_object then null; end $$;

create table if not exists public.lead_tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  due_date date not null,
  assigned_to uuid references auth.users(id) on delete set null,
  status public.task_status not null default 'open',
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

grant select, insert, update, delete on public.lead_tasks to authenticated;
grant all on public.lead_tasks to service_role;

alter table public.lead_tasks enable row level security;

create index if not exists idx_lead_tasks_org_assignee_due on public.lead_tasks(org_id, assigned_to, status, due_date);
create index if not exists idx_lead_tasks_lead on public.lead_tasks(lead_id);

drop trigger if exists set_updated_at on public.lead_tasks;
create trigger set_updated_at before update on public.lead_tasks
  for each row execute function public.set_updated_at();

-- Same org-scope guard as notes/activities: the lead must belong to the task's org.
create or replace function public.enforce_task_scope()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.org_id <> old.org_id or new.lead_id <> old.lead_id) then
    raise exception 'task org/lead cannot be changed';
  end if;
  if not exists (select 1 from public.leads l where l.id = new.lead_id and l.org_id = new.org_id) then
    raise exception 'lead does not belong to org';
  end if;
  if new.assigned_to is not null and not public.is_org_member(new.assigned_to, new.org_id) then
    raise exception 'assignee must be an org member';
  end if;
  return new;
end $$;

drop trigger if exists enforce_task_scope on public.lead_tasks;
create trigger enforce_task_scope before insert or update on public.lead_tasks
  for each row execute function public.enforce_task_scope();

drop policy if exists "tasks readable by org members" on public.lead_tasks;
create policy "tasks readable by org members"
on public.lead_tasks for select to authenticated
using (public.is_org_member(auth.uid(), org_id));

drop policy if exists "tasks insertable by org members" on public.lead_tasks;
create policy "tasks insertable by org members"
on public.lead_tasks for insert to authenticated
with check (public.is_org_member(auth.uid(), org_id) and created_by = auth.uid());

drop policy if exists "tasks updatable by org members" on public.lead_tasks;
create policy "tasks updatable by org members"
on public.lead_tasks for update to authenticated
using (public.is_org_member(auth.uid(), org_id))
with check (public.is_org_member(auth.uid(), org_id));

drop policy if exists "tasks deletable by creator or admin" on public.lead_tasks;
create policy "tasks deletable by creator or admin"
on public.lead_tasks for delete to authenticated
using (public.is_org_member(auth.uid(), org_id)
  and (created_by = auth.uid() or public.has_org_role(auth.uid(), org_id, 'admin')));
