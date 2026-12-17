-- Apply before deploying the updated CRM. Keeps the previous conversion entry
-- point available during the rollout. See 0068 for the final privilege change.
begin;

-- Direct edits must preserve the qualification rule and assignment audit trail.
create or replace function public.crm_guard_prelead_edit() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.is_prelead and auth.role()='authenticated' then
    if new.source is distinct from old.source then raise exception 'Pre-lead source is fixed'; end if;
    if new.assigned_to is distinct from old.assigned_to then
      raise exception 'Use household assignment to change the pre-lead owner';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists crm_guard_prelead_edit on public.leads;
create trigger crm_guard_prelead_edit before update of source,assigned_to on public.leads
for each row execute function public.crm_guard_prelead_edit();

create or replace function public.crm_assign_households(p_org uuid,p_actor uuid,p_owner uuid,p_leads uuid[],p_properties jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare item jsonb; lid uuid; prior uuid; stamp timestamptz:=now(); effective text; candidates uuid[]; admin_owner boolean;
begin
 if cardinality(p_leads)+jsonb_array_length(p_properties)>100 or cardinality(p_leads)+jsonb_array_length(p_properties)=0 then raise exception 'Select 1-100 households'; end if;
 if not exists(select 1 from public.organization_members m join public.organizations o on o.id=m.org_id where m.org_id=p_org and m.user_id=p_actor and m.role::text='admin' and m.joined_at is not null and o.status='active') then raise exception 'Administrator access required'; end if;
 select case
   when exists(select 1 from public.workspace_super_admins where org_id=p_org and user_id=p_owner) then 'super_admin'
   when o.theme->'member_roles'->>p_owner::text='super_admin' then 'admin'
   else coalesce(o.theme->'member_roles'->>p_owner::text,m.role::text)
 end into effective
 from public.organization_members m join public.organizations o on o.id=m.org_id
 where m.org_id=p_org and m.user_id=p_owner and m.joined_at is not null;
 if effective is null then raise exception 'Choose an eligible joined team member'; end if;
 admin_owner := effective in ('admin','super_admin');
 -- Admins may take personal ownership. Only Super Admins can select another admin.
 if admin_owner and not (effective='admin' and p_actor=p_owner) and not exists(
   select 1 from public.workspace_super_admins where org_id=p_org and user_id=p_actor
 ) then raise exception 'Only a super-admin can assign another administrator' using errcode='42501'; end if;
 foreach lid in array p_leads loop
   select assigned_to into prior from public.leads where org_id=p_org and id=lid and deleted_at is null for update;
   if not found then raise exception 'Household unavailable'; end if;
   if admin_owner and exists(select 1 from public.leads where org_id=p_org and id=lid and is_prelead is not true) then
     raise exception 'Only pre-leads can be assigned to an administrator through this flow';
   end if;
   update public.leads set assigned_to=p_owner where org_id=p_org and id=lid;
   if prior is distinct from p_owner then update public.lead_tasks set assigned_to=p_owner,assignee_ids=array[p_owner] where org_id=p_org and lead_id=lid and title='Household follow-up' and status='open'; insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata) values(p_org,lid,p_actor,'household_assigned','Household assigned',jsonb_build_object('previous_owner',prior,'assigned_to',p_owner)); end if;
 end loop;
 for item in select value from jsonb_array_elements(p_properties) loop
   if nullif(item->>'key','') is null or nullif(item->>'unit','') is null then raise exception 'Property and unit identity required'; end if;
   perform pg_advisory_xact_lock(hashtextextended(p_org::text||(item->>'key')||(item->>'unit'),0));
   select id into lid from public.leads where org_id=p_org and property_key=item->>'key' and property_unit=item->>'unit' and deleted_at is null for update;
   if lid is null then
     select array_agg(distinct x.id) into candidates from (
       select h.evaluation_lead_id id from public.estimate_households h where h.org_id=p_org and h.parcel_key=item->>'key' and h.unit_key=item->>'unit'
       union select i.lead_id from public.property_evaluation_intakes i join public.estimate_households h on h.org_id=i.org_id and h.id=i.household_id where i.org_id=p_org and h.parcel_key=item->>'key' and h.unit_key=item->>'unit'
     ) x join public.leads l on l.id=x.id and l.org_id=p_org and l.deleted_at is null;
     if cardinality(candidates)>1 then raise exception 'Multiple linked inquiries match this household. Assign the intended inquiry instead.'; end if;
     if cardinality(candidates)=1 then
       lid:=candidates[1];
       update public.leads set property_key=item->>'key',property_unit=item->>'unit' where id=lid and org_id=p_org;
     end if;
   end if;
   if admin_owner and exists(select 1 from public.leads where org_id=p_org and id=lid and is_prelead is not true) then
     raise exception 'Only pre-leads can be assigned to an administrator through this flow';
   end if;
   if lid is null then
     insert into public.leads(org_id,created_by,name,address,service_type,status,source,is_prelead,assigned_to,property_key,property_unit)
     values(p_org,p_actor,left(coalesce(nullif(item->>'address',''),'Property household'),160),item->>'address','hvac','new','property-explorer',true,p_owner,item->>'key',item->>'unit') returning id into lid;
     prior:=null;
   else
     select assigned_to into prior from public.leads where id=lid;
     update public.leads set assigned_to=p_owner where id=lid;
   end if;
   insert into public.property_prospects(org_id,parcel_key,snapshot,retrieved_at,created_by,lead_id)
   values(p_org,item->>'key',item->'snapshot',stamp,p_actor,lid)
   on conflict(org_id,parcel_key) do nothing;
   if prior is distinct from p_owner then update public.lead_tasks set assigned_to=p_owner,assignee_ids=array[p_owner] where org_id=p_org and lead_id=lid and title='Household follow-up' and status='open'; insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata) values(p_org,lid,p_actor,'household_assigned','Household assigned',jsonb_build_object('previous_owner',prior,'assigned_to',p_owner)); end if;
 end loop;
end $$;

-- Both assignment APIs are called exclusively by the authorized CRM server.
revoke all on function public.crm_assign_households(uuid,uuid,uuid,uuid[],jsonb) from public,anon,authenticated;
grant execute on function public.crm_assign_households(uuid,uuid,uuid,uuid[],jsonb) to service_role;

-- Reject older clients too. Existing assigned doors and visit history are untouched.
create or replace function public.crm_claim_door(p_org uuid,p_actor uuid,p_key text,p_unit text,p_snapshot jsonb)
returns uuid language plpgsql set search_path='' as $$
begin
  raise exception 'Only administrators may assign pre-leads' using errcode='42501';
end;
$$;
revoke all on function public.crm_claim_door(uuid,uuid,text,text,jsonb) from public,anon,authenticated,service_role;

-- Lock in the same order as the workflow writer. This wrapper owns the transaction
-- including contact changes, workflow placement, qualification activity and note.
create or replace function public.crm_qualify_prelead(
  p_org_id uuid, p_lead_id uuid, p_actor uuid, p_expected_owner uuid,
  p_type text, p_default_stage jsonb, p_owner uuid, p_value numeric,
  p_household boolean, p_email text, p_phone text, p_notes text, p_workflow_name text
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  current_lead public.leads%rowtype;
  actor_role text;
  new_email text := nullif(btrim(p_email),'');
  new_phone text := nullif(btrim(p_phone),'');
begin
  perform 1 from public.organizations where id=p_org_id and status='active' for update;
  if not found then return false; end if;
  select role::text into actor_role from public.organization_members
    where org_id=p_org_id and user_id=p_actor and joined_at is not null for share;
  if not found then return false; end if;
  select * into current_lead from public.leads
    where org_id=p_org_id and id=p_lead_id and is_prelead and deleted_at is null
      and status <> 'lost' for update;
  if not found or current_lead.assigned_to is distinct from p_expected_owner
    or p_owner is distinct from coalesce(current_lead.assigned_to,p_actor)
    or (actor_role is distinct from 'admin' and current_lead.assigned_to is distinct from p_actor)
    then return false; end if;
  perform 1 from public.organization_members
    where org_id=p_org_id and user_id=p_owner and joined_at is not null for share;
  if not found then return false; end if;

  -- Mirror isInquiryLead. A client flag alone cannot allow direct conversion.
  if p_household is not false or coalesce(current_lead.source,'') not in ('website','csv-import','pre-lead','import') then
    if current_lead.outreach_status is distinct from 'interested' then return false; end if;
  elsif new_email is not null or new_phone is not null then
    return false;
  end if;
  if coalesce(new_email,new_phone,nullif(btrim(current_lead.email),''),
              nullif(btrim(current_lead.phone),'')) is null then return false; end if;
  if new_email is not null or new_phone is not null then
    update public.leads set email=coalesce(new_email,email), phone=coalesce(new_phone,phone)
      where org_id=p_org_id and id=p_lead_id;
  end if;
  if public.convert_prelead_workflow(p_org_id,p_lead_id,p_type,p_default_stage,
                                     'qualified',p_owner,p_value) is not true then
    raise exception 'Pre-lead conversion conflict';
  end if;
  insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
  values(p_org_id,p_lead_id,p_actor,'lead_qualified',
    'Inquiry moved to ' || coalesce(p_workflow_name,p_type) || ' (status: qualified)',
    jsonb_build_object('status','qualified','workflow_type',p_type,'assigned_to',p_owner,'estimated_value',p_value));
  if nullif(btrim(p_notes),'') is not null then
    insert into public.lead_notes(org_id,lead_id,user_id,content)
    values(p_org_id,p_lead_id,p_actor,'Qualification note:' || chr(10) || btrim(p_notes));
  end if;
  return true;
end;
$$;
revoke all on function public.crm_qualify_prelead(uuid,uuid,uuid,uuid,text,jsonb,uuid,numeric,boolean,text,text,text,text)
  from public,anon,authenticated;
grant execute on function public.crm_qualify_prelead(uuid,uuid,uuid,uuid,text,jsonb,uuid,numeric,boolean,text,text,text,text)
  to service_role;
commit;
