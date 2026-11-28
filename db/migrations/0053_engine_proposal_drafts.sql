create table if not exists public.engine_proposal_drafts (
  org_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  option text not null check (option in ('dual_fuel', 'full_electric')),
  draft jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (org_id, lead_id, option)
);

alter table public.engine_proposal_drafts enable row level security;
revoke all on public.engine_proposal_drafts from anon, authenticated;
grant select, insert, update on public.engine_proposal_drafts to service_role;
