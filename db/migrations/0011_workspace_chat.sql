-- Workspace channels and messages. A null room_id represents General.
begin;

create table if not exists public.chat_rooms (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60
    and name = btrim(name) and lower(name) <> 'general'),
  created_by uuid references auth.users(id) on delete set null,
  unique (org_id, id)
);
create unique index if not exists chat_rooms_org_name on public.chat_rooms(org_id, lower(name));

create table if not exists public.chat_messages (
  id integer generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  room_id uuid,
  author_id uuid references auth.users(id) on delete set null,
  request_id uuid not null,
  body text not null check (char_length(body) between 1 and 4000 and body ~ '[^[:space:]]'),
  mentioned_user_ids uuid[] not null default '{}'
    check (cardinality(mentioned_user_ids) <= 20 and array_position(mentioned_user_ids, null) is null),
  created_at timestamptz not null default now(),
  foreign key (org_id, room_id) references public.chat_rooms(org_id, id) on delete cascade,
  unique (org_id, author_id, request_id)
);
create index if not exists chat_messages_room_history
  on public.chat_messages(org_id, room_id, id desc);
create index if not exists chat_messages_mentions
  on public.chat_messages using gin(mentioned_user_ids);

create or replace function public.can_use_workspace_chat(p_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    join public.organizations o on o.id = m.org_id
    where m.org_id = p_org_id and m.user_id = auth.uid()
      and m.joined_at is not null and o.status = 'active'
  );
$$;
revoke all on function public.can_use_workspace_chat(uuid) from public, anon;
grant execute on function public.can_use_workspace_chat(uuid) to authenticated;

create or replace function public.validate_chat_mentions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.author_id is distinct from auth.uid()
    or not public.can_use_workspace_chat(new.org_id) then
    raise exception 'Workspace chat access denied' using errcode = '42501';
  end if;
  new.mentioned_user_ids := array(
    select distinct tag.user_id from unnest(new.mentioned_user_ids) as tag(user_id)
    order by tag.user_id
  );
  if exists (
    select 1 from unnest(new.mentioned_user_ids) as tag(user_id)
    where not exists (
      select 1 from public.organization_members m
      where m.org_id = new.org_id and m.user_id = tag.user_id and m.joined_at is not null
    )
  ) then
    raise exception 'Mentioned users must be active workspace members' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_chat_mentions() from public, anon, authenticated;
drop trigger if exists validate_chat_mentions on public.chat_messages;
create trigger validate_chat_mentions before insert on public.chat_messages
  for each row execute function public.validate_chat_mentions();

alter table public.chat_rooms enable row level security;
alter table public.chat_messages enable row level security;
revoke all on public.chat_rooms, public.chat_messages from public, anon, authenticated;
grant select on public.chat_rooms, public.chat_messages to authenticated;
grant insert (org_id, name, created_by) on public.chat_rooms to authenticated;
grant insert (org_id, room_id, author_id, request_id, body, mentioned_user_ids)
  on public.chat_messages to authenticated;
grant usage on sequence public.chat_messages_id_seq to authenticated;

drop policy if exists chat_rooms_read on public.chat_rooms;
create policy chat_rooms_read on public.chat_rooms for select to authenticated
  using (public.can_use_workspace_chat(org_id));
drop policy if exists chat_rooms_create on public.chat_rooms;
create policy chat_rooms_create on public.chat_rooms for insert to authenticated
  with check (created_by = auth.uid() and public.can_use_workspace_chat(org_id));
drop policy if exists chat_messages_read on public.chat_messages;
create policy chat_messages_read on public.chat_messages for select to authenticated
  using (public.can_use_workspace_chat(org_id));
drop policy if exists chat_messages_send on public.chat_messages;
create policy chat_messages_send on public.chat_messages for insert to authenticated
  with check (author_id = auth.uid() and public.can_use_workspace_chat(org_id));

notify pgrst, 'reload schema';
commit;
