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
