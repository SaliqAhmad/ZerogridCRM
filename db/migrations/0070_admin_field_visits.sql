-- Apply after 0069. No dependency on the deferred privilege change in 0068.
-- Signal support to new clients. Older deployments continue to use the existing RPCs.
begin;
create or replace function public.crm_field_summary_offline(p_org uuid,p_actor uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select public.crm_field_summary(p_org,p_actor) || '{"offline":true,"adminOffline":true}'::jsonb;
$$;

create or replace function public.crm_sync_door(p_org uuid,p_actor uuid,p_lead uuid,p_key text,
 p_action text,p_note text,p_due date,p_request uuid,p_captured timestamptz,p_expected text)
returns text language plpgsql security definer set search_path='' as $$
declare r public.leads%rowtype; result text;
 captured timestamptz:=least(p_captured,statement_timestamp());
begin
 perform 1 from public.organization_members m join public.organizations o on o.id=m.org_id
 where m.org_id=p_org and m.user_id=p_actor and m.joined_at is not null
 and m.role::text in ('sales','admin') and o.status='active' for share of m,o;
 if not found then return 'access'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key,0));
 -- A response can be lost even after a block or reassignment. Acknowledge the original first.
 if exists(select 1 from public.lead_activities where id=p_request and actor_id=p_actor
    and org_id=p_org and lead_id=p_lead and event_type='visit_logged'
    and metadata->>'door_action'=p_action) then return 'saved'; end if;
 if p_captured is null or not isfinite(p_captured) or p_captured>statement_timestamp()+interval '2 minutes'
   then return 'clock'; end if;
 select * into r from public.leads where id=p_lead and org_id=p_org and deleted_at is null
   and property_key=p_key and is_prelead and status<>'lost' and assigned_to=p_actor for update;
 if not found then return 'assignment'; end if;
 if public.crm_knock_blocked(p_org,p_lead) then return 'blocked'; end if;
 if r.outreach_status is distinct from p_expected or exists(
    select 1 from public.lead_activities where org_id=p_org and lead_id=p_lead
    and event_type in ('visit_logged','outreach_updated','household_assigned') and created_at>captured)
    or exists(select 1 from public.canvass_blocks where org_id=p_org and parcel_key=p_key and lifted_at>captured)
    then return 'changed'; end if;
 if p_action not in ('visited','missed','flyer','interested','not_interested','follow_up','block')
   or (p_action='follow_up' and (p_due is null or p_due<(captured at time zone 'America/New_York')::date))
   then raise exception 'Invalid outcome'; end if;
 result:=case p_action when 'missed' then 'No one home' when 'flyer' then null when 'block' then null else 'Completed' end;
 insert into public.lead_activities(id,org_id,lead_id,actor_id,event_type,description,metadata)
 values(p_request,p_org,p_lead,p_actor,'visit_logged','Visit logged: '||coalesce(result,case when p_action='flyer' then 'Left flyer' else 'Do Not Knock' end),
   jsonb_build_object('type','visit','outcome',result,'door_action',p_action,'occurred_at',captured,'note',p_note));
 if p_action='block' then
   insert into public.canvass_blocks(org_id,parcel_key,blocked_by) values(p_org,p_key,p_actor)
   on conflict(org_id,parcel_key) do update set blocked_by=p_actor,blocked_at=now(),lifted_by=null,lifted_at=null;
 end if;
 if p_action in ('interested','not_interested','follow_up') then
   perform public.crm_update_outreach(p_org,p_lead,p_actor,p_action,'',
     case when p_action='follow_up' then (p_due+time '12:00') at time zone 'UTC' end);
 end if;
 return 'saved';
end $$;
revoke all on function public.crm_field_summary_offline(uuid,uuid),
 public.crm_sync_door(uuid,uuid,uuid,text,text,text,date,uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.crm_field_summary_offline(uuid,uuid),
 public.crm_sync_door(uuid,uuid,uuid,text,text,text,date,uuid,timestamptz,text) to service_role;
notify pgrst,'reload schema';
commit;
