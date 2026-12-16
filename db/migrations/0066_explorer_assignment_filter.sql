-- One bounded lookup for the map's owner/stage filters. Caller RLS applies on every table.
create or replace function public.explorer_assignment_filter(
  p_org_id uuid, p_keys text[], p_mine boolean
) returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with requested as (
    select distinct k from unnest(p_keys) as q(k)
    where cardinality(p_keys) between 1 and 800 and length(k) between 1 and 250
  ), links as (
    select r.k, l.id
    from requested r join public.leads l on l.property_key = r.k
    where l.org_id = p_org_id and l.deleted_at is null
    union
    select r.k, e.evaluation_lead_id
    from requested r join public.estimate_households e on e.parcel_key = r.k
    where e.org_id = p_org_id and e.evaluation_lead_id is not null
    union
    select r.k, p.lead_id
    from requested r join public.property_prospects p on p.parcel_key = r.k
    where p.org_id = p_org_id and p.lead_id is not null
  )
  select coalesce(jsonb_agg(jsonb_build_array(links.k, l.assigned_to, l.is_prelead)), '[]'::jsonb)
  from links join public.leads l on l.id = links.id
  where l.org_id = p_org_id and l.deleted_at is null
    and (not p_mine or l.assigned_to = auth.uid());
$$;

revoke all on function public.explorer_assignment_filter(uuid, text[], boolean) from public, anon;
grant execute on function public.explorer_assignment_filter(uuid, text[], boolean) to authenticated;
