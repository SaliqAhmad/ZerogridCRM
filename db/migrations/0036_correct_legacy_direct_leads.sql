begin;

-- Fingerprints identify the three client-reported records without storing contact details here.
with candidates as (
  select id, org_id, encode(sha256(convert_to(
    lower(btrim(name)) || '|' || lower(btrim(email)) || '|' ||
      regexp_replace(lower(address),'[^a-z0-9]','','g'), 'UTF8'
  )), 'hex') as fingerprint
  from public.leads
  where not is_prelead and deleted_at is null and source='manual'
), matches as (
  select * from candidates where fingerprint in (
    'ec6da94249c386e138f6d832dac9ac4456ed58f07ecebc45cd6146ceca502f4a',
    '7f00dd2151baec45c5523bf233462a4d780b877551a5a2eb860d3e1ad7153d34',
    '537c50368f4eb95d21f5e4c81951aae653ad43ee5dfd3c79e3ae93bc96e2fca2'
  )
), matching_workspaces as (
  select org_id from matches group by org_id
  having count(*)=3 and count(distinct fingerprint)=3
), changed as (
  update public.leads as lead set status='qualified'
  from matches as match join matching_workspaces as workspace using(org_id)
  where (select count(*) from matching_workspaces)=1
    and lead.org_id=match.org_id and lead.id=match.id and lead.status='new'
  returning lead.org_id,lead.id
)
insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
select org_id,id,null,'status_changed','Direct lead corrected to Qualified',
  jsonb_build_object('from','new','to','qualified','correction','0036')
from changed;

create or replace function public.qualify_legacy_direct_lead(
  p_org uuid, p_lead uuid, p_actor uuid, p_workflow text, p_stage jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  prior_workflow jsonb;
  prior_status text;
begin
  select theme #> array['lead_workflows',p_lead::text] into prior_workflow
    from public.organizations where id=p_org and status='active' for update;
  if not found or prior_workflow->>'workflow_type' is not null
    or coalesce(prior_workflow->>'installation_stage','not_started') <> 'not_started'
  then raise exception 'Lead already has a workflow'; end if;

  select status::text into prior_status from public.leads
    where org_id=p_org and id=p_lead and not is_prelead and deleted_at is null
      and status in ('new','qualified') and source='manual' for update;
  if not found then raise exception 'This lead is no longer eligible for correction'; end if;

  if prior_status='new' then
    update public.leads set status='qualified' where org_id=p_org and id=p_lead;
    insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
      values (p_org,p_lead,p_actor,'status_changed','Direct lead corrected to Qualified',
        jsonb_build_object('from','new','to','qualified','workflow_type',p_workflow));
  end if;
  perform public.assign_lead_workflow(p_org,p_lead,p_workflow,p_stage,p_actor);
end;
$$;
notify pgrst, 'reload schema';
commit;
