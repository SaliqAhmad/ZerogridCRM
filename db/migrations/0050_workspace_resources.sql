begin;
create table if not exists public.workspace_resources (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  links jsonb not null default '[]'::jsonb check (jsonb_typeof(links) = 'array'),
  revision uuid not null default gen_random_uuid()
);
alter table public.workspace_resources enable row level security;
revoke all on public.workspace_resources from public, anon, authenticated;
grant all on public.workspace_resources to service_role;
notify pgrst, 'reload schema';
commit;
