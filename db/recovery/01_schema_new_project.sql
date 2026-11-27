-- ZeroGrid CRM recovery: SCHEMA ONLY, no recovered/private records.
-- TARGET ONLY: https://tqpvesfcjtiyrvvuqpqq.supabase.co
-- Run manually in that project's Supabase SQL Editor as the database owner.
-- Do not run on ecclynxvtsahjunozjxn or any populated/initialized CRM project.
-- Does not restore users/data, change .env, send emails, or switch production.
-- Stop on any error; the transaction rolls back the entire schema installation.

begin;
set local search_path = public, extensions, pg_catalog;

do $recovery_guard$
begin
  if to_regclass('public.organizations') is not null
    or to_regclass('public.leads') is not null
    or to_regclass('public.profiles') is not null then
    raise exception 'STOP: CRM schema already exists. This installer is for a fresh replacement only. Verify the destination and do not rerun blindly.';
  end if;
  if exists(select 1 from auth.users) then
    raise exception 'STOP: Replacement already has Auth users. Review before restoring original IDs.';
  end if;
end;
$recovery_guard$;

-- ======================================================================
-- SOURCE: 0001_servn_init.sql
-- ======================================================================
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

-- ======================================================================
-- SOURCE: 0002_leads_lost_reason.sql
-- ======================================================================
-- Additive: capture why a lead was marked as lost.
alter table public.leads
  add column if not exists lost_reason text;

comment on column public.leads.lost_reason is 'Optional free-text reason recorded when the lead status is set to lost.';

-- ======================================================================
-- SOURCE: 0003_leads_owner_qualified.sql
-- ======================================================================
-- Additive: "qualified" status, lead owner, and filter indexes.
do $$ begin
  alter type public.lead_status add value if not exists 'qualified' after 'contacted';
exception when duplicate_object then null; end $$;

alter table public.leads
  add column if not exists assigned_to uuid references auth.users(id) on delete set null;

create index if not exists idx_leads_org_assigned on public.leads(org_id, assigned_to);
create index if not exists idx_leads_org_service on public.leads(org_id, service_type);

-- ======================================================================
-- SOURCE: 0004_lead_tasks.sql
-- ======================================================================
-- Additive: tasks attached to leads, with an assignee and a due date.
do $$ begin
  create type public.task_status as enum ('open', 'done');
exception when duplicate_object then null; end $$;

create table if not exists public.lead_tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  due_date date not null,
  assigned_to uuid references auth.users(id) on delete set null,
  status public.task_status not null default 'open',
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

grant select, insert, update, delete on public.lead_tasks to authenticated;
grant all on public.lead_tasks to service_role;

alter table public.lead_tasks enable row level security;

create index if not exists idx_lead_tasks_org_assignee_due on public.lead_tasks(org_id, assigned_to, status, due_date);
create index if not exists idx_lead_tasks_lead on public.lead_tasks(lead_id);

drop trigger if exists set_updated_at on public.lead_tasks;
create trigger set_updated_at before update on public.lead_tasks
  for each row execute function public.set_updated_at();

-- Same org-scope guard as notes/activities: the lead must belong to the task's org.
create or replace function public.enforce_task_scope()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.org_id <> old.org_id or new.lead_id <> old.lead_id) then
    raise exception 'task org/lead cannot be changed';
  end if;
  if not exists (select 1 from public.leads l where l.id = new.lead_id and l.org_id = new.org_id) then
    raise exception 'lead does not belong to org';
  end if;
  if new.assigned_to is not null and not public.is_org_member(new.assigned_to, new.org_id) then
    raise exception 'assignee must be an org member';
  end if;
  return new;
end $$;

drop trigger if exists enforce_task_scope on public.lead_tasks;
create trigger enforce_task_scope before insert or update on public.lead_tasks
  for each row execute function public.enforce_task_scope();

drop policy if exists "tasks readable by org members" on public.lead_tasks;
create policy "tasks readable by org members"
on public.lead_tasks for select to authenticated
using (public.is_org_member(auth.uid(), org_id));

drop policy if exists "tasks insertable by org members" on public.lead_tasks;
create policy "tasks insertable by org members"
on public.lead_tasks for insert to authenticated
with check (public.is_org_member(auth.uid(), org_id) and created_by = auth.uid());

drop policy if exists "tasks updatable by org members" on public.lead_tasks;
create policy "tasks updatable by org members"
on public.lead_tasks for update to authenticated
using (public.is_org_member(auth.uid(), org_id))
with check (public.is_org_member(auth.uid(), org_id));

drop policy if exists "tasks deletable by creator or admin" on public.lead_tasks;
create policy "tasks deletable by creator or admin"
on public.lead_tasks for delete to authenticated
using (public.is_org_member(auth.uid(), org_id)
  and (created_by = auth.uid() or public.has_org_role(auth.uid(), org_id, 'admin')));

-- ======================================================================
-- SOURCE: 0005_quick_activity_guards.sql
-- ======================================================================
-- event_type is already text; metadata is already jsonb. No new columns or enum values.
-- Additive safeguard for new contact entries only; other activity types are unchanged.
CREATE OR REPLACE FUNCTION public.validate_quick_contact_activity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  contact_type text;
  contact_outcome text;
  contact_note text;
  happened_at timestamptz;
BEGIN
  IF NEW.event_type NOT IN ('call_logged', 'text_logged', 'visit_logged') THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL OR NEW.actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Contact activity actor must be the authenticated user';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.org_id = NEW.org_id AND m.user_id = auth.uid()
      AND m.role::text IN ('admin', 'sales')
  ) THEN
    RAISE EXCEPTION 'Only admin and sales members can log contact activity';
  END IF;

  -- Hold the lead stable through the insert, including concurrent archiving.
  PERFORM 1 FROM public.leads l
  WHERE l.id = NEW.lead_id AND l.org_id = NEW.org_id AND l.deleted_at IS NULL
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cannot log contact activity on an archived or missing lead';
  END IF;

  contact_type := replace(NEW.event_type, '_logged', '');
  IF jsonb_typeof(NEW.metadata) IS DISTINCT FROM 'object'
    OR NEW.metadata->>'type' IS DISTINCT FROM contact_type THEN
    RAISE EXCEPTION 'Invalid contact activity type';
  END IF;
  contact_outcome := NEW.metadata->>'outcome';
  IF contact_outcome IS NOT NULL AND contact_outcome <> '' AND NOT (
    (contact_type = 'call' AND contact_outcome IN ('Answered', 'No answer', 'Left voicemail')) OR
    (contact_type = 'text' AND contact_outcome IN ('Sent', 'Replied')) OR
    (contact_type = 'visit' AND contact_outcome IN ('Completed', 'No one home'))
  ) THEN
    RAISE EXCEPTION 'Outcome does not match contact activity type';
  END IF;
  IF NEW.metadata ? 'note' AND jsonb_typeof(NEW.metadata->'note') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Contact note must be text';
  END IF;
  contact_note := btrim(coalesce(NEW.metadata->>'note', ''));
  IF char_length(contact_note) > 500 THEN
    RAISE EXCEPTION 'Contact note must be 500 characters or fewer';
  END IF;
  happened_at := coalesce((NEW.metadata->>'occurred_at')::timestamptz, statement_timestamp());
  IF NOT isfinite(happened_at) OR happened_at > statement_timestamp() THEN
    RAISE EXCEPTION 'Contact time cannot be in the future';
  END IF;
  NEW.metadata := NEW.metadata || jsonb_build_object('note', contact_note, 'occurred_at', happened_at);
  NEW.created_at := statement_timestamp();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_quick_contact_activity ON public.lead_activities;
CREATE TRIGGER validate_quick_contact_activity
BEFORE INSERT ON public.lead_activities
FOR EACH ROW EXECUTE FUNCTION public.validate_quick_contact_activity();

-- Existing authenticated SELECT/INSERT grants and org-scoped RLS remain intact.
-- No UPDATE or DELETE permission is added for activity history.

-- ======================================================================
-- SOURCE: 0006_custom_roles_and_permissions.sql
-- ======================================================================
-- ============================================================================
-- Migration: 0006_custom_roles_and_permissions.sql
-- Description: Optional dedicated tables for custom roles and permissions.
-- Note: ZeroGridCRM seamlessly manages custom roles via the organization configuration
--       and PostgreSQL enum-safe base roles ('admin', 'sales'). This migration provides
--       a dedicated relational table structure if preferred in your Supabase database.
-- ============================================================================

-- 1. Create table for organization custom roles
create table if not exists public.organization_roles (
  id text primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 60),
  description text default '',
  base_role public.org_role not null default 'sales',
  is_system boolean not null default false,
  permissions text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Index by organization
create index if not exists idx_org_roles_org on public.organization_roles(org_id);

-- 3. Enable RLS
alter table public.organization_roles enable row level security;

-- 4. RLS policies
drop policy if exists "roles readable by org members" on public.organization_roles;
create policy "roles readable by org members"
on public.organization_roles for select to authenticated
using (public.is_org_member(auth.uid(), org_id) or public.is_platform_admin(auth.uid()));

drop policy if exists "roles managed by org admins" on public.organization_roles;
create policy "roles managed by org admins"
on public.organization_roles for all to authenticated
using (public.has_org_role(auth.uid(), org_id, 'admin') or public.is_platform_admin(auth.uid()))
with check (public.has_org_role(auth.uid(), org_id, 'admin') or public.is_platform_admin(auth.uid()));

grant select, insert, update, delete on public.organization_roles to authenticated;
grant all on public.organization_roles to service_role;

-- ======================================================================
-- SOURCE: 0006_org_theme.sql
-- ======================================================================
-- 0006_org_theme.sql
-- Add theme jsonb column to public.organizations for per-organization branding.
-- Safe to re-run. RLS already delegates SELECT to members and UPDATE to admins.

alter table public.organizations
add column if not exists theme jsonb default null;

-- ======================================================================
-- SOURCE: 0007_lead_workflow_and_installation.sql
-- ======================================================================
-- ============================================================================
-- Migration: 0007_lead_workflow_and_installation.sql
-- Description: Add installation progress tracking, stage history, and deadlines
-- ============================================================================

-- 1. Add workflow and installation stage columns to leads table
alter table public.leads
  add column if not exists installation_stage text not null default 'not_started',
  add column if not exists stage_updated_at timestamptz not null default now(),
  add column if not exists stage_due_date date,
  add column if not exists stage_history jsonb not null default '[]'::jsonb;

-- 2. Create performance indexes
create index if not exists idx_leads_installation_stage
  on public.leads(org_id, installation_stage);

create index if not exists idx_leads_stage_due_date
  on public.leads(org_id, stage_due_date);

-- ======================================================================
-- SOURCE: 0008_manual_team_invitations.sql
-- ======================================================================
-- Run in your Supabase SQL Editor. Existing memberships are preserved.

create table if not exists public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email = lower(btrim(email))),
  full_name text not null,
  role_id text not null,
  invited_by uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz
);
create unique index if not exists organization_invitations_pending_email
  on public.organization_invitations(org_id, email)
  where accepted_at is null and revoked_at is null;
alter table public.organization_invitations enable row level security;
revoke all on public.organization_invitations from public, anon, authenticated;
grant all on public.organization_invitations to service_role;

-- Server validates current inviter/role authority before this service-only RPC.
-- Consumption, membership activation and custom-role assignment are atomic.
create or replace function public.accept_organization_invitation(
  _token_hash text, _user_id uuid, _role_id text, _base_role public.org_role
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  invitation public.organization_invitations;
  account_email text;
begin
  select * into invitation from public.organization_invitations
    where token_hash = _token_hash for update;
  if not found or invitation.accepted_at is not null or invitation.revoked_at is not null
    or invitation.expires_at <= now() or invitation.role_id <> _role_id then
    raise exception 'Invitation is invalid, expired, or already used';
  end if;
  select email into account_email from auth.users where id = _user_id;
  if account_email is null or lower(account_email) <> invitation.email then
    raise exception 'Sign in with the invited email address';
  end if;
  perform 1 from public.organizations where id = invitation.org_id and status = 'active' for update;
  if not found then raise exception 'Organization is unavailable'; end if;
  insert into public.organization_members(org_id, user_id, role, invited_email, joined_at)
    values(invitation.org_id, _user_id, _base_role, invitation.email, now())
    on conflict (org_id, user_id) do update
      set role = excluded.role, joined_at = excluded.joined_at
      where public.organization_members.joined_at is null;
  if not found then raise exception 'You are already an active member'; end if;
  update public.organizations
    set theme = jsonb_set(coalesce(theme, '{}'::jsonb), '{member_roles}',
      (case when jsonb_typeof(theme->'member_roles') = 'object'
        then theme->'member_roles' else '{}'::jsonb end) || jsonb_build_object(_user_id::text, _role_id))
    where id = invitation.org_id;
  update public.organization_invitations set accepted_at = now(), accepted_by = _user_id
    where id = invitation.id;
  return invitation.org_id;
end $$;
revoke all on function public.accept_organization_invitation(text, uuid, text, public.org_role)
  from public, anon, authenticated;
grant execute on function public.accept_organization_invitation(text, uuid, text, public.org_role)
  to service_role;

-- ======================================================================
-- SOURCE: 0009_property_prospects.sql
-- ======================================================================
-- Run manually in Supabase SQL Editor. No existing lead data is changed.

create table if not exists public.property_prospects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  parcel_key text not null check (length(parcel_key) between 1 and 250),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  retrieved_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  lead_id uuid references public.leads(id) on delete set null,
  unique(org_id, parcel_key)
);
create index if not exists property_prospects_org_created on public.property_prospects(org_id, created_at desc);
alter table public.property_prospects enable row level security;
-- All access goes through authenticated, org-scoped server functions which check
-- active membership + inbox.view/inbox.qualify (and leads.edit for linking).
revoke all on public.property_prospects from public, anon, authenticated;
grant all on public.property_prospects to service_role;

-- ======================================================================
-- SOURCE: 0010_household_estimates.sql
-- ======================================================================
-- Run in your Supabase SQL Editor after review. Independent of proposal storage.

create table if not exists public.estimate_households (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  parcel_key text not null check (length(parcel_key) between 1 and 250),
  footprint text not null,
  unit_key text not null check (length(unit_key) between 1 and 100),
  unit_label text not null,
  parcel_snapshot jsonb not null check (jsonb_typeof(parcel_snapshot) = 'object'),
  latest_version integer not null default 0 check (latest_version >= 0),
  updated_at timestamptz not null default now(),
  unique(org_id, parcel_key, unit_key),
  unique(org_id, id)
);
create table if not exists public.household_estimate_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  household_id uuid not null,
  version integer not null check (version > 0),
  request_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  foreign key (org_id, household_id) references public.estimate_households(org_id, id) on delete cascade,
  unique(household_id, version),
  unique(org_id, request_id)
);
create index if not exists estimate_households_org_updated on public.estimate_households(org_id, updated_at desc, id);
create index if not exists estimate_households_org_footprint on public.estimate_households(org_id, footprint);
create index if not exists household_estimates_org_history on public.household_estimate_versions(org_id, household_id, version desc);
alter table public.estimate_households enable row level security;
alter table public.household_estimate_versions enable row level security;
revoke all on public.estimate_households, public.household_estimate_versions from public, anon, authenticated;
revoke all on public.estimate_households, public.household_estimate_versions from service_role;
grant select on public.estimate_households, public.household_estimate_versions to service_role;

-- One transaction: lock the household, reject stale edits, append history, advance latest.
-- Clients cannot call this function directly. Server checks membership/permissions first.
create or replace function public.append_household_estimate(
  p_org_id uuid, p_parcel_key text, p_footprint text, p_unit_key text, p_unit_label text,
  p_snapshot jsonb, p_payload jsonb, p_actor uuid, p_request_id uuid, p_expected_version integer
) returns public.household_estimate_versions
language plpgsql security definer set search_path = '' as $$
declare
  h public.estimate_households;
  v public.household_estimate_versions;
begin
  insert into public.estimate_households(org_id, parcel_key, footprint, unit_key, unit_label, parcel_snapshot)
  values(p_org_id, p_parcel_key, p_footprint, p_unit_key, p_unit_label, p_snapshot)
  on conflict (org_id, parcel_key, unit_key) do nothing;
  select * into strict h from public.estimate_households
    where org_id = p_org_id and parcel_key = p_parcel_key and unit_key = p_unit_key for update;
  select * into v from public.household_estimate_versions where org_id = p_org_id and request_id = p_request_id;
  if found then
    if v.household_id <> h.id then raise exception 'Request identifier belongs to another household'; end if;
    return v;
  end if;
  if h.latest_version <> p_expected_version then
    raise exception 'Estimate changed. Refresh history before generating another version.';
  end if;
  insert into public.household_estimate_versions(org_id, household_id, version, request_id, created_by, payload)
    values(p_org_id, h.id, h.latest_version + 1, p_request_id, p_actor, p_payload) returning * into v;
  update public.estimate_households set latest_version = v.version, updated_at = v.created_at,
    parcel_snapshot = p_snapshot, footprint = p_footprint, unit_label = p_unit_label where id = h.id;
  return v;
end;
$$;
revoke all on function public.append_household_estimate(uuid,text,text,text,text,jsonb,jsonb,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.append_household_estimate(uuid,text,text,text,text,jsonb,jsonb,uuid,uuid,integer) to service_role;
create or replace function public.household_estimate_status(p_org_id uuid, p_footprints text[])
returns table(footprint text, household_count bigint, recalculated boolean)
language sql stable security invoker set search_path = '' as $$
  select h.footprint, count(*), bool_or(h.latest_version > 1)
  from public.estimate_households h
  where h.org_id = p_org_id and h.footprint = any(p_footprints) and h.latest_version > 0
  group by h.footprint;
$$;
revoke all on function public.household_estimate_status(uuid,text[]) from public, anon, authenticated;
grant execute on function public.household_estimate_status(uuid,text[]) to service_role;

-- Supabase may install pgcrypto in extensions. Resolve its digest() explicitly
-- through a trusted schema search path for the existing API-key helper.
alter function public.resolve_api_key(text) set search_path = public, extensions, pg_catalog;

commit;

-- Return expected feature tables. These must all exist after a successful run.
select name, to_regclass('public.' || name) is not null as installed
from (values ('organizations'), ('organization_members'), ('leads'),
 ('lead_tasks'), ('organization_invitations'), ('property_prospects'),
 ('estimate_households'), ('household_estimate_versions')) as required(name);
