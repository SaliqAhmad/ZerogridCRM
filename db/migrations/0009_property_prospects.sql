-- Run manually in Supabase SQL Editor. No existing lead data is changed.
begin;
create table if not exists public.property_prospects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  parcel_key text not null check (length(parcel_key) between 1 and 250),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  retrieved_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  lead_id uuid references public.leads(id) on delete set null,
  unique(org_id, parcel_key)
);
create index if not exists property_prospects_org_created on public.property_prospects(org_id, created_at desc);
alter table public.property_prospects enable row level security;
-- All access goes through authenticated, org-scoped server functions which check
-- active membership + inbox.view/inbox.qualify (and leads.edit for linking).
revoke all on public.property_prospects from public, anon, authenticated;
grant all on public.property_prospects to service_role;
commit;
