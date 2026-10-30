-- Run in your Supabase SQL Editor. Existing memberships are preserved.
begin;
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
commit;
