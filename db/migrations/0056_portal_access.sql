begin;

-- External identities never receive CRM organization membership.
create table public.portal_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('customer', 'installer')),
  email text not null check (email = lower(trim(email))),
  full_name text not null,
  status text not null default 'pending' check (status in ('pending', 'invited', 'active', 'disabled')),
  invited_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, kind, email),
  unique (id, org_id)
);
create table public.portal_lead_access (
  account_id uuid not null,
  org_id uuid not null,
  lead_id uuid not null references public.leads(id) on delete cascade,
  primary key (account_id, lead_id),
  foreign key (account_id, org_id) references public.portal_accounts(id, org_id) on delete cascade
);
create index portal_accounts_user on public.portal_accounts(user_id);
alter table public.portal_accounts enable row level security;
alter table public.portal_lead_access enable row level security;
revoke all on public.portal_accounts, public.portal_lead_access from anon, authenticated;
grant all on public.portal_accounts, public.portal_lead_access to service_role;

-- Prevent an access grant from crossing organization boundaries.
create function public.validate_portal_lead_org() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.leads where id = new.lead_id and org_id = new.org_id) then
    raise exception 'The lead belongs to another organization';
  end if;
  return new;
end;
$$;
create trigger portal_lead_org before insert or update on public.portal_lead_access
for each row execute function public.validate_portal_lead_org();
commit;
