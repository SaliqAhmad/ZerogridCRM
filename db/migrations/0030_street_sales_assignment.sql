-- Apply after 0029. Reuse existing household ownership, notifications and audit events.
begin;
create or replace function public.crm_sales_assignment_matches(p_org uuid,p_keys text[])
returns table(key text,unit text,id uuid,is_prelead boolean,assigned_to uuid,status text)
language sql stable security definer set search_path='' as $$
  with identities as (
    select l.property_key k,l.property_unit u,l.id lid from public.leads l
      where l.org_id=p_org and l.property_key=any(p_keys)
    union
    select h.parcel_key,h.unit_key,h.evaluation_lead_id from public.estimate_households h
      where h.org_id=p_org and h.parcel_key=any(p_keys)
    union
    select h.parcel_key,h.unit_key,i.lead_id from public.estimate_households h
      join public.property_evaluation_intakes i on i.org_id=h.org_id and i.household_id=h.id
      where h.org_id=p_org and h.parcel_key=any(p_keys)
    union
    select h.parcel_key,h.unit_key,i.evaluation_lead_id from public.estimate_households h
      join public.property_evaluation_intakes i on i.org_id=h.org_id and i.household_id=h.id
      where h.org_id=p_org and h.parcel_key=any(p_keys)
  ) select distinct x.k,x.u,l.id,l.is_prelead,l.assigned_to,l.status::text from identities x
    join public.leads l on l.org_id=p_org and l.id=x.lid and l.deleted_at is null;
$$;
revoke all on function public.crm_sales_assignment_matches(uuid,text[]) from public,anon,authenticated;
grant execute on function public.crm_sales_assignment_matches(uuid,text[]) to service_role;

create or replace function public.crm_assign_sales_batch(p_org uuid,p_actor uuid,p_groups jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare g jsonb; prop jsonb; total int:=0; ids uuid[];
begin
  if jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups)=0 or jsonb_array_length(p_groups)>100 then raise exception 'Invalid assignment'; end if;
  perform 1 from public.organizations where id=p_org and status='active' for no key update;
  if not found then raise exception 'Workspace unavailable'; end if;
  for g in select value from jsonb_array_elements(p_groups) loop
    if jsonb_typeof(g->'leadIds') is distinct from 'array' or jsonb_typeof(g->'properties') is distinct from 'array' then raise exception 'Invalid assignment group'; end if;
    total:=total+jsonb_array_length(g->'leadIds')+jsonb_array_length(g->'properties');
  end loop;
  if total is null or total<1 or total>500 then raise exception 'Select 1-500 households'; end if;
  for g in select value from jsonb_array_elements(p_groups) loop
    select coalesce(array_agg(value::uuid),'{}'::uuid[]) into ids from jsonb_array_elements_text(g->'leadIds');
    -- A street preview must not reassign a household converted or changed meanwhile.
    if g->>'preleadOnly'='true' then
      perform 1 from public.leads l where l.org_id=p_org and l.id=any(ids) order by l.id for update;
      for prop in select value from jsonb_array_elements(g->'properties') order by value->>'key',value->>'unit' loop
        perform pg_advisory_xact_lock(hashtextextended(p_org::text||(prop->>'key')||(prop->>'unit'),0));
      end loop;
      if exists(select 1 from public.leads l where l.org_id=p_org and l.id=any(ids)
        and (not l.is_prelead or l.status::text='lost' or l.deleted_at is not null
          or l.assigned_to is distinct from (g->'expectedOwners'->>l.id::text)::uuid)) then
        raise exception 'Street assignments changed. Refresh the preview.';
      end if;
      if exists(select 1 from public.crm_sales_assignment_matches(p_org,
        array(select value->>'key' from jsonb_array_elements(g->'properties'))) m
        join jsonb_array_elements(g->'properties') p on p->>'key'=m.key and p->>'unit'=m.unit) then
        raise exception 'Street households changed. Refresh the preview.';
      end if;
    end if;
    perform public.crm_assign_households(p_org,p_actor,(g->>'owner')::uuid,ids,g->'properties');
  end loop;
end $$;
revoke all on function public.crm_assign_sales_batch(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.crm_assign_sales_batch(uuid,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
