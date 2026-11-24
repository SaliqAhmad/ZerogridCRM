-- Align existing lead status with the stage order used by stagesForWorkflow.
-- Workflow history and installation completion timestamps stay intact.
begin;

-- The application also uses this transaction when it saves the first
-- post-signing stage. Include open statuses from legacy CSV imports.
create or replace function public.complete_workspace_installation(
  p_org uuid, p_lead uuid, p_expected jsonb, p_next jsonb, p_config jsonb
) returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.patch_workspace_workflow(
    p_org, array['lead_workflows', p_lead::text], p_expected, p_next,
    jsonb_build_object('workflow_config', p_config)
  );
  update public.leads set status = 'won', lost_reason = null
    where org_id = p_org and id = p_lead and deleted_at is null and not is_prelead
      and status in ('new', 'contacted', 'qualified', 'quoted', 'won');
  if not found then raise exception 'Lead unavailable for completion'; end if;
end $$;
revoke all on function public.complete_workspace_installation(uuid,uuid,jsonb,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function public.complete_workspace_installation(uuid,uuid,jsonb,jsonb,jsonb)
  to service_role;

with workflow_stages as (
  select l.id, w.record->>'installation_stage' as current_stage,
    coalesce(
      jsonb_path_query_array(case
        when w.record->>'workflow_type' is null then
          nullif(o.theme #> '{workflow_config,stages}', '[]'::jsonb)
        else o.theme #> array['workflow_config', 'tracks', w.record->>'workflow_type']
      end, '$[*].id'),
      case w.record->>'workflow_type'
        when 'general_rebates' then
          '["assessment","manual_j","proposal","coral_rebates","contract","heat_loan",
            "permits","material_order","scheduling","install_commission",
            "inspection_scheduled","inspection_completed"]'::jsonb
        when 'turnkey' then
          '["assessment","manual_j","proposal","disclosure","sign_proposal","send_to_hpc",
            "energy_hero_docs","funding","permits","material_order","scheduling",
            "install_commission","inspection_scheduled","inspection_completed","funding_release"]'::jsonb
        else case when w.record->>'workflow_type' is null then
          '["not_started","initial_qualification","assessment_booked","assessment_completed",
            "manual_j","disclosure_signed","weatherization","hpc_submission","completed"]'::jsonb
        end
      end,
      '[]'::jsonb
    ) as stages
  from public.leads l
  join public.organizations o on o.id = l.org_id
  cross join lateral (select o.theme #> array['lead_workflows', l.id::text] as record) w
  where l.deleted_at is null and not l.is_prelead
    and l.status in ('new', 'contacted', 'qualified', 'quoted')
    and w.record is not null
), positions as (
  select w.id,
    min(s.position) filter (where s.stage_id = w.current_stage) as current_position,
    min(s.position) filter (
      where s.stage_id in ('contract', 'sign_proposal', 'disclosure_signed')
    ) as signing_position
  from workflow_stages w
  cross join lateral jsonb_array_elements_text(w.stages) with ordinality s(stage_id, position)
  group by w.id
)
update public.leads l
set status = 'won', lost_reason = null
from positions p
where l.id = p.id and p.current_position > p.signing_position
  and l.deleted_at is null and not l.is_prelead
  and l.status in ('new', 'contacted', 'qualified', 'quoted');

commit;
