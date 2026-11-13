-- Apply after 0024 and deploy the matching application. No users or history are deleted.
begin;

-- Body-based, section-level compare-and-set. Never put organization JSON in a URL.
create or replace function public.patch_workspace_workflow(
  p_org uuid, p_path text[], p_expected jsonb, p_next jsonb, p_context jsonb default '{}'::jsonb
) returns boolean language plpgsql security definer set search_path='' as $$
declare current_theme jsonb; item record;
begin
  if not coalesce((cardinality(p_path)=1 and p_path[1]='workflow_config') or
    (cardinality(p_path)=2 and p_path[1]='lead_workflows' and p_path[2] ~ '^[0-9a-fA-F-]{36}$'),false)
    or jsonb_typeof(p_next) is distinct from 'object' or jsonb_typeof(p_context) is distinct from 'object'
    then raise exception 'Invalid workflow update'; end if;
  select coalesce(theme,'{}'::jsonb) into current_theme from public.organizations
    where id=p_org and status='active' for update;
  if not found then raise exception 'Workspace unavailable'; end if;
  if p_path[1]='lead_workflows' and not exists(select 1 from public.leads where org_id=p_org and id=p_path[2]::uuid and deleted_at is null and not is_prelead)
    then raise exception 'Lead unavailable'; end if;
  if coalesce(current_theme #> p_path,'null'::jsonb) is distinct from coalesce(p_expected,'null'::jsonb)
    then raise exception 'Workflow changed in another session' using errcode='40001'; end if;
  for item in select key,value from jsonb_each(p_context) loop
    if item.key not in ('workflow_config','lead_workflows') then raise exception 'Invalid workflow context'; end if;
    if coalesce(current_theme->item.key,'null'::jsonb) is distinct from item.value
      then raise exception 'Workflow context changed' using errcode='40001'; end if;
  end loop;
  if p_path[1]='lead_workflows' then
    current_theme:=jsonb_set(current_theme,'{lead_workflows}',coalesce(current_theme->'lead_workflows','{}'::jsonb)||jsonb_build_object(p_path[2],p_next));
  else current_theme:=jsonb_set(current_theme,p_path,p_next); end if;
  update public.organizations set theme=current_theme where id=p_org;
  return true;
end $$;
revoke all on function public.patch_workspace_workflow(uuid,text[],jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.patch_workspace_workflow(uuid,text[],jsonb,jsonb,jsonb) to service_role;

-- Proposal saves shared the same oversized-URL bug. Compare only the quote
-- and its creation-stage context, preserving unrelated organization updates.
create or replace function public.save_workspace_proposal(
  p_org uuid,p_id text,p_expected jsonb,p_next jsonb,p_lead uuid default null,
  p_expected_workflow jsonb default null,p_expected_config jsonb default null
) returns boolean language plpgsql security definer set search_path='' as $$
declare current_theme jsonb; proposals jsonb;
begin
  if p_id is null or length(p_id)<1 or length(p_id)>180 or
    (p_next is not null and jsonb_typeof(p_next) not in ('object','null')) then raise exception 'Invalid proposal'; end if;
  select coalesce(theme,'{}'::jsonb) into current_theme from public.organizations where id=p_org and status='active' for update;
  if not found then raise exception 'Workspace unavailable'; end if;
  proposals:=coalesce(current_theme->'proposals','{}'::jsonb);
  if coalesce(proposals->p_id,'null'::jsonb) is distinct from coalesce(p_expected,'null'::jsonb)
    then raise exception 'Proposal changed' using errcode='40001'; end if;
  if p_lead is not null then
    if not exists(select 1 from public.leads where id=p_lead and org_id=p_org and not is_prelead and deleted_at is null)
      then raise exception 'Lead unavailable'; end if;
    if coalesce(current_theme #> array['lead_workflows',p_lead::text],'null'::jsonb) is distinct from coalesce(p_expected_workflow,'null'::jsonb)
      or coalesce(current_theme->'workflow_config','null'::jsonb) is distinct from coalesce(p_expected_config,'null'::jsonb)
      then raise exception 'Proposal workflow changed' using errcode='40001'; end if;
  end if;
  if p_next is null or jsonb_typeof(p_next)='null' then proposals:=proposals-p_id;
  else proposals:=proposals||jsonb_build_object(p_id,p_next); end if;
  update public.organizations set theme=jsonb_set(current_theme,'{proposals}',proposals) where id=p_org;
  return true;
end $$;
revoke all on function public.save_workspace_proposal(uuid,text,jsonb,jsonb,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_workspace_proposal(uuid,text,jsonb,jsonb,uuid,jsonb,jsonb) to service_role;

-- Customer installation budget before incentives; never annual savings or wholesale cost.
create or replace function public.estimate_pipeline_value(p_payload jsonb)
returns numeric language plpgsql immutable set search_path='' as $$
declare amount jsonb; selected_option jsonb; result numeric;
begin
  if p_payload->>'method'='automatic-heating-screen-v1' then
    if jsonb_typeof(p_payload->'options') is distinct from 'array' then return null; end if;
    select o into selected_option from jsonb_array_elements(p_payload->'options') o
      where o->>'id'=coalesce(p_payload->>'selectedOptionId',p_payload->>'recommendedOptionId') limit 1;
    amount:=selected_option #> '{installedCost,typical}';
  else amount:=p_payload #> '{results,installedPrice}'; end if;
  if jsonb_typeof(amount) is distinct from 'number' then return null; end if;
  result:=amount::text::numeric;
  if result<0 or result>100000000 then return null; end if;
  return round(result,2);
end $$;
revoke all on function public.estimate_pipeline_value(jsonb) from public,anon,authenticated;
grant execute on function public.estimate_pipeline_value(jsonb) to service_role;

create or replace function public.lead_saved_estimate_value(p_org uuid,p_lead uuid)
returns numeric language sql stable security definer set search_path='' as $$
  select public.estimate_pipeline_value(v.payload)
  from public.estimate_households h join public.household_estimate_versions v
    on v.org_id=h.org_id and v.household_id=h.id and v.version=h.latest_version
  where h.org_id=p_org and (h.evaluation_lead_id=p_lead or exists(
    select 1 from public.property_evaluation_intakes i where i.org_id=p_org and i.household_id=h.id
      and (i.lead_id=p_lead or i.evaluation_lead_id=p_lead)))
  order by v.created_at desc,h.id limit 1;
$$;
revoke all on function public.lead_saved_estimate_value(uuid,uuid) from public,anon,authenticated;
grant execute on function public.lead_saved_estimate_value(uuid,uuid) to service_role;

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
  if p_owner is null or not exists(select 1 from public.organization_members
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
create or replace function public.assign_lead_workflow(
  p_org uuid, p_lead uuid, p_type text, p_stage jsonb, p_actor uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  theme_before jsonb;
  current_workflow jsonb;
  history jsonb;
  selected_stage jsonb;
  configured_stages jsonb;
  same_stage boolean;
  stamp timestamptz := now();
begin
  select coalesce(theme,'{}'::jsonb) into theme_before from public.organizations
    where id = p_org and status = 'active' for update;
  if not found then raise exception 'Workspace unavailable'; end if;
  perform 1 from public.leads where org_id = p_org and id = p_lead
    and deleted_at is null and not is_prelead for update;
  if not found then raise exception 'Convert the inquiry to Leads before assigning a workflow'; end if;
  if p_type is null or p_type !~ '^(general_rebates|turnkey|custom_[a-z0-9_]+)$' then
    raise exception 'Invalid workflow';
  end if;
  configured_stages := theme_before #> array['workflow_config','tracks',p_type];
  if p_type like 'custom_%' and jsonb_typeof(configured_stages) is distinct from 'array' then
    raise exception 'Workflow is not configured';
  end if;
  if configured_stages is not null then
    select value into selected_stage from jsonb_array_elements(configured_stages)
      where value ->> 'id' = p_stage ->> 'id';
  else selected_stage := p_stage;
  end if;
  if selected_stage ->> 'id' is null or selected_stage ->> 'name' is null then
    raise exception 'Stage unavailable';
  end if;
  current_workflow := coalesce(theme_before #> array['lead_workflows',p_lead::text], '{}'::jsonb);
  if current_workflow ->> 'workflow_type' = p_type and
    current_workflow ->> 'installation_stage' = selected_stage ->> 'id' then return true; end if;
  history := coalesce(current_workflow -> 'stage_history','[]'::jsonb);
  same_stage := current_workflow ->> 'installation_stage' = selected_stage ->> 'id';
  if not coalesce(same_stage,false) then
    if jsonb_array_length(history) > 0 and history -> -1 ->> 'completedAt' is null then
      history := jsonb_set(history, array[(jsonb_array_length(history)-1)::text,'completedAt'], to_jsonb(stamp));
    end if;
    history := history || jsonb_build_array(jsonb_build_object('stageId', selected_stage ->> 'id',
      'stageName', selected_stage ->> 'name', 'enteredAt', stamp,
      'notes','Workflow reassigned; previous history preserved'));
  end if;
  update public.organizations set theme = jsonb_set(theme_before, '{lead_workflows}',
    coalesce(theme_before -> 'lead_workflows','{}'::jsonb) || jsonb_build_object(p_lead::text,
      current_workflow || jsonb_build_object('workflow_type',p_type,
        'installation_stage',selected_stage ->> 'id', 'stage_history',history,
        'stage_updated_at',case when same_stage then coalesce(nullif(current_workflow -> 'stage_updated_at','null'::jsonb),to_jsonb(stamp)) else to_jsonb(stamp) end,
        'stage_due_date',case when same_stage then current_workflow -> 'stage_due_date' else 'null'::jsonb end)))
    where id = p_org;
  insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
    values(p_org,p_lead,p_actor,'installation_stage_changed','Workflow assigned; previous history preserved',
      jsonb_build_object('previous_workflow',current_workflow ->> 'workflow_type',
        'workflow_type',p_type,'stageId',selected_stage ->> 'id','stageName',selected_stage ->> 'name'));
  return true;
end;
$$;
revoke all on function public.assign_lead_workflow(uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.assign_lead_workflow(uuid,uuid,text,jsonb,uuid) to service_role;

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
  if p_owner is null or not exists(select 1 from public.organization_members where org_id=p_org and user_id=p_owner and joined_at is not null)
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

  if linked is not null then
    perform 1 from public.leads where id = linked and org_id = p_org and deleted_at is null;
    if found then return jsonb_build_object('leadId', linked); end if;
  end if;
  if p_kind='household' then
    select public.estimate_pipeline_value(v.payload) into project_value
      from public.estimate_households h join public.household_estimate_versions v
      on v.org_id=h.org_id and v.household_id=h.id and v.version=h.latest_version
      where h.org_id=p_org and h.id=p_id;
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
      p_org, chosen.id, p_workflow, p_stage, 'qualified',p_owner,project_value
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
revoke all on function public.move_estimate_to_leads(uuid,text,uuid,uuid,text,jsonb,text,text,text,uuid,boolean,uuid)
  from public, anon, authenticated;
grant execute on function public.move_estimate_to_leads(uuid,text,uuid,uuid,text,jsonb,text,text,text,uuid,boolean,uuid)
  to service_role;

-- Retire the old service endpoint so an older server cannot create unowned conversions.
revoke all on function public.move_evaluation_to_leads(uuid,text,uuid,uuid,text,jsonb,text,text,text,uuid,boolean) from public,anon,authenticated,service_role;

-- Repair missing/zero values on already-linked leads only. Preserve positive overrides,
-- owner assignments, proposal records, estimate versions and workflow history.
update public.leads l set estimated_value=public.lead_saved_estimate_value(l.org_id,l.id)
where not l.is_prelead and l.deleted_at is null and coalesce(l.estimated_value,0)=0
  and public.lead_saved_estimate_value(l.org_id,l.id) is not null;
notify pgrst, 'reload schema';
commit;
