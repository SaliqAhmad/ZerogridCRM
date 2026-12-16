-- Apply in Supabase SQL Editor. Only authenticated CRM server handlers use this RPC.
begin;
create table if not exists public.sales_live_locations (
  org_id uuid not null,
  user_id uuid not null,
  session_id uuid not null,
  longitude double precision not null check (longitude between -73.55 and -69.84),
  latitude double precision not null check (latitude between 41.19 and 42.91),
  simulated boolean not null,
  updated_at timestamptz not null default now(),
  primary key (org_id,user_id),
  foreign key (org_id,user_id) references public.organization_members(org_id,user_id) on delete cascade
);
alter table public.sales_live_locations enable row level security;
revoke all on public.sales_live_locations from public,anon,authenticated;

create or replace function public.crm_live_locations(
  p_org uuid, p_actor uuid, p_session uuid default null,
  p_point double precision[] default null, p_simulated boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  -- One latest fix per rep. Clear abandoned shares on the next workspace read/write.
  delete from public.sales_live_locations where org_id=p_org and updated_at <= now()-interval '45 seconds';
  if p_session is null then
    return (select coalesce(jsonb_agg(jsonb_build_object(
      'userId',l.user_id,'point',jsonb_build_array(l.longitude,l.latitude),
      'simulated',l.simulated,'updatedAt',l.updated_at
    ) order by l.user_id),'[]'::jsonb)
    from public.sales_live_locations l join public.organization_members m using(org_id,user_id)
    where l.org_id=p_org and m.joined_at is not null and m.role::text='sales'
      and l.updated_at > now()-interval '45 seconds');
  end if;
  if p_point is null then
    delete from public.sales_live_locations where org_id=p_org and user_id=p_actor and session_id=p_session;
  else
    insert into public.sales_live_locations(org_id,user_id,session_id,longitude,latitude,simulated)
    values(p_org,p_actor,p_session,p_point[1],p_point[2],p_simulated)
    on conflict(org_id,user_id) do update set session_id=excluded.session_id,
      longitude=excluded.longitude,latitude=excluded.latitude,simulated=excluded.simulated,updated_at=now();
  end if;
  return '[]'::jsonb;
end $$;
revoke all on function public.crm_live_locations(uuid,uuid,uuid,double precision[],boolean) from public,anon,authenticated;
grant execute on function public.crm_live_locations(uuid,uuid,uuid,double precision[],boolean) to service_role;
notify pgrst,'reload schema';
commit;
