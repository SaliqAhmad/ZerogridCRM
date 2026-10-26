-- Additive: capture why a lead was marked as lost.
alter table public.leads
  add column if not exists lost_reason text;

comment on column public.leads.lost_reason is 'Optional free-text reason recorded when the lead status is set to lost.';
