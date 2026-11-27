begin;

create or replace function public.convert_prelead_workflow(
  p_org_id uuid, p_lead_id uuid, p_type text, p_default_stage jsonb,
  p_status public.lead_status, p_owner uuid, p_value numeric
)
returns boolean language plpgsql set search_path = '' as $$
declare
  org_theme jsonb;
  stage jsonb;
  started_at timestamptz := now();
begin
  if p_owner is not null and not exists(select 1 from public.organization_members
    where org_id=p_org_id and user_id=p_owner and joined_at is not null)
    then raise exception 'Assign an active workspace member before converting.'; end if;
  if p_type is null or p_type !~ '^(general_rebates|turnkey|custom_[a-z0-9_]+)$'
    or p_status is null or p_status in ('new', 'lost') then
    raise exception 'Invalid conversion workflow or status' using errcode = '22023';
  end if;
  select coalesce(theme, '{}'::jsonb) into org_theme
    from public.organizations where id = p_org_id and status = 'active' for update;
  if not found then return false; end if;
  if p_type like 'custom_%' and jsonb_typeof(org_theme #> array['workflow_config','tracks',p_type]) is distinct from 'array' then
    raise exception 'Workflow is not configured';
  end if;
  if org_theme #> array['lead_workflows', p_lead_id::text] ->> 'workflow_type' is not null then
    return false;
  end if;
  stage := coalesce(org_theme #> array['workflow_config', 'tracks', p_type, '0'], p_default_stage);
  if stage ->> 'id' is null or stage ->> 'name' is null then
    raise exception 'Workflow has no starting stage' using errcode = '22023';
  end if;

  update public.leads set is_prelead = false, status = p_status, assigned_to = p_owner,
    estimated_value = coalesce(public.lead_saved_estimate_value(p_org_id,p_lead_id),p_value,estimated_value), updated_at = started_at
    where id = p_lead_id and org_id = p_org_id and status <> 'lost' and deleted_at is null
      and is_prelead;
  if not found then return false; end if;

  update public.organizations set theme = jsonb_set(
    org_theme, '{lead_workflows}', coalesce(org_theme -> 'lead_workflows', '{}'::jsonb)
    || jsonb_build_object(p_lead_id::text, jsonb_build_object(
      'workflow_type', p_type, 'installation_stage', stage ->> 'id',
      'stage_updated_at', started_at, 'stage_due_date', null,
      'stage_history', jsonb_build_array(jsonb_build_object(
        'stageId', stage ->> 'id', 'stageName', stage ->> 'name', 'enteredAt', started_at
      ))
    ))
  ) where id = p_org_id;
  return true;
end;
$$;
revoke all on function public.convert_prelead_workflow(uuid,uuid,text,jsonb,public.lead_status,uuid,numeric)
  from public, anon, authenticated;
grant execute on function public.convert_prelead_workflow(uuid,uuid,text,jsonb,public.lead_status,uuid,numeric)
  to service_role;

create or replace function public.move_estimate_to_leads(
  p_org uuid, p_kind text, p_id uuid, p_actor uuid, p_workflow text, p_stage jsonb,
  p_name text, p_email text, p_phone text, p_existing uuid, p_allow_create boolean, p_owner uuid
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
  project_value numeric;
begin
  if p_owner is not null and not exists(select 1 from public.organization_members where org_id=p_org and user_id=p_owner and joined_at is not null)
    then raise exception 'Assign an active workspace member before converting.'; end if;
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

  if p_kind='household' then
    select public.estimate_pipeline_value(v.payload) into project_value
      from public.estimate_households h join public.household_estimate_versions v
      on v.org_id=h.org_id and v.household_id=h.id and v.version=h.latest_version
      where h.org_id=p_org and h.id=p_id;
  end if;
  -- Property Explorer assignments are pre-leads even without an intake row.
  if p_kind='household' and original is null then
    select l.id into original from public.leads l join public.estimate_households h
      on h.org_id=l.org_id and h.parcel_key=l.property_key and h.unit_key=l.property_unit
      where h.org_id=p_org and h.id=p_id and l.deleted_at is null for update of l;
  end if;
  if linked is not null then
    perform 1 from public.leads where id = linked and org_id = p_org and deleted_at is null;
    if found then
      update public.leads set estimated_value=project_value where id=linked and org_id=p_org and estimated_value is null and project_value is not null;
      return jsonb_build_object('leadId', linked);
    end if;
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
      insert into public.leads (org_id, created_by, name, email, phone, address, service_type, status, source, assigned_to, estimated_value)
        values (p_org, p_actor, p_name, p_email, p_phone, nullif(site_address, ''), 'hvac', 'new', 'pre-lead',p_owner,project_value)
        returning * into chosen;
      created := true;
    end if;
  end if;

  if chosen.is_prelead then
    if chosen.status = 'lost' then raise exception 'The matching inquiry is archived.'; end if;
    if not public.convert_prelead_workflow(
      p_org, chosen.id, p_workflow, p_stage, 'qualified',case when p_owner is null then null else coalesce(chosen.assigned_to,p_owner) end,project_value
    ) then raise exception 'Could not qualify the inquiry.'; end if;
    converted := true;
  end if;
  if not converted and project_value is not null then
    update public.leads set estimated_value=project_value where id=chosen.id and org_id=p_org and estimated_value is null;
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
revoke all on function public.move_estimate_to_leads(uuid,text,uuid,uuid,text,jsonb,text,text,text,uuid,boolean,uuid)
  from public, anon, authenticated;
grant execute on function public.move_estimate_to_leads(uuid,text,uuid,uuid,text,jsonb,text,text,text,uuid,boolean,uuid)
  to service_role;
notify pgrst, 'reload schema';
commit;
