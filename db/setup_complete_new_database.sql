-- ===================================================================
-- COMPLETE SUPABASE SETUP SCRIPT FOR NEW DATABASE
-- Run this entire script in your Supabase SQL Editor
-- ===================================================================


-- >>>>>>>>>>>>>> db/migrations/0001_servn_init.sql <<<<<<<<<<<<<<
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


-- >>>>>>>>>>>>>> db/migrations/0002_leads_lost_reason.sql <<<<<<<<<<<<<<
-- Additive: capture why a lead was marked as lost.
alter table public.leads
  add column if not exists lost_reason text;

comment on column public.leads.lost_reason is 'Optional free-text reason recorded when the lead status is set to lost.';


-- >>>>>>>>>>>>>> db/migrations/0003_leads_owner_qualified.sql <<<<<<<<<<<<<<
-- Additive: "qualified" status, lead owner, and filter indexes.
-- 'qualified' is already included in the public.lead_status enum definition above.

alter table public.leads
  add column if not exists assigned_to uuid references auth.users(id) on delete set null;

create index if not exists idx_leads_org_assigned on public.leads(org_id, assigned_to);
create index if not exists idx_leads_org_service on public.leads(org_id, service_type);


-- >>>>>>>>>>>>>> db/migrations/0004_lead_tasks.sql <<<<<<<<<<<<<<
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


-- >>>>>>>>>>>>>> db/migrations/0005_quick_activity_guards.sql <<<<<<<<<<<<<<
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

-- >>>>>>>>>>>>>> db/migrations/0006_org_theme.sql <<<<<<<<<<<<<<
-- 0006_org_theme.sql
-- Add theme jsonb column to public.organizations for per-organization branding.
-- Safe to re-run. RLS already delegates SELECT to members and UPDATE to admins.

alter table public.organizations
add column if not exists theme jsonb default null;


-- >>>>>>>>>>>>>> db/seed/0001_platform_admin.sql <<<<<<<<<<<<<<
-- One-time bootstrap of the Servn platform admin.
--
-- WARNING: DO NOT RUN IN PRODUCTION WITH EXAMPLE OR DEFAULT VALUES.
-- This script requires credentials to be supplied at runtime and refuses
-- to execute with empty, default, or obviously weak passwords.
--
-- How to supply runtime inputs:
-- 1. In psql (via -c "set ..."):
--      psql "$DATABASE_URL" \
--        -c "set app.platform_admin_email = 'admin@yourdomain.com';" \
--        -c "set app.platform_admin_password = 'YourStrongPassword123!';" \
--        -f db/seed/0001_platform_admin.sql
--
-- 2. In Supabase SQL Editor:
--      set app.platform_admin_email = 'admin@yourdomain.com';
--      set app.platform_admin_password = 'YourStrongPassword123!';
--      -- Execute this script in the same tab.
--
-- SECURITY NOTE:
-- After running this script in the Supabase SQL Editor, delete the saved snippet
-- so the plaintext password is not retained in your query history.
-- Alternatively, create the user directly in the Supabase Dashboard (Authentication > Users)
-- and then insert only their user ID into public.platform_admins:
--   insert into public.platform_admins (user_id) values ('<user-uuid>');

do $$
declare
  _email text := coalesce(
    nullif(current_setting('app.platform_admin_email', true), ''),
    nullif(current_setting('app.admin_email', true), '')
  );
  _password text := coalesce(
    nullif(current_setting('app.platform_admin_password', true), ''),
    nullif(current_setting('app.admin_password', true), '')
  );
  _user_id uuid;
begin
  -- If credentials are not supplied, gracefully skip without aborting the rest of setup
  if _email is null or _password is null then
    raise notice 'Skipping platform admin bootstrap: no credentials supplied';
    return;
  end if;

  -- 1. Validate runtime email input
  if _email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'Platform admin bootstrap aborted: invalid email format. Provide a valid email at runtime via: SET app.platform_admin_email = ''admin@yourdomain.com'';';
  end if;

  if lower(_email) in ('admin@servn.app', 'admin@example.com', 'admin@test.com') then
    raise exception 'Platform admin bootstrap aborted: cannot use example email "%" in production. Provide your actual organization admin email.', _email;
  end if;

  -- 2. Validate runtime password input (refuse empty or obviously weak passwords)
  if length(_password) < 10 then
    raise exception 'Platform admin bootstrap aborted: password must be at least 10 characters long. Provide via: SET app.platform_admin_password = ''...'';';
  end if;

  if lower(_password) in (
    'changeme!2026', 'changeme', 'password', 'password123', 'admin', 'admin123',
    'admin2026', '12345678', '123456789', '1234567890', 'qwerty', 'qwertyuiop', 'welcome123'
  ) or lower(_password) = lower(_email) then
    raise exception 'Platform admin bootstrap aborted: password is too weak or an example default. Choose a strong, unique password.';
  end if;

  select id into _user_id from auth.users where email = _email;

  if _user_id is null then
    _user_id := gen_random_uuid();
    insert into auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) values (
      _user_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      _email, crypt(_password, gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'Platform Admin'),
      now(), now(),
      '', '', '', '', '', '', '', ''
    );

    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (
      gen_random_uuid(), _user_id, _user_id::text,
      jsonb_build_object('sub', _user_id::text, 'email', _email),
      'email', now(), now(), now()
    );
  end if;

  insert into public.profiles (id, email, full_name)
  values (_user_id, _email, 'Platform Admin')
  on conflict (id) do nothing;

  insert into public.platform_admins (user_id)
  values (_user_id)
  on conflict (user_id) do nothing;
end $$;


-- >>>>>>>>>>>>>> db/seed/0004_zerogrid_demo.sql <<<<<<<<<<<<<<
-- db/seed/0004_zerogrid_demo.sql
-- ZeroGrid organization + theme + demo HVAC leads. Safe to re-run.

-- 1. Ensure theme column exists
alter table public.organizations
add column if not exists theme jsonb default null;

do $$
declare
  _owner_email text := 'alex@zerogridhomes.com';
  _owner_password text := 'ChangeMe!2026';
  _owner_id uuid;
  _solgrid_owner_id uuid;
  _org_id uuid;
  _lead_id uuid;
  _rec record;
  _theme jsonb := jsonb_build_object(
    'primary', '#0c2417',
    'primary_foreground', '#f4f3ec',
    'accent', '#c6f279',
    'accent_foreground', '#0c2417',
    'background', '#f4f3ec',
    'foreground', '#0c2417',
    'card', '#ffffff',
    'card_foreground', '#0c2417',
    'sidebar', '#0c2417',
    'sidebar_foreground', '#f4f3ec',
    'sidebar_primary', '#c6f279',
    'sidebar_primary_foreground', '#0c2417',
    'sidebar_accent', '#153825',
    'sidebar_accent_foreground', '#f4f3ec',
    'sidebar_border', '#1c442e',
    'muted', '#ecebe1',
    'muted_foreground', '#5a6e60',
    'border', '#e2e1d7',
    'font_display', 'Space Grotesk',
    'font_sans', 'Inter',
    'logo_url', '/icons/logo-cream.png',
    'logo_dark_url', '/icons/logo-dark.png',
    'favicon_url', '/icons/favicon.png',
    'powered_by_servn', true
  );
begin
  -- Find or create alex@zerogridhomes.com
  select id into _owner_id from auth.users where email = _owner_email;

  if _owner_id is null then
    _owner_id := gen_random_uuid();
    insert into auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) values (
      _owner_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      _owner_email, crypt(_owner_password, gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'Alex Mercer'), now(), now(),
      '', '', '', '', '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), _owner_id, _owner_id::text,
      jsonb_build_object('sub', _owner_id::text, 'email', _owner_email), 'email', now(), now(), now());
  end if;

  insert into public.profiles (id, email, full_name)
  values (_owner_id, _owner_email, 'Alex Mercer')
  on conflict (id) do nothing;

  -- Create or update ZeroGrid organization
  select id into _org_id from public.organizations where slug = 'zerogrid';
  if _org_id is null then
    insert into public.organizations (name, slug, status, owner_id, logo_url, theme)
    values ('ZeroGrid', 'zerogrid', 'active', _owner_id, '/icons/logo-cream.png', _theme)
    returning id into _org_id;
  else
    update public.organizations
    set owner_id = _owner_id,
        name = 'ZeroGrid',
        logo_url = '/icons/logo-cream.png',
        theme = _theme
    where id = _org_id;
  end if;

  -- Ensure Alex is admin
  insert into public.organization_members (org_id, user_id, role, invited_email, joined_at)
  values (_org_id, _owner_id, 'admin', _owner_email, now())
  on conflict (org_id, user_id) do update set role = 'admin', joined_at = now();

  -- If mohsin@mysolgrid.com exists, add them as an admin to ZeroGrid as well so switching between Solgrid and ZeroGrid is effortless
  select id into _solgrid_owner_id from auth.users where email = 'mohsin@mysolgrid.com';
  if _solgrid_owner_id is not null then
    insert into public.organization_members (org_id, user_id, role, invited_email, joined_at)
    values (_org_id, _solgrid_owner_id, 'admin', 'mohsin@mysolgrid.com', now())
    on conflict (org_id, user_id) do update set role = 'admin', joined_at = now();
  end if;

  -- Seed HVAC leads for ZeroGrid
  for _rec in
    select * from (values
      ('Evelyn Vance',      'evelyn.vance@example.com',    '+1-602-555-0219', '1420 Highland Park Way, Denver, CO',  'new',       'website',  24500.00, 'Whole-home cold-climate inverter heat pump retrofit inquiry.'),
      ('Julian Thorne',     'julian.t@example.com',        '+1-303-555-0341', '882 Pine Valley Rd, Boulder, CO',      'contacted', 'website',  18900.00, 'Site survey completed; assessing existing ductwork for MERV-13 ERV.'),
      ('Camila Davenport',  'camila.d@example.com',        '+1-720-555-0812', '512 Aspen Ridge Ct, Fort Collins, CO', 'qualified', 'referral', 32000.00, 'Manual J load calculation finished. Multi-zone variable speed system.'),
      ('Liam Henderson',    'liam.h@example.com',          '+1-303-555-0955', '304 Canyon Blvd, Boulder, CO',         'quoted',    'website',  28400.00, 'Proposal sent: 4-ton dual-fuel cold climate pump + utility rebate filing.'),
      ('Dr. Aris Thorne',   'aris.thorne@example.com',     '+1-720-555-0428', '940 Foothills Pkwy, Boulder, CO',      'won',       'referral', 36500.00, 'Signed agreement: high-efficiency VRF + hospital-grade HEPA filtration.'),
      ('Elena Rostova',     'elena.r@example.com',         '+1-303-555-0617', '1250 Pearl St, Boulder, CO',           'won',       'website',  21800.00, 'Installed and commissioned. Whisper-quiet operation verified.'),
      ('Nathaniel Brooks',  'n.brooks@example.com',        '+1-602-555-0789', '7100 E Lincoln Dr, Scottsdale, AZ',    'lost',      'website',  16000.00, 'Postponed project until next fiscal quarter.')
    ) as t(name, email, phone, address, status, source, estimated_value, notes)
  loop
    select id into _lead_id from public.leads where org_id = _org_id and email = _rec.email;
    if _lead_id is null then
      insert into public.leads (org_id, created_by, name, email, phone, address, service_type, status, source, estimated_value, notes)
      values (_org_id, _owner_id, _rec.name, _rec.email, _rec.phone, _rec.address, 'hvac', _rec.status::public.lead_status, _rec.source, _rec.estimated_value, _rec.notes)
      returning id into _lead_id;

      insert into public.lead_notes (org_id, lead_id, user_id, content)
      values
        (_org_id, _lead_id, _owner_id, 'Thermodynamic assessment logged. ' || _rec.notes),
        (_org_id, _lead_id, _owner_id, 'Energy rebate calculations verified for ' || _rec.address || '.');

      insert into public.lead_activities (org_id, lead_id, actor_id, event_type, description, metadata)
      values
        (_org_id, _lead_id, _owner_id, 'lead_created', 'HVAC inquiry captured from ' || _rec.source, jsonb_build_object('source', _rec.source)),
        (_org_id, _lead_id, _owner_id, 'status_changed', 'Status set to ' || _rec.status, jsonb_build_object('to', _rec.status));
    end if;
  end loop;
end $$;

