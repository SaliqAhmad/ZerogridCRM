-- Servn — multi-tenant CRM core schema
-- Run against your own Supabase project (SQL editor or `supabase db push`).

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------- enums
do $$ begin
  create type public.org_status as enum ('active', 'suspended');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.org_role as enum ('admin', 'sales');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.service_type as enum ('solar', 'hvac', 'roofing');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.lead_status as enum ('new', 'contacted', 'qualified', 'quoted', 'won', 'lost');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- utils
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------- tables
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_admins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$'),
  logo_url text,
  status public.org_status not null default 'active',
  owner_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.org_role not null default 'sales',
  invited_email text,
  invited_at timestamptz not null default now(),
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, user_id)
);

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 160),
  email text,
  phone text,
  address text,
  service_type public.service_type not null default 'solar',
  status public.lead_status not null default 'new',
  source text not null default 'manual',
  estimated_value numeric(12,2),
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email is not null or phone is not null)
);

create table if not exists public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  content text not null check (length(btrim(content)) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.lead_activities (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  description text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organization_api_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  key_hash text not null unique,
  key_prefix text not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_table text,
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.api_rate_limits (
  api_key_id uuid not null references public.organization_api_keys(id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null default 0,
  primary key (api_key_id, window_start)
);

create table if not exists public.api_idempotency_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  idempotency_key text not null,
  lead_id uuid references public.leads(id) on delete cascade,
  response jsonb not null,
  created_at timestamptz not null default now(),
  unique (org_id, idempotency_key)
);

-- ---------------------------------------------------------------- indexes
create index if not exists idx_org_members_user on public.organization_members(user_id);
create index if not exists idx_org_members_org on public.organization_members(org_id);
create index if not exists idx_leads_org_status on public.leads(org_id, status);
create index if not exists idx_leads_org_created on public.leads(org_id, created_at desc);
create index if not exists idx_leads_created_by on public.leads(created_by);
create index if not exists idx_leads_search on public.leads
  using gin ((coalesce(name,'') || ' ' || coalesce(email,'') || ' ' || coalesce(phone,'')) gin_trgm_ops);
create index if not exists idx_lead_notes_lead on public.lead_notes(lead_id);
create index if not exists idx_lead_notes_org on public.lead_notes(org_id);
create index if not exists idx_lead_activities_lead on public.lead_activities(lead_id);
create index if not exists idx_lead_activities_org on public.lead_activities(org_id);
create index if not exists idx_api_keys_org on public.organization_api_keys(org_id);
create index if not exists idx_audit_org_created on public.audit_log(org_id, created_at desc);
create index if not exists idx_orgs_owner on public.organizations(owner_id);

-- ---------------------------------------------------------------- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','platform_admins','organizations','organization_members','leads',
    'lead_notes','lead_activities','organization_api_keys','audit_log'
  ] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format(
      'create trigger set_updated_at before update on public.%I
       for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- profile trigger
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- auth helpers
create or replace function public.is_platform_admin(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins pa where pa.user_id = _user_id)
$$;

create or replace function public.is_org_member(_user_id uuid, _org_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    where m.user_id = _user_id and m.org_id = _org_id
  )
$$;

create or replace function public.has_org_role(_user_id uuid, _org_id uuid, _role public.org_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    where m.user_id = _user_id and m.org_id = _org_id and m.role = _role
  )
$$;

-- ---------------------------------------------------------------- org scope guards
create or replace function public.enforce_org_scope()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.org_id is null then
    raise exception 'org_id is required';
  end if;
  if tg_op = 'UPDATE' and new.org_id <> old.org_id then
    raise exception 'org_id cannot be changed';
  end if;
  if tg_table_name in ('lead_notes','lead_activities') then
    if not exists (select 1 from public.leads l where l.id = new.lead_id and l.org_id = new.org_id) then
      raise exception 'lead does not belong to org';
    end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['leads','lead_notes','lead_activities'] loop
    execute format('drop trigger if exists enforce_org_scope on public.%I', t);
    execute format(
      'create trigger enforce_org_scope before insert or update on public.%I
       for each row execute function public.enforce_org_scope()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- audit triggers
create or replace function public.audit_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _action text;
  _org uuid;
  _meta jsonb := '{}'::jsonb;
begin
  if tg_table_name = 'organizations' then
    _org := new.id;
    if tg_op = 'INSERT' then
      _action := 'organization.created';
    elsif new.status is distinct from old.status then
      _action := 'organization.status_changed';
      _meta := jsonb_build_object('from', old.status, 'to', new.status);
    else
      return new;
    end if;
  elsif tg_table_name = 'organization_members' then
    _org := coalesce(new.org_id, old.org_id);
    if tg_op = 'INSERT' then
      _action := 'member.invited';
      _meta := jsonb_build_object('user_id', new.user_id, 'role', new.role);
    elsif tg_op = 'DELETE' then
      _action := 'member.removed';
      _meta := jsonb_build_object('user_id', old.user_id);
    elsif new.role is distinct from old.role then
      _action := 'member.role_changed';
      _meta := jsonb_build_object('user_id', new.user_id, 'from', old.role, 'to', new.role);
    else
      return new;
    end if;
  elsif tg_table_name = 'organization_api_keys' then
    _org := coalesce(new.org_id, old.org_id);
    if tg_op = 'INSERT' then
      _action := 'api_key.created';
      _meta := jsonb_build_object('name', new.name, 'prefix', new.key_prefix);
    elsif tg_op = 'UPDATE' and new.revoked_at is not null and old.revoked_at is null then
      _action := 'api_key.revoked';
      _meta := jsonb_build_object('name', new.name, 'prefix', new.key_prefix);
    else
      return new;
    end if;
  elsif tg_table_name = 'leads' then
    _org := coalesce(new.org_id, old.org_id);
    if tg_op = 'UPDATE' and new.status is distinct from old.status then
      _action := 'lead.status_changed';
      _meta := jsonb_build_object('from', old.status, 'to', new.status);
    else
      return coalesce(new, old);
    end if;
  else
    return coalesce(new, old);
  end if;

  insert into public.audit_log (org_id, actor_id, action, target_table, target_id, metadata)
  values (_org, auth.uid(), _action, tg_table_name, coalesce(new.id, old.id), _meta);

  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['organizations','organization_members','organization_api_keys','leads'] loop
    execute format('drop trigger if exists audit_event on public.%I', t);
    execute format(
      'create trigger audit_event after insert or update or delete on public.%I
       for each row execute function public.audit_event()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- api key resolution + rate limit
create or replace function public.resolve_api_key(key text)
returns table (api_key_id uuid, org_id uuid)
language plpgsql security definer set search_path = public as $$
declare
  _hash text := encode(digest(key, 'sha256'), 'hex');
begin
  return query
  update public.organization_api_keys k
     set last_used_at = now()
   where k.key_hash = _hash
     and k.revoked_at is null
     and exists (select 1 from public.organizations o where o.id = k.org_id and o.status = 'active')
  returning k.id, k.org_id;
end $$;

create or replace function public.check_rate_limit(_api_key_id uuid, _limit integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  _window timestamptz := date_trunc('minute', now());
  _count integer;
begin
  insert into public.api_rate_limits (api_key_id, window_start, request_count)
  values (_api_key_id, _window, 1)
  on conflict (api_key_id, window_start)
    do update set request_count = public.api_rate_limits.request_count + 1
  returning request_count into _count;

  delete from public.api_rate_limits where window_start < now() - interval '10 minutes';
  return _count <= _limit;
end $$;

-- ---------------------------------------------------------------- grants
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;

grant select on public.platform_admins to authenticated;
grant all on public.platform_admins to service_role;

grant select, insert, update on public.organizations to authenticated;
grant all on public.organizations to service_role;

grant select, insert, update, delete on public.organization_members to authenticated;
grant all on public.organization_members to service_role;

grant select, insert, update, delete on public.leads to authenticated;
grant all on public.leads to service_role;

grant select, insert, update, delete on public.lead_notes to authenticated;
grant all on public.lead_notes to service_role;

grant select, insert on public.lead_activities to authenticated;
grant all on public.lead_activities to service_role;

grant select, insert, update on public.organization_api_keys to authenticated;
grant all on public.organization_api_keys to service_role;

grant select on public.audit_log to authenticated;
grant all on public.audit_log to service_role;

grant all on public.api_rate_limits to service_role;
grant all on public.api_idempotency_keys to service_role;

grant execute on function public.is_platform_admin(uuid) to authenticated;
grant execute on function public.is_org_member(uuid, uuid) to authenticated;
grant execute on function public.has_org_role(uuid, uuid, public.org_role) to authenticated;
grant execute on function public.resolve_api_key(text) to service_role;
grant execute on function public.check_rate_limit(uuid, integer) to service_role;

-- ---------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.platform_admins enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.leads enable row level security;
alter table public.lead_notes enable row level security;
alter table public.lead_activities enable row level security;
alter table public.organization_api_keys enable row level security;
alter table public.audit_log enable row level security;
alter table public.api_rate_limits enable row level security;
alter table public.api_idempotency_keys enable row level security;

drop policy if exists "profiles readable by self, peers, platform admins" on public.profiles;
create policy "profiles readable by self, peers, platform admins"
on public.profiles for select to authenticated
using (
  id = auth.uid()
  or public.is_platform_admin(auth.uid())
  or exists (
    select 1 from public.organization_members m1
    join public.organization_members m2 on m1.org_id = m2.org_id
    where m1.user_id = auth.uid() and m2.user_id = public.profiles.id
  )
);

drop policy if exists "profiles updatable by owner" on public.profiles;
create policy "profiles updatable by owner"
on public.profiles for update to authenticated
using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "platform admins visible to platform admins" on public.platform_admins;
create policy "platform admins visible to platform admins"
on public.platform_admins for select to authenticated
using (user_id = auth.uid() or public.is_platform_admin(auth.uid()));

drop policy if exists "orgs visible to members and platform admins" on public.organizations;
create policy "orgs visible to members and platform admins"
on public.organizations for select to authenticated
using (public.is_org_member(auth.uid(), id) or public.is_platform_admin(auth.uid()));

drop policy if exists "orgs updatable by org admins and platform admins" on public.organizations;
create policy "orgs updatable by org admins and platform admins"
on public.organizations for update to authenticated
using (public.has_org_role(auth.uid(), id, 'admin') or public.is_platform_admin(auth.uid()))
with check (public.has_org_role(auth.uid(), id, 'admin') or public.is_platform_admin(auth.uid()));

drop policy if exists "orgs insertable by platform admins" on public.organizations;
create policy "orgs insertable by platform admins"
on public.organizations for insert to authenticated
with check (public.is_platform_admin(auth.uid()));

drop policy if exists "members visible within org" on public.organization_members;
create policy "members visible within org"
on public.organization_members for select to authenticated
using (user_id = auth.uid() or public.is_org_member(auth.uid(), org_id) or public.is_platform_admin(auth.uid()));

drop policy if exists "members managed by org admins" on public.organization_members;
create policy "members managed by org admins"
on public.organization_members for all to authenticated
using (public.has_org_role(auth.uid(), org_id, 'admin') or public.is_platform_admin(auth.uid()))
with check (public.has_org_role(auth.uid(), org_id, 'admin') or public.is_platform_admin(auth.uid()));

drop policy if exists "leads readable by org members" on public.leads;
create policy "leads readable by org members"
on public.leads for select to authenticated
using (public.is_org_member(auth.uid(), org_id) or public.is_platform_admin(auth.uid()));

drop policy if exists "leads insertable by org members" on public.leads;
create policy "leads insertable by org members"
on public.leads for insert to authenticated
with check (public.is_org_member(auth.uid(), org_id));

drop policy if exists "leads updatable by org members" on public.leads;
create policy "leads updatable by org members"
on public.leads for update to authenticated
using (public.is_org_member(auth.uid(), org_id))
with check (public.is_org_member(auth.uid(), org_id));

drop policy if exists "leads deletable by org admins" on public.leads;
create policy "leads deletable by org admins"
on public.leads for delete to authenticated
using (public.has_org_role(auth.uid(), org_id, 'admin'));

drop policy if exists "notes readable by org members" on public.lead_notes;
create policy "notes readable by org members"
on public.lead_notes for select to authenticated
using (public.is_org_member(auth.uid(), org_id));

drop policy if exists "notes writable by org members" on public.lead_notes;
create policy "notes writable by org members"
on public.lead_notes for insert to authenticated
with check (public.is_org_member(auth.uid(), org_id) and user_id = auth.uid());

drop policy if exists "notes deletable by author or admin" on public.lead_notes;
create policy "notes deletable by author or admin"
on public.lead_notes for delete to authenticated
using (public.is_org_member(auth.uid(), org_id) and (user_id = auth.uid() or public.has_org_role(auth.uid(), org_id, 'admin')));

drop policy if exists "activities readable by org members" on public.lead_activities;
create policy "activities readable by org members"
on public.lead_activities for select to authenticated
using (public.is_org_member(auth.uid(), org_id));

drop policy if exists "activities writable by org members" on public.lead_activities;
create policy "activities writable by org members"
on public.lead_activities for insert to authenticated
with check (public.is_org_member(auth.uid(), org_id));

drop policy if exists "api keys managed by org admins" on public.organization_api_keys;
create policy "api keys managed by org admins"
on public.organization_api_keys for all to authenticated
using (public.has_org_role(auth.uid(), org_id, 'admin') or public.is_platform_admin(auth.uid()))
with check (public.has_org_role(auth.uid(), org_id, 'admin') or public.is_platform_admin(auth.uid()));

drop policy if exists "audit readable by org admins" on public.audit_log;
create policy "audit readable by org admins"
on public.audit_log for select to authenticated
using (
  public.is_platform_admin(auth.uid())
  or (org_id is not null and public.has_org_role(auth.uid(), org_id, 'admin'))
);

-- ---------------------------------------------------------------- storage (logos / avatars, 1MB, png/jpg/webp)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-assets', 'org-assets', true, 1048576, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = 1048576,
      allowed_mime_types = array['image/png','image/jpeg','image/webp'];

drop policy if exists "org assets are public read" on storage.objects;
create policy "org assets are public read"
on storage.objects for select to public
using (bucket_id = 'org-assets');

drop policy if exists "org assets writable by members" on storage.objects;
create policy "org assets writable by members"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'org-assets'
  and public.is_org_member(auth.uid(), nullif(split_part(name, '/', 1), '')::uuid)
);
