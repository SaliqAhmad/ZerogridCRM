begin;

create table if not exists public.training_progress (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id text not null,
  course_version text not null,
  viewed_modules jsonb not null default '{}'::jsonb check (jsonb_typeof(viewed_modules) = 'object'),
  review_modules text[] not null default '{}',
  updated_at timestamptz not null default now(),
  unique (org_id, user_id, course_id, course_version)
);

create index if not exists training_progress_org_user_idx
  on public.training_progress (org_id, user_id);

create table if not exists public.training_attempts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id text not null,
  course_version text not null,
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted')),
  rep_name text not null,
  rep_email text not null,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  duration_seconds integer,
  assigned_questions jsonb not null default '[]'::jsonb check (jsonb_typeof(assigned_questions) = 'array'),
  attempt_number integer,
  pass_count_to_date integer,
  score_correct integer,
  score_total integer,
  score_percent integer,
  pass_percent integer not null default 80,
  passed boolean,
  module_results jsonb not null default '[]'::jsonb check (jsonb_typeof(module_results) = 'array'),
  questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array'),
  created_at timestamptz not null default now()
);

create index if not exists training_attempts_org_user_course_idx
  on public.training_attempts (org_id, user_id, course_id, submitted_at desc);

create index if not exists training_attempts_org_course_idx
  on public.training_attempts (org_id, course_id, submitted_at desc);

alter table public.training_progress enable row level security;
alter table public.training_attempts enable row level security;

revoke all on public.training_progress from public, anon, authenticated;
revoke all on public.training_attempts from public, anon, authenticated;

grant all on public.training_progress to service_role;
grant all on public.training_attempts to service_role;

notify pgrst, 'reload schema';

commit;
