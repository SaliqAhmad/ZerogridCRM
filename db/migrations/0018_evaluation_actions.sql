begin;

alter table public.estimate_households
  add column if not exists archived_at timestamptz,
  add column if not exists evaluation_lead_id uuid references public.leads(id) on delete set null;
alter table public.property_evaluation_intakes
  add column if not exists archived_at timestamptz,
  add column if not exists evaluation_lead_id uuid references public.leads(id) on delete set null;
grant update (archived_at) on public.estimate_households to service_role;

create or replace function public.carry_evaluation_actions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.household_id is null or new.household_id is not distinct from old.household_id then
    return new;
  end if;
  update public.estimate_households h
    set archived_at = coalesce(h.archived_at, new.archived_at),
        evaluation_lead_id = coalesce(h.evaluation_lead_id, new.evaluation_lead_id)
    where h.org_id = new.org_id and h.id = new.household_id
      and (h.evaluation_lead_id is null or new.evaluation_lead_id is null
        or h.evaluation_lead_id = new.evaluation_lead_id);
  if not found then raise exception 'The household is already linked to another lead'; end if;
  -- The original inquiry stays attached. A parcel intake may later be used for another unit.
  if new.lead_id is null then
    new.archived_at := null;
    new.evaluation_lead_id := null;
  end if;
  return new;
end;
$$;
revoke all on function public.carry_evaluation_actions() from public, anon, authenticated;
drop trigger if exists carry_evaluation_actions on public.property_evaluation_intakes;
create trigger carry_evaluation_actions before update of household_id on public.property_evaluation_intakes
for each row execute function public.carry_evaluation_actions();

create or replace view public.property_evaluation_queue with (security_invoker = true) as
select h.org_id, h.id, 'completed'::text as status,
       h.parcel_snapshot #>> '{properties,address}' as address,
       h.parcel_snapshot #>> '{properties,town}' as town,
       h.unit_label as label, h.updated_at, v.payload #>> '{inputs,scope}' as system,
       h.archived_at
from public.estimate_households h
join public.household_estimate_versions v
  on v.org_id = h.org_id and v.household_id = h.id and v.version = h.latest_version
union all
select i.org_id, i.id, 'pending'::text,
       coalesce(i.parcel_snapshot #>> '{properties,address}', l.address),
       i.parcel_snapshot #>> '{properties,town}', l.name, i.updated_at, null::text, i.archived_at
from public.property_evaluation_intakes i
left join public.leads l on l.org_id = i.org_id and l.id = i.lead_id
where i.household_id is null and (i.lead_id is null or (l.id is not null and l.deleted_at is null))
  and (i.lead_id is not null or i.archived_at is not null or i.evaluation_lead_id is not null or not exists (
    select 1 from public.estimate_households h
    where h.org_id = i.org_id and h.parcel_key = i.parcel_key and h.latest_version > 0
  ));
revoke all on public.property_evaluation_queue from public, anon, authenticated;
grant select on public.property_evaluation_queue to service_role;

create or replace function public.move_evaluation_to_leads(
  p_org uuid, p_kind text, p_id uuid, p_actor uuid, p_workflow text, p_stage jsonb,
  p_name text, p_email text, p_phone text, p_existing uuid, p_allow_create boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  linked uuid;
  original uuid;
  archived timestamptz;
  site_address text;
  matches jsonb;
  chosen public.leads;
  created boolean := false;
  converted boolean := false;
begin
  -- Serialize handoffs in the organization, including concurrent retries.
  perform 1 from public.organizations where id = p_org and status = 'active' for no key update;
  if not found then raise exception 'Evaluation is unavailable'; end if;
  if p_kind = 'household' then
    select h.evaluation_lead_id, h.archived_at,
      concat_ws(', ', h.parcel_snapshot #>> '{properties,address}', h.parcel_snapshot #>> '{properties,town}',
        nullif(concat_ws(' ', 'MA', h.parcel_snapshot #>> '{properties,zip}'), 'MA')),
      (select i.lead_id from public.property_evaluation_intakes i
       join public.leads l on l.id = i.lead_id and l.org_id = i.org_id and l.deleted_at is null
       where i.org_id = p_org and i.household_id = h.id order by i.created_at, i.id limit 1)
      into linked, archived, site_address, original
    from public.estimate_households h where h.id = p_id and h.org_id = p_org and h.latest_version > 0 for update;
  elsif p_kind = 'intake' then
    select i.evaluation_lead_id, i.archived_at, i.lead_id,
      concat_ws(', ', i.parcel_snapshot #>> '{properties,address}', i.parcel_snapshot #>> '{properties,town}',
        nullif(concat_ws(' ', 'MA', i.parcel_snapshot #>> '{properties,zip}'), 'MA'))
      into linked, archived, original, site_address
    from public.property_evaluation_intakes i
    where i.id = p_id and i.org_id = p_org and i.household_id is null for update;
  else
    raise exception 'Evaluation is unavailable';
  end if;
  if not found then raise exception 'Evaluation changed. Reopen it and try again.'; end if;
  if archived is not null then raise exception 'Restore this evaluation before moving it to Leads.'; end if;

  if linked is not null then
    perform 1 from public.leads where id = linked and org_id = p_org and deleted_at is null;
    if found then return jsonb_build_object('leadId', linked); end if;
  end if;
  if original is not null then
    select * into chosen from public.leads where id = original and org_id = p_org and deleted_at is null for update;
    if not found then raise exception 'The original inquiry is unavailable.'; end if;
  else
    -- Match organization + email or phone, including stored phone formatting.
    select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) into matches
    from (select id, name, address, is_prelead as "isPrelead", is_prelead and status = 'lost' as archived
          from public.leads
          where org_id = p_org and deleted_at is null and
            ((p_email is not null and lower(btrim(email)) = p_email) or
             (p_phone is not null and regexp_replace(phone, '[^0-9]', '', 'g') = p_phone))
          order by created_at desc, id limit 10) m;
    if p_existing is not null then
      select * into chosen from public.leads where id = p_existing and org_id = p_org and deleted_at is null
        and ((p_email is not null and lower(btrim(email)) = p_email) or
             (p_phone is not null and regexp_replace(phone, '[^0-9]', '', 'g') = p_phone)) for update;
      if not found then raise exception 'The matching lead changed. Check the contact details again.'; end if;
    elsif jsonb_array_length(matches) > 0 then
      return jsonb_build_object('matches', matches);
    else
      if not p_allow_create then raise exception 'You do not have permission to create a lead.'; end if;
      if p_name is null or (p_email is null and p_phone is null) then raise exception 'Enter a contact name and email or phone.'; end if;
      insert into public.leads (org_id, created_by, name, email, phone, address, service_type, status, source)
        values (p_org, p_actor, p_name, p_email, p_phone, nullif(site_address, ''), 'hvac', 'new', 'pre-lead')
        returning * into chosen;
      created := true;
    end if;
  end if;

  if chosen.is_prelead then
    if chosen.status = 'lost' then raise exception 'The matching inquiry is archived.'; end if;
    if not public.convert_prelead_workflow(
      p_org, chosen.id, p_workflow, p_stage, 'qualified', chosen.assigned_to, null
    ) then raise exception 'Could not qualify the inquiry.'; end if;
    converted := true;
  end if;
  if created then
    update public.leads set source = 'property-explorer' where id = chosen.id and org_id = p_org;
  end if;
  if p_kind = 'household' then
    update public.estimate_households set evaluation_lead_id = chosen.id where id = p_id and org_id = p_org;
  else
    update public.property_evaluation_intakes set evaluation_lead_id = chosen.id where id = p_id and org_id = p_org;
  end if;
  insert into public.lead_activities(org_id, lead_id, actor_id, event_type, description, metadata)
    values (p_org, chosen.id, p_actor,
      case when created then 'lead_created' when converted then 'lead_qualified' else 'evaluation_linked' end,
      case when created then 'Lead created from property evaluation'
           when converted then 'Inquiry moved to Leads from property evaluation'
           else 'Property evaluation linked' end,
      jsonb_build_object('evaluation_id', p_id, 'evaluation_kind', p_kind));
  return jsonb_build_object('leadId', chosen.id);
end;
$$;
revoke all on function public.move_evaluation_to_leads(uuid,text,uuid,uuid,text,jsonb,text,text,text,uuid,boolean)
  from public, anon, authenticated;
grant execute on function public.move_evaluation_to_leads(uuid,text,uuid,uuid,text,jsonb,text,text,text,uuid,boolean)
  to service_role;
notify pgrst, 'reload schema';
commit;
