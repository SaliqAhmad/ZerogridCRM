-- Run in your target Supabase SQL Editor. Existing deadlines and task statuses are preserved.
-- Permit tasks without a deadline; existing RLS and task-scope rules remain in force.
begin;
alter table public.lead_tasks alter column due_date drop not null;
comment on column public.lead_tasks.due_date is 'Optional deadline. NULL means the task has no deadline.';
commit;
