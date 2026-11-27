-- Separate intake placement from sales status. Run in the Supabase SQL Editor after 0014.
begin;
alter table public.leads add column if not exists is_prelead boolean;
update public.leads l set is_prelead = (
  lower(btrim(l.source)) in ('website', 'csv-import', 'pre-lead', 'inquiry', 'import')
  and not exists (
    select 1 from public.lead_activities a
    where a.org_id = l.org_id and a.lead_id = l.id and a.event_type = 'lead_qualified'
  )
  and not exists (
    select 1 from public.organizations o where o.id = l.org_id
    and o.theme #> array['lead_workflows', l.id::text] ->> 'workflow_type' is not null
  )
) where l.is_prelead is null;
alter table public.leads alter column is_prelead set default false;
alter table public.leads alter column is_prelead set not null;
create index if not exists leads_org_placement_created
  on public.leads(org_id, is_prelead, created_at desc) where deleted_at is null;

create or replace function public.guard_prelead_placement()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.is_prelead := lower(btrim(new.source)) in ('website', 'csv-import', 'pre-lead', 'inquiry', 'import');
  elsif new.is_prelead is distinct from old.is_prelead and current_user in ('authenticated', 'anon') then
    raise exception 'Convert pre-leads through the intake workflow' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_prelead_placement on public.leads;
create trigger guard_prelead_placement before insert or update of is_prelead on public.leads
for each row execute function public.guard_prelead_placement();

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
notify pgrst, 'reload schema';
commit;
