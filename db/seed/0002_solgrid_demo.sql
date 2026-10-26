-- Demo data: Solgrid organization + owner + leads. Safe to re-run. Skip in production.

do $$
declare
  _owner_email text := 'mohsin@mysolgrid.com';
  _owner_password text := 'ChangeMe!2026';
  _owner_id uuid;
  _org_id uuid;
  _lead_id uuid;
  _rec record;
begin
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
      jsonb_build_object('full_name', 'Mohsin'), now(), now(),
      '', '', '', '', '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), _owner_id, _owner_id::text,
      jsonb_build_object('sub', _owner_id::text, 'email', _owner_email), 'email', now(), now(), now());
  end if;

  insert into public.profiles (id, email, full_name)
  values (_owner_id, _owner_email, 'Mohsin')
  on conflict (id) do nothing;

  select id into _org_id from public.organizations where slug = 'solgrid';
  if _org_id is null then
    insert into public.organizations (name, slug, status, owner_id, logo_url)
    values ('Solgrid', 'solgrid', 'active', _owner_id, null)
    returning id into _org_id;
  else
    update public.organizations set owner_id = _owner_id where id = _org_id;
  end if;

  insert into public.organization_members (org_id, user_id, role, invited_email, joined_at)
  values (_org_id, _owner_id, 'admin', _owner_email, now())
  on conflict (org_id, user_id) do update set role = 'admin', joined_at = now();

  -- leads
  for _rec in
    select * from (values
      ('Angela Reyes',    'angela.reyes@example.com',  '+1-602-555-0132', '4821 W Camelback Rd, Phoenix, AZ',   'new'::public.lead_status,       'website',  18500.00, 'Wants a 7kW rooftop system.'),
      ('Daniel Okafor',   'd.okafor@example.com',      '+1-480-555-0178', '112 S Mill Ave, Tempe, AZ',           'contacted'::public.lead_status, 'referral', 24200.00, 'Follow up after HOA approval.'),
      ('Priya Nair',      'priya.nair@example.com',    '+1-520-555-0110', '900 E Broadway Blvd, Tucson, AZ',     'quoted'::public.lead_status,    'api',      31000.00, 'Quote sent with battery add-on.'),
      ('Marcus Bennett',  'marcus.b@example.com',      '+1-623-555-0164', '7301 W Bell Rd, Peoria, AZ',          'won'::public.lead_status,       'website',  27750.00, 'Signed, install scheduled.'),
      ('Sofia Martinez',  'sofia.m@example.com',       '+1-480-555-0199', '2450 E Baseline Rd, Mesa, AZ',        'won'::public.lead_status,       'referral', 21400.00, 'Signed after second site visit.'),
      ('Ethan Caldwell',  'ethan.caldwell@example.com','+1-602-555-0187', '15 E Monroe St, Phoenix, AZ',         'lost'::public.lead_status,      'api',      16900.00, 'Went with a competitor on price.'),
      ('Nora Whitfield',  'nora.w@example.com',        '+1-928-555-0143', '88 N Humphreys St, Flagstaff, AZ',    'contacted'::public.lead_status, 'website',  19800.00, 'Interested in winter production data.'),
      ('Tomas Vega',      'tomas.vega@example.com',    '+1-520-555-0155', '340 W Congress St, Tucson, AZ',       'new'::public.lead_status,       'api',      22600.00, 'Requested a callback next week.'),
      ('Hannah Liu',      'hannah.liu@example.com',    '+1-480-555-0121', '1601 N Scottsdale Rd, Scottsdale, AZ','quoted'::public.lead_status,    'referral', 34900.00, 'Comparing two financing options.')
    ) as t(name, email, phone, address, status, source, estimated_value, notes)
  loop
    select id into _lead_id from public.leads where org_id = _org_id and email = _rec.email;
    if _lead_id is null then
      insert into public.leads (org_id, created_by, name, email, phone, address, service_type, status, source, estimated_value, notes)
      values (_org_id, _owner_id, _rec.name, _rec.email, _rec.phone, _rec.address, 'solar', _rec.status, _rec.source, _rec.estimated_value, _rec.notes)
      returning id into _lead_id;

      insert into public.lead_notes (org_id, lead_id, user_id, content)
      values
        (_org_id, _lead_id, _owner_id, 'Initial contact logged. ' || _rec.notes),
        (_org_id, _lead_id, _owner_id, 'Site details captured for ' || _rec.address || '.');

      insert into public.lead_activities (org_id, lead_id, actor_id, event_type, description, metadata)
      values
        (_org_id, _lead_id, _owner_id, 'lead_created', 'Lead created from ' || _rec.source, jsonb_build_object('source', _rec.source)),
        (_org_id, _lead_id, _owner_id, 'status_changed', 'Status set to ' || _rec.status, jsonb_build_object('to', _rec.status));
    end if;
  end loop;
end $$;
