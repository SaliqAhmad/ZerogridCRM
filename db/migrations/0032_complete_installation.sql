-- Complete the workflow and update the commercial status in one transaction.
begin;
create or replace function public.complete_workspace_installation(
  p_org uuid, p_lead uuid, p_expected jsonb, p_next jsonb, p_config jsonb
) returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.patch_workspace_workflow(
    p_org, array['lead_workflows', p_lead::text], p_expected, p_next,
    jsonb_build_object('workflow_config', p_config)
  );
  update public.leads set status='won', lost_reason=null
    where org_id=p_org and id=p_lead and deleted_at is null and not is_prelead
      and status in ('qualified','quoted','won');
  if not found then raise exception 'Lead unavailable for completion'; end if;
end $$;
revoke all on function public.complete_workspace_installation(uuid,uuid,jsonb,jsonb,jsonb)
  from public,anon,authenticated;
grant execute on function public.complete_workspace_installation(uuid,uuid,jsonb,jsonb,jsonb)
  to service_role;
notify pgrst, 'reload schema';
commit;
