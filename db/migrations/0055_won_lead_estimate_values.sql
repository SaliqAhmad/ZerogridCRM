-- Copy a linked estimate into the existing value field when a lead is won.
begin;

create or replace function public.capture_won_lead_estimate_value()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.estimated_value := public.lead_saved_estimate_value(new.org_id, new.id);
  return new;
end;
$$;

revoke all on function public.capture_won_lead_estimate_value()
  from public, anon, authenticated;

drop trigger if exists capture_won_lead_estimate_value on public.leads;
create trigger capture_won_lead_estimate_value
before update of status on public.leads
for each row
when (new.status = 'won' and not new.is_prelead and new.deleted_at is null
  and new.estimated_value is null)
execute function public.capture_won_lead_estimate_value();

with missing_values as materialized (
  select id, org_id, public.lead_saved_estimate_value(org_id, id) as value
  from public.leads
  where status = 'won' and not is_prelead and deleted_at is null and estimated_value is null
)
update public.leads l
set estimated_value = m.value
from missing_values m
where l.id = m.id and l.org_id = m.org_id and m.value is not null
  and l.status = 'won' and not l.is_prelead and l.deleted_at is null and l.estimated_value is null;

commit;
