-- Run after 0061 in Supabase SQL Editor. No GPS data is stored.
begin;
create table if not exists public.sales_territories (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references public.organizations(id) on delete cascade,
 town_id integer not null,
 name text not null check (length(btrim(name)) between 1 and 80),
 boundary jsonb not null check(jsonb_typeof(boundary)='array' and jsonb_array_length(boundary) between 3 and 160),
 owner_id uuid not null,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 revision integer not null default 1,
 unique(org_id,id)
);
create unique index if not exists territory_town_names on public.sales_territories(org_id,town_id,lower(btrim(name)));
create table if not exists public.sales_territory_doors (
 org_id uuid not null,
 territory_id uuid not null,
 lead_id uuid not null references public.leads(id) on delete cascade,
 parcel_key text not null,
 point jsonb not null,
 primary key(territory_id,lead_id),
 foreign key(org_id,territory_id) references public.sales_territories(org_id,id) on delete cascade
);
alter table public.sales_territories enable row level security;
alter table public.sales_territory_doors enable row level security;
revoke all on public.sales_territories,public.sales_territory_doors from public,anon,authenticated;

-- Coverage counts a real visit, including unsuccessful knocks. Do not move a door
-- that has changed hands, been contacted, converted, archived or opted out.
create index if not exists territory_activity_history on public.lead_activities(org_id,lead_id,event_type)
 where event_type in ('visit_logged','text_logged','call_logged','outreach_updated');
create or replace function public.crm_territory_coverage(p_org uuid,p_id uuid)
returns table(lead_id uuid,point jsonb,owner_id uuid,visited boolean,available boolean)
language sql stable security definer set search_path='' as $$
 select l.id,d.point,l.assigned_to,a.visited,
   l.is_prelead and l.status='new' and l.assigned_to=t.owner_id and l.outreach_status='not_contacted'
   and not a.touched and not public.crm_knock_blocked(p_org,l.id)
 from public.sales_territories t
 join public.sales_territory_doors d on d.org_id=t.org_id and d.territory_id=t.id
 join public.leads l on l.id=d.lead_id and l.org_id=d.org_id and l.property_key=d.parcel_key
 cross join lateral (
   select count(*) filter(where event_type='visit_logged')>0 visited,
          count(*) filter(where event_type in ('visit_logged','text_logged','call_logged','outreach_updated'))>0 touched
   from public.lead_activities where org_id=p_org and lead_id=l.id
     and event_type in ('visit_logged','text_logged','call_logged','outreach_updated')
 ) a
 where t.org_id=p_org and t.id=p_id and l.deleted_at is null;
$$;

create or replace function public.crm_list_territories(p_org uuid,p_actor uuid,p_town integer)
returns jsonb language sql stable security definer set search_path='' as $$
 with access as (select public.crm_actor_all(p_org,p_actor) as admin)
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'boundary',t.boundary,
 'owner',t.owner_id,'revision',t.revision,'doors',(
   select coalesce(jsonb_agg(jsonb_build_object('point',c.point,'visited',c.visited,
     'available',coalesce(c.available,false),'id',c.lead_id) order by c.lead_id),'[]')
   from public.crm_territory_coverage(p_org,t.id) c where access.admin or c.owner_id=p_actor
 )) order by t.name),'[]')
 from public.sales_territories t cross join access
 where t.org_id=p_org and t.town_id=p_town and (access.admin or t.owner_id=p_actor);
$$;

-- Include older direct assignments in the town heatmap. The server matches
-- these assessment keys to the current town catalog, never to GPS history.
create or replace function public.crm_town_coverage(p_org uuid,p_actor uuid,p_town integer)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('key',l.property_key,'visited',a.visited,
    'available',l.is_prelead and l.status='new' and l.outreach_status='not_contacted'
      and not a.touched and not public.crm_knock_blocked(p_org,l.id))),'[]')
 from public.leads l cross join lateral (
   select count(*) filter(where event_type='visit_logged')>0 visited,
          count(*) filter(where event_type in ('visit_logged','text_logged','call_logged','outreach_updated'))>0 touched
   from public.lead_activities where org_id=p_org and lead_id=l.id
     and event_type in ('visit_logged','text_logged','call_logged','outreach_updated')
 ) a
 where l.org_id=p_org and l.deleted_at is null and l.assigned_to is not null
   and l.property_key like '['||p_town::text||',%'
   and (l.assigned_to=p_actor or public.crm_actor_all(p_org,p_actor));
$$;
revoke all on function public.crm_town_coverage(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.crm_town_coverage(uuid,uuid,integer) to service_role;

-- With no expected keys this is a read-only preview. At confirmation lock in
-- parcel order, repeat every exclusion and compare the exact reviewed set.
create or replace function public.crm_create_territory(p_org uuid,p_actor uuid,p_town integer,p_boundary jsonb,
 p_properties jsonb,p_name text,p_owner uuid,p_expected text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare k text; eligible text[]:='{}'; protected_count int:=0; existing_count int:=0;
 tid uuid; items jsonb; denied boolean;
begin
 if not public.crm_actor_all(p_org,p_actor) then raise exception 'Admin required'; end if;
 if jsonb_array_length(p_properties)>100 then raise exception 'Too many doors'; end if;
 for k in select distinct value->>'key' from jsonb_array_elements(p_properties) order by 1 loop
   if p_expected is not null then
     perform pg_advisory_xact_lock(hashtextextended(p_org::text||k,0));
     perform pg_advisory_xact_lock(hashtextextended(p_org::text||k||'single',0));
   end if;
   select exists(select 1 from public.canvass_blocks where org_id=p_org and parcel_key=k and lifted_at is null) into denied;
   if denied then protected_count:=protected_count+1;
   elsif exists(select 1 from public.leads where org_id=p_org and property_key=k and deleted_at is null)
     or exists(select 1 from public.property_prospects where org_id=p_org and parcel_key=k and lead_id is not null)
     or exists(select 1 from public.estimate_households where org_id=p_org and parcel_key=k and evaluation_lead_id is not null)
     or exists(select 1 from public.property_evaluation_intakes where org_id=p_org and parcel_key=k and (lead_id is not null or evaluation_lead_id is not null))
     then existing_count:=existing_count+1;
   else eligible:=array_append(eligible,k); end if;
 end loop;
 if p_expected is not null then
   if cardinality(eligible)=0 or eligible is distinct from p_expected then raise exception 'Preview changed'; end if;
   insert into public.sales_territories(org_id,town_id,name,boundary,owner_id,created_by)
    values(p_org,p_town,btrim(p_name),p_boundary,p_owner,p_actor) returning id into tid;
   select jsonb_agg(value order by value->>'key') into items from jsonb_array_elements(p_properties) where value->>'key'=any(eligible);
   perform public.crm_assign_households(p_org,p_actor,p_owner,'{}'::uuid[],items);
   insert into public.sales_territory_doors(org_id,territory_id,lead_id,parcel_key,point)
     select p_org,tid,l.id,l.property_key,x.value->'point' from jsonb_array_elements(items) x
     join public.leads l on l.org_id=p_org and l.property_key=x.value->>'key' and l.property_unit='single'
       and l.deleted_at is null and l.assigned_to=p_owner;
   if (select count(*) from public.sales_territory_doors where territory_id=tid)<>cardinality(eligible)
     then raise exception 'Preview changed'; end if;
 end if;
 return jsonb_build_object('id',tid,'keys',eligible,'blocked',protected_count,'existing',existing_count);
end $$;

create or replace function public.crm_handoff_territory(p_org uuid,p_actor uuid,p_id uuid,p_revision integer,p_owner uuid,p_expected uuid[])
returns void language plpgsql security definer set search_path='' as $$
declare ids uuid[];
begin
 if not public.crm_actor_all(p_org,p_actor) then raise exception 'Admin required'; end if;
 perform 1 from public.sales_territories where id=p_id and org_id=p_org and revision=p_revision and owner_id<>p_owner for update;
 if not found then raise exception 'Preview changed'; end if;
 perform 1 from public.leads l join public.sales_territory_doors d on d.lead_id=l.id and d.org_id=l.org_id
   where d.territory_id=p_id and d.org_id=p_org order by l.id for update of l;
 select array_agg(lead_id order by lead_id) into ids from public.crm_territory_coverage(p_org,p_id) where available;
 if ids is null or ids is distinct from p_expected then raise exception 'Preview changed'; end if;
 perform public.crm_assign_households(p_org,p_actor,p_owner,ids,'[]'::jsonb);
 update public.sales_territories set owner_id=p_owner,revision=revision+1 where id=p_id and org_id=p_org;
end $$;
revoke all on function public.crm_territory_coverage(uuid,uuid),public.crm_list_territories(uuid,uuid,integer),
 public.crm_create_territory(uuid,uuid,integer,jsonb,jsonb,text,uuid,text[]),
 public.crm_handoff_territory(uuid,uuid,uuid,integer,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.crm_list_territories(uuid,uuid,integer),
 public.crm_create_territory(uuid,uuid,integer,jsonb,jsonb,text,uuid,text[]),
 public.crm_handoff_territory(uuid,uuid,uuid,integer,uuid,uuid[]) to service_role;
notify pgrst,'reload schema';
commit;
