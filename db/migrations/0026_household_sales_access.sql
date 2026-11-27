-- Apply after 0025. Preserves leads, workflows, estimate versions and financial restrictions.
begin;
alter table public.leads add column if not exists property_key text;
alter table public.leads add column if not exists property_unit text;
alter table public.leads add column if not exists outreach_status text not null default 'not_contacted'
  check(outreach_status in ('not_contacted','contacted','visited','follow_up','interested','not_interested'));
create index if not exists leads_sales_workload on public.leads(org_id,assigned_to,outreach_status) where deleted_at is null;
create index if not exists activities_sales_performance on public.lead_activities(org_id,actor_id,event_type,lead_id);
create unique index if not exists leads_property_identity on public.leads(org_id,property_key,property_unit) where property_key is not null and deleted_at is null;
-- Only map-linked pre-leads may lack contact details. Existing form/API validation remains.
alter table public.leads drop constraint if exists leads_check;
alter table public.leads drop constraint if exists leads_contact_or_property;
alter table public.leads add constraint leads_contact_or_property check(email is not null or phone is not null or (is_prelead and property_key is not null and property_unit is not null));

create or replace function public.crm_all_households(p_org uuid) returns boolean
language sql stable security definer set search_path='' as $$
select exists(select 1 from public.organization_members m join public.organizations o on o.id=m.org_id
where m.org_id=p_org and m.user_id=auth.uid() and m.joined_at is not null and o.status='active'
and (m.role::text='admin' or coalesce(o.theme->'member_roles'->>auth.uid()::text,m.role::text)='manager'
or exists(select 1 from jsonb_array_elements(coalesce(o.theme->'custom_roles','[]'::jsonb)) r
where r->>'id'=o.theme->'member_roles'->>auth.uid()::text and r->>'baseRole'='admin')));
$$;
create or replace function public.crm_can_read_lead(p_org uuid,p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
select exists(select 1 from public.leads l join public.organization_members m on m.org_id=l.org_id
join public.organizations o on o.id=m.org_id
where l.org_id=p_org and l.id=p_id and l.deleted_at is null and m.user_id=auth.uid()
and m.joined_at is not null and o.status='active' and (public.crm_all_households(p_org) or l.assigned_to=auth.uid()));
$$;
create or replace function public.crm_can_read_household(p_org uuid,p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
select public.crm_all_households(p_org) or exists(
select 1 from public.estimate_households h where h.org_id=p_org and h.id=p_id and (
public.crm_can_read_lead(p_org,h.evaluation_lead_id) or exists(select 1 from public.leads l where l.org_id=p_org
and l.property_key=h.parcel_key and l.property_unit=h.unit_key and public.crm_can_read_lead(p_org,l.id))
or exists(select 1 from public.property_evaluation_intakes i where i.org_id=p_org and i.household_id=h.id and public.crm_can_read_lead(p_org,i.lead_id))));
$$;
create or replace function public.crm_can_read_intake(p_org uuid,p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
select public.crm_all_households(p_org) or exists(select 1 from public.property_evaluation_intakes i where i.org_id=p_org and i.id=p_id
and (public.crm_can_read_lead(p_org,i.lead_id) or public.crm_can_read_lead(p_org,i.evaluation_lead_id)
or (i.household_id is not null and public.crm_can_read_household(p_org,i.household_id))));
$$;
create or replace function public.crm_access_ready() returns boolean language sql stable as $$select true$$;
revoke all on function public.crm_all_households(uuid),public.crm_can_read_lead(uuid,uuid),public.crm_can_read_household(uuid,uuid),public.crm_can_read_intake(uuid,uuid),public.crm_access_ready() from public,anon;
grant execute on function public.crm_all_households(uuid),public.crm_can_read_lead(uuid,uuid),public.crm_can_read_household(uuid,uuid),public.crm_can_read_intake(uuid,uuid),public.crm_access_ready() to authenticated,service_role;

drop policy if exists crm_assigned_lead_read on public.leads;
create policy crm_assigned_lead_read on public.leads as restrictive for select to authenticated using(public.crm_can_read_lead(org_id,id));
drop policy if exists crm_assigned_lead_update on public.leads;
create policy crm_assigned_lead_update on public.leads as restrictive for update to authenticated using(public.crm_can_read_lead(org_id,id)) with check(public.crm_can_read_lead(org_id,id));
drop policy if exists crm_assigned_note_read on public.lead_notes;
create policy crm_assigned_note_read on public.lead_notes as restrictive for select to authenticated using(public.crm_can_read_lead(org_id,lead_id));
drop policy if exists crm_assigned_note_write on public.lead_notes;
create policy crm_assigned_note_write on public.lead_notes as restrictive for insert to authenticated with check(public.crm_can_read_lead(org_id,lead_id));
drop policy if exists crm_assigned_note_update on public.lead_notes;
create policy crm_assigned_note_update on public.lead_notes as restrictive for update to authenticated using(public.crm_can_read_lead(org_id,lead_id)) with check(public.crm_can_read_lead(org_id,lead_id));
drop policy if exists crm_assigned_note_delete on public.lead_notes;
create policy crm_assigned_note_delete on public.lead_notes as restrictive for delete to authenticated using(public.crm_can_read_lead(org_id,lead_id));
drop policy if exists crm_assigned_activity_read on public.lead_activities;
create policy crm_assigned_activity_read on public.lead_activities as restrictive for select to authenticated using(public.crm_can_read_lead(org_id,lead_id));
drop policy if exists crm_assigned_activity_write on public.lead_activities;
create policy crm_assigned_activity_write on public.lead_activities as restrictive for insert to authenticated with check(public.crm_can_read_lead(org_id,lead_id) and actor_id=auth.uid());
drop policy if exists crm_assigned_task_read on public.lead_tasks;
create policy crm_assigned_task_read on public.lead_tasks as restrictive for select to authenticated using(public.crm_can_read_lead(org_id,lead_id) or auth.uid()=any(assignee_ids));
drop policy if exists crm_assigned_task_update on public.lead_tasks;
create policy crm_assigned_task_update on public.lead_tasks as restrictive for update to authenticated using(public.crm_can_read_lead(org_id,lead_id) or auth.uid()=any(assignee_ids)) with check(public.crm_can_read_lead(org_id,lead_id) or auth.uid()=any(assignee_ids));
drop policy if exists crm_assigned_task_insert on public.lead_tasks;
create policy crm_assigned_task_insert on public.lead_tasks as restrictive for insert to authenticated with check(public.crm_can_read_lead(org_id,lead_id));
drop policy if exists crm_assigned_task_delete on public.lead_tasks;
create policy crm_assigned_task_delete on public.lead_tasks as restrictive for delete to authenticated using(public.crm_can_read_lead(org_id,lead_id));
-- Service-only write paths continue to check permissions and identity in server functions.
grant select on public.estimate_households,public.household_estimate_versions,public.property_evaluation_intakes,public.property_prospects,public.property_evaluation_queue to authenticated;
drop policy if exists crm_assigned_estimates on public.estimate_households;
create policy crm_assigned_estimates on public.estimate_households for select to authenticated using(public.workspace_has_permission(org_id,'proposals.view') and public.crm_can_read_household(org_id,id));
drop policy if exists crm_assigned_versions on public.household_estimate_versions;
create policy crm_assigned_versions on public.household_estimate_versions for select to authenticated using(public.workspace_has_permission(org_id,'proposals.view') and public.crm_can_read_household(org_id,household_id));
drop policy if exists crm_assigned_intakes on public.property_evaluation_intakes;
create policy crm_assigned_intakes on public.property_evaluation_intakes for select to authenticated using(public.workspace_has_permission(org_id,'proposals.view') and public.crm_can_read_intake(org_id,id));
drop policy if exists crm_assigned_prospects on public.property_prospects;
create policy crm_assigned_prospects on public.property_prospects for select to authenticated using(public.workspace_has_permission(org_id,'inbox.view') and (public.crm_all_households(org_id) or public.crm_can_read_lead(org_id,lead_id)));

create or replace function public.crm_protect_assignment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.role()='service_role' then return new; end if;
 if tg_op='UPDATE' then
   if new.is_prelead is distinct from old.is_prelead then raise exception 'Use the conversion workflow'; end if;
   if new.outreach_status is distinct from old.outreach_status and pg_trigger_depth()=1 then raise exception 'Use the outreach action to preserve history'; end if;
   if (new.assigned_to is distinct from old.assigned_to or new.property_key is distinct from old.property_key or new.property_unit is distinct from old.property_unit)
   and not public.has_org_role(auth.uid(),old.org_id,'admin') then raise exception 'Only Admins can assign households'; end if;
 else
   if not public.has_org_role(auth.uid(),new.org_id,'admin') and new.assigned_to is distinct from auth.uid() then raise exception 'New records must be assigned to yourself'; end if;
 end if;
 return new;
end $$;
drop trigger if exists crm_assignment_guard on public.leads;
create trigger crm_assignment_guard before insert or update on public.leads for each row execute function public.crm_protect_assignment();

-- A single transaction validates the whole batch, avoids property duplicates and records attribution.
create or replace function public.crm_assign_households(p_org uuid,p_actor uuid,p_owner uuid,p_leads uuid[],p_properties jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare item jsonb; lid uuid; prior uuid; stamp timestamptz:=now(); effective text; candidates uuid[];
begin
 if cardinality(p_leads)+jsonb_array_length(p_properties)>100 or cardinality(p_leads)+jsonb_array_length(p_properties)=0 then raise exception 'Select 1-100 households'; end if;
 if not exists(select 1 from public.organization_members m join public.organizations o on o.id=m.org_id where m.org_id=p_org and m.user_id=p_actor and m.role::text='admin' and m.joined_at is not null and o.status='active') then raise exception 'Administrator access required'; end if;
 select coalesce(o.theme->'member_roles'->>p_owner::text,m.role::text) into effective from public.organization_members m join public.organizations o on o.id=m.org_id where m.org_id=p_org and m.user_id=p_owner and m.joined_at is not null;
 if effective is null or effective in ('admin','super_admin','manager','viewer') then raise exception 'Choose a joined salesperson'; end if;
 foreach lid in array p_leads loop
   select assigned_to into prior from public.leads where org_id=p_org and id=lid and deleted_at is null for update;
   if not found then raise exception 'Household unavailable'; end if;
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

create or replace function public.crm_update_outreach(p_org uuid,p_lead uuid,p_actor uuid,p_status text,p_note text,p_followup timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare old_status text; owner_id uuid;
begin
 select outreach_status,assigned_to into old_status,owner_id from public.leads where org_id=p_org and id=p_lead and deleted_at is null for update;
 if not found then raise exception 'Household unavailable'; end if;
 update public.leads set outreach_status=p_status where org_id=p_org and id=p_lead;
 insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata) values(p_org,p_lead,p_actor,'outreach_updated','Outreach status updated',jsonb_build_object('previous_status',old_status,'status',p_status,'note',p_note));
 if p_followup is not null and not exists(select 1 from public.lead_tasks where org_id=p_org and lead_id=p_lead and title='Household follow-up' and status='open' and due_date=p_followup::date) then
 if owner_id is null then raise exception 'Assign a salesperson before scheduling a follow-up'; end if;
 insert into public.lead_tasks(org_id,lead_id,title,due_date,assigned_to,assignee_ids,created_by,status) values(p_org,p_lead,'Household follow-up',p_followup::date,owner_id,array[owner_id],p_actor,'open');
 end if;
end $$;
revoke all on function public.crm_update_outreach(uuid,uuid,uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.crm_update_outreach(uuid,uuid,uuid,text,text,timestamptz) to service_role;
drop policy if exists crm_task_notification_scope on public.task_assignment_notifications;
create policy crm_task_notification_scope on public.task_assignment_notifications as restrictive for select to authenticated
using(exists(select 1 from public.lead_tasks t where t.id=task_id));
drop policy if exists crm_lead_notification_scope on public.workspace_notifications;
create policy crm_lead_notification_scope on public.workspace_notifications as restrictive for select to authenticated
using(kind<>'lead' or exists(select 1 from public.leads l where l.id::text=target_id and public.crm_can_read_lead(l.org_id,l.id)));

create or replace function public.crm_conversion_credit() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.is_prelead and not new.is_prelead then
 insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
 values(new.org_id,new.id,new.assigned_to,'household_converted','Conversion credited to assigned salesperson',jsonb_build_object('owner_at_conversion',new.assigned_to));
 end if;
 return new;
end $$;
drop trigger if exists crm_conversion_credit on public.leads;
create trigger crm_conversion_credit after update of is_prelead on public.leads for each row execute function public.crm_conversion_credit();
create or replace function public.crm_sales_performance(p_org uuid)
returns table(user_id uuid,assigned bigint,contacted bigint,visited bigint,hits bigint,followups bigint,interested bigint,converted bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.workspace_has_permission(p_org,'inbox.view') then raise exception 'Workspace permission required'; end if;
 return query
 with people as (
 select m.user_id from public.organization_members m join public.organizations o on o.id=m.org_id
 where m.org_id=p_org and m.joined_at is not null and m.role::text='sales'
 and coalesce(o.theme->'member_roles'->>m.user_id::text,m.role::text) not in ('manager','viewer')
 and (public.crm_all_households(p_org) or m.user_id=auth.uid())
 ), work as (
 select l.assigned_to,count(*) n,count(*) filter(where l.outreach_status='interested') interested_n
 from public.leads l where l.org_id=p_org and l.deleted_at is null group by l.assigned_to
 ), activity as (
 select a.actor_id,
 count(distinct a.lead_id) filter(where (a.event_type='call_logged' and a.metadata->>'outcome'='Answered') or (a.event_type='text_logged' and a.metadata->>'outcome'='Replied')) contacted_n,
 count(distinct a.lead_id) filter(where a.event_type='visit_logged' and a.metadata->>'outcome'='Completed') visited_n,
 count(distinct a.lead_id) filter(where (a.event_type='call_logged' and a.metadata->>'outcome'='Answered') or (a.event_type='text_logged' and a.metadata->>'outcome'='Replied') or (a.event_type='visit_logged' and a.metadata->>'outcome'='Completed')) hit_n,
 count(distinct a.lead_id) filter(where a.event_type='household_converted') converted_n
 from public.lead_activities a where a.org_id=p_org group by a.actor_id
 ), followups as (
 select l.assigned_to,count(distinct t.id) n from public.lead_tasks t join public.leads l on l.id=t.lead_id and l.org_id=t.org_id
 where t.org_id=p_org and l.deleted_at is null and t.status='open' and t.title='Household follow-up' group by l.assigned_to
 )
 select p.user_id,coalesce(w.n,0),coalesce(a.contacted_n,0),coalesce(a.visited_n,0),coalesce(a.hit_n,0),coalesce(f.n,0),coalesce(w.interested_n,0),coalesce(a.converted_n,0)
 from people p left join work w on w.assigned_to=p.user_id left join activity a on a.actor_id=p.user_id left join followups f on f.assigned_to=p.user_id;
end $$;
revoke all on function public.crm_sales_performance(uuid) from public,anon;
grant execute on function public.crm_sales_performance(uuid) to authenticated;
create or replace function public.notify_workspace_lead_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    delete from public.workspace_notifications where org_id = old.org_id
      and kind = 'lead' and target_id = old.id::text;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if old.assigned_to is not distinct from new.assigned_to and old.is_prelead = new.is_prelead
      and old.deleted_at is not distinct from new.deleted_at then return new; end if;
  end if;
  delete from public.workspace_notifications where org_id = new.org_id
    and kind = 'lead' and target_id = new.id::text;
  if new.assigned_to is not null and new.deleted_at is null
    and new.assigned_to is distinct from auth.uid() and exists (
      select 1 from public.organization_members m where m.org_id = new.org_id
      and m.user_id = new.assigned_to and m.joined_at is not null
    ) then
    insert into public.workspace_notifications(org_id,user_id,kind,target_id)
    values (new.org_id,new.assigned_to,'lead',new.id::text)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.notify_workspace_lead_assignment() from public, anon, authenticated;
drop trigger if exists notify_workspace_lead_assignment on public.leads;
create trigger notify_workspace_lead_assignment after insert or update of assigned_to, is_prelead, deleted_at or delete
  on public.leads for each row execute function public.notify_workspace_lead_assignment();

create or replace view public.workspace_notification_feed with (security_invoker = true) as
select n.org_id,n.user_id,n.kind,n.target_id,n.occurred_at,n.read_at,
  case when l.is_prelead then 'Household assigned' else 'Lead assigned' end as title,l.name as detail,l.id as lead_id,null::uuid as room_id
from public.workspace_notifications n join public.leads l
  on n.kind = 'lead' and l.id::text = n.target_id and l.org_id = n.org_id
where l.deleted_at is null
union all
select n.org_id,n.user_id,n.kind,n.target_id,n.occurred_at,n.read_at,
  'Chat mention',coalesce(r.name,'General'),null::uuid,m.room_id
from public.workspace_notifications n join public.chat_messages m
  on n.kind = 'mention' and m.id::text = n.target_id and m.org_id = n.org_id
left join public.chat_rooms r on r.id = m.room_id and r.org_id = m.org_id
where m.deleted_at is null
union all
select n.org_id,n.user_id,'task',n.task_id::text,n.assigned_at,n.read_at,
  'Task assigned',t.title,t.lead_id,null::uuid
from public.task_assignment_notifications n join public.lead_tasks t
  on t.id = n.task_id and t.org_id = n.org_id
join public.leads l on l.id = t.lead_id and l.org_id = n.org_id and l.deleted_at is null
where t.status = 'open' and public.can_use_workspace_chat(n.org_id);
revoke all on public.workspace_notification_feed from public, anon, authenticated;
grant select on public.workspace_notification_feed to authenticated;

create or replace function public.crm_estimate_map_status(p_org uuid,p_footprints text[])
returns table(footprint text,household_count bigint,recalculated boolean) language sql stable security invoker set search_path='' as $$
select h.footprint,count(*),bool_or(h.latest_version>1) from public.estimate_households h
where h.org_id=p_org and h.latest_version>0 and h.footprint=any(p_footprints) group by h.footprint;
$$;
revoke all on function public.crm_estimate_map_status(uuid,text[]) from public,anon;
grant execute on function public.crm_estimate_map_status(uuid,text[]) to authenticated,service_role;

create or replace function public.crm_protect_sales_activity() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' and new.event_type in ('household_assigned','household_converted','outreach_updated') then raise exception 'This event is recorded by the CRM'; end if;
 return new;
end $$;
drop trigger if exists crm_sales_activity_guard on public.lead_activities;
create trigger crm_sales_activity_guard before insert on public.lead_activities for each row execute function public.crm_protect_sales_activity();
create or replace function public.crm_contact_outreach() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (new.event_type='call_logged' and new.metadata->>'outcome'='Answered') or (new.event_type='text_logged' and new.metadata->>'outcome'='Replied') then
 update public.leads set outreach_status='contacted' where org_id=new.org_id and id=new.lead_id and outreach_status='not_contacted';
 elsif new.event_type='visit_logged' and new.metadata->>'outcome'='Completed' then
 update public.leads set outreach_status='visited' where org_id=new.org_id and id=new.lead_id and outreach_status in ('not_contacted','contacted');
 end if;
 return new;
end $$;
drop trigger if exists crm_contact_outreach on public.lead_activities;
create trigger crm_contact_outreach after insert on public.lead_activities for each row execute function public.crm_contact_outreach();

notify pgrst,'reload schema';
commit;
