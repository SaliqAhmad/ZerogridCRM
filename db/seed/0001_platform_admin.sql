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
  -- 1. Validate runtime email input
  if _email is null or _email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'Platform admin bootstrap aborted: missing or invalid email. Provide a valid email at runtime via: SET app.platform_admin_email = ''admin@yourdomain.com'';';
  end if;

  if lower(_email) in ('admin@servn.app', 'admin@example.com', 'admin@test.com') then
    raise exception 'Platform admin bootstrap aborted: cannot use example email "%" in production. Provide your actual organization admin email.', _email;
  end if;

  -- 2. Validate runtime password input (refuse empty or obviously weak passwords)
  if _password is null or length(_password) < 10 then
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
