begin;
create function public.create_qualified_workspace_lead(
  p_org uuid, p_actor uuid, p_lead uuid, p_owner uuid,
  p_contact jsonb, p_workflow text, p_stage jsonb
) returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Match the lock order of the workflow and conversion routines.
  perform 1 from public.organizations where id=p_org and status='active' for update;
  if not found then raise exception 'Workspace unavailable'; end if;
  if not exists (select 1 from public.organization_members
    where org_id=p_org and user_id=p_actor and joined_at is not null)
    or (p_owner is not null and not exists (select 1 from public.organization_members
      where org_id=p_org and user_id=p_owner and joined_at is not null))
  then raise exception 'Workspace member unavailable' using errcode='42501'; end if;

  insert into public.leads (
    id,org_id,created_by,assigned_to,name,email,phone,address,service_type,status,source,
    estimated_value,notes,is_prelead
  ) values (
    p_lead,p_org,p_actor,p_owner,p_contact->>'name',nullif(p_contact->>'email',''),
    nullif(p_contact->>'phone',''),p_contact->>'address','hvac','qualified','manual',
    (p_contact->>'estimated_value')::numeric,p_contact->>'notes',false
  );
  insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
    values (p_org,p_lead,p_actor,'lead_created','Lead created manually',
      jsonb_build_object('source','manual','status','qualified','workflow_type',p_workflow));
  perform public.assign_lead_workflow(p_org,p_lead,p_workflow,p_stage,p_actor);
end;
$$;
revoke all on function public.create_qualified_workspace_lead(uuid,uuid,uuid,uuid,jsonb,text,jsonb)
  from public,anon,authenticated;
grant execute on function public.create_qualified_workspace_lead(uuid,uuid,uuid,uuid,jsonb,text,jsonb)
  to service_role;

create function public.qualify_legacy_direct_lead(
  p_org uuid, p_lead uuid, p_actor uuid, p_workflow text, p_stage jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  prior_workflow jsonb;
begin
  select theme #> array['lead_workflows',p_lead::text] into prior_workflow
    from public.organizations where id=p_org and status='active' for update;
  if not found or prior_workflow->>'workflow_type' is not null
    or coalesce(prior_workflow->>'installation_stage','not_started') <> 'not_started'
  then raise exception 'Lead already has a workflow'; end if;
  update public.leads set status='qualified'
    where org_id=p_org and id=p_lead and not is_prelead and deleted_at is null
      and status='new' and source='manual';
  if not found then raise exception 'This lead is no longer eligible for correction'; end if;
  perform public.assign_lead_workflow(p_org,p_lead,p_workflow,p_stage,p_actor);
  insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
    values (p_org,p_lead,p_actor,'status_changed','Direct lead corrected to Qualified',
      jsonb_build_object('from','new','to','qualified','workflow_type',p_workflow));
end;
$$;
revoke all on function public.qualify_legacy_direct_lead(uuid,uuid,uuid,text,jsonb)
  from public,anon,authenticated;
grant execute on function public.qualify_legacy_direct_lead(uuid,uuid,uuid,text,jsonb)
  to service_role;
notify pgrst, 'reload schema';
commit;
