-- Apply after 0026. Atomic archive/restore; permanent deletion only for revoked keys/archived estimates.
begin;
create or replace function public.crm_actor_all(p_org uuid,p_actor uuid) returns boolean language sql stable security definer set search_path='' as $$
select exists(select 1 from public.organization_members m join public.organizations o on o.id=m.org_id where m.org_id=p_org and m.user_id=p_actor and m.joined_at is not null and o.status='active' and (m.role::text='admin' or coalesce(o.theme->'member_roles'->>p_actor::text,m.role::text)='manager' or exists(select 1 from jsonb_array_elements(coalesce(o.theme->'custom_roles','[]'::jsonb)) r where r->>'id'=o.theme->'member_roles'->>p_actor::text and r->>'baseRole'='admin')));
$$;
create or replace function public.crm_actor_lead(p_org uuid,p_actor uuid,p_lead uuid) returns boolean language sql stable security definer set search_path='' as $$
select exists(select 1 from public.leads l join public.organization_members m on m.org_id=l.org_id join public.organizations o on o.id=m.org_id where l.org_id=p_org and l.id=p_lead and m.user_id=p_actor and m.joined_at is not null and o.status='active' and (public.crm_actor_all(p_org,p_actor) or l.assigned_to=p_actor));
$$;
create or replace function public.crm_actor_household(p_org uuid,p_actor uuid,p_household uuid) returns boolean language sql stable security definer set search_path='' as $$
select public.crm_actor_all(p_org,p_actor) or exists(select 1 from public.estimate_households h where h.org_id=p_org and h.id=p_household and (
public.crm_actor_lead(p_org,p_actor,h.evaluation_lead_id) or exists(select 1 from public.leads l where l.org_id=p_org and l.property_key=h.parcel_key and l.property_unit=h.unit_key and l.deleted_at is null and public.crm_actor_lead(p_org,p_actor,l.id)) or exists(select 1 from public.property_evaluation_intakes i where i.org_id=p_org and i.household_id=h.id and public.crm_actor_lead(p_org,p_actor,i.lead_id))));
$$;
create or replace function public.crm_bulk_action(p_org uuid,p_actor uuid,p_action text,p_items jsonb) returns void language plpgsql security definer set search_path='' as $$
declare item jsonb; lid uuid; stamp timestamptz; owner_id uuid; kind text; deleted boolean; allowed boolean;
begin
 if p_action not in ('archive','restore','delete') or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Invalid selection'; end if;
 if not exists(select 1 from public.organization_members m join public.organizations o on o.id=m.org_id where m.org_id=p_org and m.user_id=p_actor and m.joined_at is not null and o.status='active') then raise exception 'Active membership required'; end if;
 -- Match estimate saves/deletion: acquire intake locks before household locks.
 perform 1 from public.property_evaluation_intakes i where i.org_id=p_org and (
 exists(select 1 from jsonb_array_elements(p_items) t where t->>'kind'='household' and (t->>'id')::uuid=i.household_id)
 or exists(select 1 from jsonb_array_elements(p_items) t where t->>'kind'='intake' and (t->>'id')::uuid=i.id)) order by i.id for update;
 -- Stable lock order avoids deadlocks between overlapping selections.
 for item in select value from jsonb_array_elements(p_items) order by value->>'kind',value->>'id' loop
  lid:=(item->>'id')::uuid;kind:=item->>'kind';allowed:=false;
  if kind='lead' and p_action in ('archive','restore') then
   select deleted_at,assigned_to into stamp,owner_id from public.leads where org_id=p_org and id=lid for update;
   if not found or owner_id is distinct from (item->>'owner')::uuid then raise exception 'Record changed'; end if;
   allowed:=public.crm_actor_lead(p_org,p_actor,lid);
  elsif kind='household' then
   select archived_at into stamp from public.estimate_households where org_id=p_org and id=lid and latest_version>0 for update;
   if not found then raise exception 'Estimate unavailable'; end if;
   allowed:=public.crm_actor_household(p_org,p_actor,lid);
  elsif kind='intake' then
   select archived_at into stamp from public.property_evaluation_intakes where org_id=p_org and id=lid and household_id is null for update;
   if not found then raise exception 'Estimate changed'; end if;
   allowed:=public.crm_actor_all(p_org,p_actor) or exists(select 1 from public.property_evaluation_intakes i where i.org_id=p_org and i.id=lid and (public.crm_actor_lead(p_org,p_actor,i.lead_id) or public.crm_actor_lead(p_org,p_actor,i.evaluation_lead_id)));
  elsif kind='key' and p_action='delete' then
   select revoked_at into stamp from public.organization_api_keys where org_id=p_org and id=lid for update;
   if not found then raise exception 'Key unavailable'; end if;
   allowed:=exists(select 1 from public.organization_members where org_id=p_org and user_id=p_actor and role::text='admin' and joined_at is not null);
  else raise exception 'Unsupported action'; end if;
  if not allowed or stamp is distinct from (item->>'expected')::timestamptz then raise exception 'Record access or archive status changed'; end if;
  if p_action='archive' and stamp is not null then raise exception 'Already archived'; end if;
  if p_action='restore' and stamp is null then raise exception 'Already active'; end if;
  if p_action='delete' then
   if not exists(select 1 from public.organization_members where org_id=p_org and user_id=p_actor and role::text='admin' and joined_at is not null) then raise exception 'Admin access required for deletion'; end if;
   if stamp is null then raise exception 'Archive or revoke before deletion'; end if;
   if kind='key' then delete from public.organization_api_keys where org_id=p_org and id=lid;
   else select public.delete_archived_evaluation(p_org,kind,lid) into deleted; if not deleted then raise exception 'Estimate changed'; end if; end if;
  elsif kind='lead' then update public.leads set deleted_at=case when p_action='restore' then null else clock_timestamp() end where org_id=p_org and id=lid;
  elsif kind='household' then update public.estimate_households set archived_at=case when p_action='restore' then null else clock_timestamp() end where org_id=p_org and id=lid;
  else update public.property_evaluation_intakes set archived_at=case when p_action='restore' then null else clock_timestamp() end where org_id=p_org and id=lid; end if;
  insert into public.audit_log(org_id,actor_id,action,target_table,target_id,metadata) values(p_org,p_actor,'crm.bulk_'||p_action,kind,lid,'{}');
 end loop;
end $$;
revoke all on function public.crm_actor_all(uuid,uuid),public.crm_actor_lead(uuid,uuid,uuid),public.crm_actor_household(uuid,uuid,uuid),public.crm_bulk_action(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.crm_actor_all(uuid,uuid),public.crm_actor_lead(uuid,uuid,uuid),public.crm_actor_household(uuid,uuid,uuid),public.crm_bulk_action(uuid,uuid,text,jsonb) to service_role;

create or replace function public.crm_sales_performance_page(p_org uuid,p_page int default 1,p_size int default 5,p_search text default '') returns jsonb language sql stable security invoker set search_path='' as $$
with matching as materialized (
 select r.* from public.crm_sales_performance(p_org) r left join public.profiles p on p.id=r.user_id
 where p_search='' or position(lower(left(p_search,100)) in lower(coalesce(p.full_name,p.email,'')))>0
), selected as (select * from matching order by assigned desc,user_id limit least(greatest(p_size,1),25) offset (least(greatest(p_page,1),100000)-1)*least(greatest(p_size,1),25))
select jsonb_build_object('total',(select count(*) from matching),'rows',coalesce((select jsonb_agg(to_jsonb(s)) from selected s),'[]'::jsonb));
$$;
revoke all on function public.crm_sales_performance_page(uuid,int,int,text) from public,anon;
grant execute on function public.crm_sales_performance_page(uuid,int,int,text) to authenticated;

notify pgrst,'reload schema';
commit;
