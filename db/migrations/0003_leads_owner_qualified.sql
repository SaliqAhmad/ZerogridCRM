-- Additive: "qualified" status, lead owner, and filter indexes.
do $$ begin
  alter type public.lead_status add value if not exists 'qualified' after 'contacted';
exception when duplicate_object then null; end $$;

alter table public.leads
  add column if not exists assigned_to uuid references auth.users(id) on delete set null;

create index if not exists idx_leads_org_assigned on public.leads(org_id, assigned_to);
create index if not exists idx_leads_org_service on public.leads(org_id, service_type);
