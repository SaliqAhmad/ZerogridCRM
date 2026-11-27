-- Profiles already contain full_name and avatar_url. Only the app server writes images.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-avatars', 'profile-avatars', true, 2097152,
  array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1 from storage.buckets where id = 'profile-avatars' and public
      and file_size_limit = 2097152
      and allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
  ) then
    raise exception 'The existing profile-avatars bucket has a different configuration';
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
    ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;

create or replace function public.validate_profile_avatar_path()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.avatar_url is distinct from old.avatar_url and new.avatar_url is not null
    and new.avatar_url !~ ('^' || new.id::text || '/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}[.](jpg|png|webp)$')
  then
    raise exception 'Profile photo path must belong to the profile owner' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists validate_profile_avatar_path on public.profiles;
create trigger validate_profile_avatar_path before update of avatar_url on public.profiles
  for each row execute function public.validate_profile_avatar_path();

commit;
