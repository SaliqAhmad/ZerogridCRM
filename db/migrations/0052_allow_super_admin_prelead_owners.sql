begin;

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
 if effective is null or effective in ('manager','viewer') then raise exception 'Choose an eligible joined team member'; end if;
 admin_owner := effective in ('admin','super_admin');
 -- A workspace super-admin can assign pre-leads to any active admin or super-admin in that workspace.
 if admin_owner and not exists(
   select 1 from public.workspace_super_admins where org_id=p_org and user_id=p_actor
 ) then raise exception 'Only a super-admin can assign pre-leads to an admin or super-admin' using errcode='42501'; end if;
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
revoke all on function public.crm_assign_households(uuid,uuid,uuid,uuid[],jsonb) from public,anon,authenticated;
grant execute on function public.crm_assign_households(uuid,uuid,uuid,uuid[],jsonb) to service_role;

commit;
