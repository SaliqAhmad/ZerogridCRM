-- Move a pre-lead and start its workflow together. Only the authorized CRM server calls this.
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
  if p_type is null or p_type not in ('general_rebates', 'turnkey')
    or p_status is null or p_status in ('new', 'lost') then
    raise exception 'Invalid conversion workflow or status' using errcode = '22023';
  end if;
  select coalesce(theme, '{}'::jsonb) into org_theme
    from public.organizations where id = p_org_id and status = 'active' for update;
  if not found then return false; end if;
  if org_theme #> array['lead_workflows', p_lead_id::text] ->> 'workflow_type' is not null then
    return false;
  end if;
  stage := coalesce(org_theme #> array['workflow_config', 'tracks', p_type, '0'], p_default_stage);
  if stage ->> 'id' is null or stage ->> 'name' is null then
    raise exception 'Workflow has no starting stage' using errcode = '22023';
  end if;

  update public.leads set status = p_status, assigned_to = p_owner,
    estimated_value = coalesce(p_value, estimated_value), updated_at = started_at
    where id = p_lead_id and org_id = p_org_id and status = 'new' and deleted_at is null
      and source in ('website', 'csv-import', 'pre-lead', 'inquiry', 'import');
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
notify pgrst, 'reload schema';
commit;
