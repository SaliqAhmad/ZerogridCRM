-- Connect your account to ZeroGrid and make you admin
-- Run this in your Supabase SQL Editor (ecclynxvtsahjunozjxn)
do $$
declare
  _user_id uuid;
  _user_email text;
  _org_id uuid;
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
  -- 1. Grab the user from auth.users (the one you just created)
  select id, email into _user_id, _user_email
  from auth.users
  order by created_at desc
  limit 1;

  if _user_id is null then
    raise exception 'No user found in auth.users. Please create or sign in with a user first.';
  end if;

  -- 2. Ensure profile exists
  insert into public.profiles (id, email, full_name)
  values (_user_id, _user_email, coalesce(split_part(_user_email, '@', 1), 'Admin'))
  on conflict (id) do update set email = excluded.email;

  -- 3. Grant platform admin privileges
  insert into public.platform_admins (user_id)
  values (_user_id)
  on conflict (user_id) do nothing;

  -- 4. Create or update ZeroGrid organization
  select id into _org_id from public.organizations where slug = 'zerogrid';
  if _org_id is null then
    insert into public.organizations (name, slug, status, owner_id, logo_url, theme)
    values ('ZeroGrid', 'zerogrid', 'active', _user_id, '/icons/logo-cream.png', _theme)
    returning id into _org_id;
  else
    update public.organizations
    set owner_id = _user_id,
        logo_url = '/icons/logo-cream.png',
        theme = _theme
    where id = _org_id;
  end if;

  -- 5. Add your user as the admin of ZeroGrid
  insert into public.organization_members (org_id, user_id, role, invited_email, joined_at)
  values (_org_id, _user_id, 'admin', _user_email, now())
  on conflict (org_id, user_id) do update set role = 'admin', joined_at = now();

  -- 6. Seed HVAC demo leads for ZeroGrid if not already present
  if not exists (select 1 from public.leads where org_id = _org_id) then
    insert into public.leads (org_id, created_by, name, email, phone, address, service_type, status, source, estimated_value, notes)
    values
      (_org_id, _user_id, 'Evelyn Vance',      'evelyn.vance@example.com',    '+1-602-555-0219', '1420 Highland Park Way, Denver, CO',  'hvac', 'new',       'website',  24500.00, 'Whole-home cold-climate inverter heat pump retrofit inquiry.'),
      (_org_id, _user_id, 'Julian Thorne',     'julian.t@example.com',        '+1-303-555-0341', '882 Pine Valley Rd, Boulder, CO',      'hvac', 'contacted', 'website',  18900.00, 'Site survey completed; assessing existing ductwork for MERV-13 ERV.'),
      (_org_id, _user_id, 'Camila Davenport',  'camila.d@example.com',        '+1-720-555-0812', '512 Aspen Ridge Ct, Fort Collins, CO', 'hvac', 'qualified', 'referral', 32000.00, 'Manual J load calculation finished. Multi-zone variable speed system.'),
      (_org_id, _user_id, 'Liam Henderson',    'liam.h@example.com',          '+1-303-555-0955', '304 Canyon Blvd, Boulder, CO',         'hvac', 'quoted',    'website',  28400.00, 'Proposal sent: 4-ton dual-fuel cold climate pump + utility rebate filing.'),
      (_org_id, _user_id, 'Dr. Aris Thorne',   'aris.thorne@example.com',     '+1-720-555-0428', '940 Foothills Pkwy, Boulder, CO',      'hvac', 'won',       'referral', 36500.00, 'Signed agreement: high-efficiency VRF + hospital-grade HEPA filtration.'),
      (_org_id, _user_id, 'Elena Rostova',     'elena.r@example.com',         '+1-303-555-0617', '1250 Pearl St, Boulder, CO',           'hvac', 'won',       'website',  21800.00, 'Installed and commissioned. Whisper-quiet operation verified.'),
      (_org_id, _user_id, 'Nathaniel Brooks',  'n.brooks@example.com',        '+1-602-555-0789', '7100 E Lincoln Dr, Scottsdale, AZ',    'hvac', 'lost',      'website',  16000.00, 'Postponed project until next fiscal quarter.');
  end if;
end $$;
