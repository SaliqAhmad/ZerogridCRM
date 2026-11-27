-- Apply after 0022. Adds workflow reassignment and custom-workflow conversion.
-- Existing legacy records remain intact until explicitly assigned.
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
    estimated_value = coalesce(p_value, estimated_value), updated_at = started_at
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

-- User-approved assignments. Never infer a workflow for other legacy leads.
do $$
declare workspace uuid; workspace_count integer; lead_row record;
begin
  select count(*), (array_agg(org_id))[1] into workspace_count, workspace from (
    select org_id from public.leads
    where deleted_at is null and not is_prelead and name in ('Ana Torres','Seraphina Stone')
    group by org_id having count(*) = 2 and count(distinct name) = 2
  ) candidates;
  if workspace_count > 1 then raise exception 'Ambiguous workspace for Ana Torres and Seraphina Stone. Assign them in the CRM instead.'; end if;
  if workspace_count = 1 then
    for lead_row in select id,name from public.leads where org_id=workspace and deleted_at is null
      and not is_prelead and name in ('Ana Torres','Seraphina Stone') loop
      if (select theme #>> array['lead_workflows',lead_row.id::text,'workflow_type']
          from public.organizations where id=workspace) is null then
        perform public.assign_lead_workflow(workspace,lead_row.id,
          case when lead_row.name='Ana Torres' then 'general_rebates' else 'turnkey' end,
          '{"id":"manual_j","name":"Manual J"}'::jsonb,null);
      end if;
    end loop;
  else raise notice 'Named lead pair not found unambiguously; use Assign workflow in the CRM.';
  end if;
end;
$$;
notify pgrst, 'reload schema';
commit;
