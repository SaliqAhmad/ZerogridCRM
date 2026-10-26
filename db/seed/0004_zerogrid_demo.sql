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
