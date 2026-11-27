-- Run after 0044 with the matching application.
begin;

create table public.workspace_owners (
  org_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key(org_id,user_id),
  foreign key(org_id,user_id) references public.organization_members(org_id,user_id) on delete cascade
);
create table public.ownership_change_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  requested_by uuid not null references auth.users(id),
  target_user_id uuid not null references auth.users(id),
  status text not null default 'pending' check(status in ('pending','approved','declined','cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now()+interval '7 days'),
  resolved_at timestamptz,
  check(requested_by<>target_user_id)
);
create unique index ownership_change_pending_target on public.ownership_change_requests(org_id,target_user_id)
  where status='pending';
alter table public.workspace_owners enable row level security;
alter table public.ownership_change_requests enable row level security;
revoke all on public.workspace_owners,public.ownership_change_requests from public,anon,authenticated,service_role;
grant select on public.workspace_owners,public.ownership_change_requests to service_role;

-- Existing organizations keep their owner. ZeroGrid has the explicitly approved pair.
insert into public.workspace_owners(org_id,user_id)
  select o.id,m.user_id from public.organizations o join public.organization_members m
    on m.org_id=o.id and m.user_id=o.owner_id and m.joined_at is not null;
do $$
declare
  org uuid := '33fd5846-363f-4c53-8eb5-dd492c732aaf';
  mohsin uuid; patrick uuid; hanan uuid;
begin
  if exists(select 1 from public.organizations where id=org) then
    perform 1 from public.organizations where id=org for update;
    select m.user_id into strict mohsin from public.organization_members m join auth.users u on u.id=m.user_id
      where m.org_id=org and m.joined_at is not null and lower(u.email)='mohsin@zerogridhomes.com';
    select m.user_id into strict patrick from public.organization_members m join auth.users u on u.id=m.user_id
      where m.org_id=org and m.joined_at is not null and lower(u.email)='patrick@zerogridhomes.com';
    select m.user_id into strict hanan from public.organization_members m join auth.users u on u.id=m.user_id
      where m.org_id=org and m.joined_at is not null and lower(u.email)='hanan@evecture.com';
    delete from public.workspace_owners where org_id=org;
    insert into public.workspace_owners(org_id,user_id) values(org,mohsin),(org,patrick);
    insert into public.workspace_super_admins(org_id,user_id) values(org,mohsin),(org,patrick) on conflict do nothing;
    delete from public.workspace_super_admins where org_id=org and user_id=hanan;
    update public.organization_members set role='admin' where org_id=org and user_id in (mohsin,patrick,hanan);
    -- Legacy pointer remains a co-owner for compatibility with existing integrations.
    update public.organizations set owner_id=mohsin,
      theme=jsonb_set(coalesce(theme,'{}'::jsonb),'{member_roles}',
        coalesce(theme->'member_roles','{}'::jsonb)||jsonb_build_object(
          mohsin::text,'super_admin',patrick::text,'super_admin',hanan::text,'admin'))
      where id=org;
    insert into public.audit_log(org_id,actor_id,action,target_table,target_id,metadata)
      values(org,null,'ownership.coowners_configured','organizations',org,
        jsonb_build_object('coowners',jsonb_build_array(mohsin,patrick),'regular_admin',hanan,
          'reason','Explicit CRM operator request'));
  end if;
end;
$$;
-- Ownership always includes the full Super Admin permission set.
insert into public.workspace_super_admins(org_id,user_id)
  select org_id,user_id from public.workspace_owners on conflict do nothing;
update public.organization_members m set role='admin' where exists(
  select 1 from public.workspace_owners w where w.org_id=m.org_id and w.user_id=m.user_id);

create function public.protect_coowner_membership()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.workspace_owners where org_id=old.org_id and user_id=old.user_id)
    and exists(select 1 from public.organizations where id=old.org_id) then
    if tg_op='DELETE' then raise exception 'This co-owner must approve stepping down before removal.' using errcode='42501'; end if;
    if new.role<>'admin' or new.joined_at is null or new.org_id<>old.org_id or new.user_id<>old.user_id then
      raise exception 'Co-owner membership is protected.' using errcode='42501';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger protect_coowner_membership before delete or update on public.organization_members
  for each row execute function public.protect_coowner_membership();

create function public.protect_coowner_super_access()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.workspace_owners where org_id=old.org_id and user_id=old.user_id)
    and exists(select 1 from public.organizations where id=old.org_id) then
    raise exception 'Co-owner access changes require their approval.' using errcode='42501';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger protect_coowner_super_access before delete or update on public.workspace_super_admins
  for each row execute function public.protect_coowner_super_access();

create function public.protect_coowner_roster()
returns trigger language plpgsql security definer set search_path='' as $$
declare request_id text;
begin
  perform 1 from public.organizations where id=old.org_id for update;
  if not found then return old; end if;
  if tg_op='UPDATE' then raise exception 'Change ownership through the approval flow.' using errcode='42501'; end if;
  if (select count(*) from public.workspace_owners where org_id=old.org_id)<=1 then
    raise exception 'Keep at least one active co-owner.' using errcode='23514';
  end if;
  request_id := current_setting('app.approved_ownership_request',true);
  if not exists(select 1 from public.ownership_change_requests where id::text=request_id
    and org_id=old.org_id and target_user_id=old.user_id and status='approved') then
    raise exception 'This co-owner must approve stepping down.' using errcode='42501';
  end if;
  return old;
end;
$$;
create trigger protect_coowner_roster before delete or update on public.workspace_owners
  for each row execute function public.protect_coowner_roster();

create function public.request_coowner_stepdown(p_org uuid,p_actor uuid,p_target uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare request_id uuid;
begin
  perform 1 from public.organizations where id=p_org and status='active' for update;
  if not found then raise exception 'Workspace unavailable.'; end if;
  if p_actor=p_target then raise exception 'Another co-owner must request this change.'; end if;
  if not exists(select 1 from public.workspace_owners w join public.organization_members m
    on m.org_id=w.org_id and m.user_id=w.user_id
    where w.org_id=p_org and w.user_id=p_actor and m.joined_at is not null)
    or not exists(select 1 from public.workspace_owners w join public.organization_members m
    on m.org_id=w.org_id and m.user_id=w.user_id
    where w.org_id=p_org and w.user_id=p_target and m.joined_at is not null) then
    raise exception 'Only active co-owners can request ownership changes.' using errcode='42501';
  end if;
  update public.ownership_change_requests set status='cancelled',resolved_at=now()
    where org_id=p_org and target_user_id=p_target and status='pending' and expires_at<=now();
  if exists(select 1 from public.ownership_change_requests where org_id=p_org
    and target_user_id=p_target and status='pending') then raise exception 'An approval request is already pending.'; end if;
  insert into public.ownership_change_requests(org_id,requested_by,target_user_id)
    values(p_org,p_actor,p_target) returning id into request_id;
  insert into public.audit_log(org_id,actor_id,action,target_table,target_id,metadata)
    values(p_org,p_actor,'ownership.stepdown_requested','ownership_change_requests',request_id,
      jsonb_build_object('target_user_id',p_target));
  return request_id;
end;
$$;

create function public.respond_coowner_stepdown(p_org uuid,p_actor uuid,p_request uuid,p_decision text)
returns void language plpgsql security definer set search_path='' as $$
declare request public.ownership_change_requests; remaining uuid;
begin
  perform 1 from public.organizations where id=p_org and status='active' for update;
  if not found then raise exception 'Workspace unavailable.'; end if;
  select * into request from public.ownership_change_requests where org_id=p_org and id=p_request for update;
  if not found or request.status<>'pending' or request.expires_at<=now() then
    raise exception 'This request has expired or already been handled.';
  end if;
  if p_decision not in ('approve','decline','cancel') or p_decision is null then
    raise exception 'Choose a valid response.';
  end if;
  if not exists(select 1 from public.workspace_owners w join public.organization_members m
    on m.org_id=w.org_id and m.user_id=w.user_id
    where w.org_id=p_org and w.user_id=p_actor and m.joined_at is not null) then
    raise exception 'Active co-owner access required.' using errcode='42501';
  end if;
  if (p_decision='cancel' and p_actor<>request.requested_by)
    or (p_decision<>'cancel' and p_actor<>request.target_user_id) then
    raise exception 'Only the affected co-owner can approve or decline this change.' using errcode='42501';
  end if;
  if p_decision='approve' then
    if not exists(select 1 from public.workspace_owners where org_id=p_org and user_id=request.requested_by) then
      raise exception 'The requesting co-owner is no longer an owner.';
    end if;
    select user_id into remaining from public.workspace_owners
      where org_id=p_org and user_id<>p_actor order by created_at,user_id limit 1;
    if remaining is null then raise exception 'Keep at least one active co-owner.' using errcode='23514'; end if;
    update public.ownership_change_requests set status='approved',resolved_at=now() where id=request.id;
    perform set_config('app.approved_ownership_request',request.id::text,true);
    delete from public.workspace_owners where org_id=p_org and user_id=p_actor;
    update public.organizations set owner_id=case when owner_id=p_actor then remaining else owner_id end,
      theme=jsonb_set(coalesce(theme,'{}'::jsonb),'{member_roles}',
        coalesce(theme->'member_roles','{}'::jsonb)||jsonb_build_object(p_actor::text,'admin'))
      where id=p_org;
    delete from public.workspace_super_admins where org_id=p_org and user_id=p_actor;
    update public.organization_members set role='admin' where org_id=p_org and user_id=p_actor;
    update public.ownership_change_requests set status='cancelled',resolved_at=now()
      where org_id=p_org and status='pending' and (requested_by=p_actor or target_user_id=p_actor);
  else
    update public.ownership_change_requests set
      status=case when p_decision='cancel' then 'cancelled' else 'declined' end,resolved_at=now()
      where id=request.id;
  end if;
  insert into public.audit_log(org_id,actor_id,action,target_table,target_id,metadata)
    values(p_org,p_actor,'ownership.stepdown_'||p_decision,'ownership_change_requests',request.id,
      jsonb_build_object('target_user_id',request.target_user_id));
end;
$$;

revoke all on function public.protect_coowner_membership() from public,anon,authenticated,service_role;
revoke all on function public.protect_coowner_super_access() from public,anon,authenticated,service_role;
revoke all on function public.protect_coowner_roster() from public,anon,authenticated,service_role;
revoke all on function public.request_coowner_stepdown(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.respond_coowner_stepdown(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.request_coowner_stepdown(uuid,uuid,uuid) to service_role;
grant execute on function public.respond_coowner_stepdown(uuid,uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
