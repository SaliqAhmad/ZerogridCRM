-- 0006_org_theme.sql
-- Add theme jsonb column to public.organizations for per-organization branding.
-- Safe to re-run. RLS already delegates SELECT to members and UPDATE to admins.

alter table public.organizations
add column if not exists theme jsonb default null;
