-- Repair manually-seeded auth.users rows.
--
-- Symptom: signing in returns HTTP 500 {"code":"unexpected_failure",
-- "message":"Database error querying schema"}.
--
-- Cause: Supabase Auth (GoTrue) reads several auth.users columns into
-- non-nullable Go strings. Rows inserted by hand leave them NULL, which
-- makes the scan fail before the password is ever checked.
--
-- Safe to run repeatedly. Run this in the Supabase SQL editor.

update auth.users
set
  confirmation_token     = coalesce(confirmation_token, ''),
  recovery_token         = coalesce(recovery_token, ''),
  email_change           = coalesce(email_change, ''),
  email_change_token_new = coalesce(email_change_token_new, ''),
  email_change_token_current = coalesce(email_change_token_current, ''),
  phone_change           = coalesce(phone_change, ''),
  phone_change_token     = coalesce(phone_change_token, ''),
  reauthentication_token = coalesce(reauthentication_token, ''),
  email_confirmed_at     = coalesce(email_confirmed_at, now()),
  aud                    = coalesce(nullif(aud, ''), 'authenticated'),
  role                   = coalesce(nullif(role, ''), 'authenticated'),
  raw_app_meta_data      = coalesce(raw_app_meta_data, '{"provider":"email","providers":["email"]}'::jsonb),
  raw_user_meta_data     = coalesce(raw_user_meta_data, '{}'::jsonb)
where
  confirmation_token is null
  or recovery_token is null
  or email_change is null
  or email_change_token_new is null
  or email_change_token_current is null
  or phone_change is null
  or phone_change_token is null
  or reauthentication_token is null
  or email_confirmed_at is null
  or aud is null or aud = ''
  or role is null or role = ''
  or raw_app_meta_data is null
  or raw_user_meta_data is null;

-- Reset the two seeded passwords to a known value (change these first).
update auth.users
set encrypted_password = crypt('ChangeMe!2026', gen_salt('bf')),
    updated_at = now()
where email in ('admin@servn.app', 'mohsin@mysolgrid.com');
