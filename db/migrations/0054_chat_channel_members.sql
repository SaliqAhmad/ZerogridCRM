begin;

alter table public.chat_rooms add column if not exists members_only boolean not null default false;

create table if not exists public.chat_room_members (
  org_id uuid not null,
  room_id uuid not null,
  user_id uuid not null,
  primary key (org_id, room_id, user_id),
  foreign key (org_id, room_id) references public.chat_rooms(org_id, id) on delete cascade,
  foreign key (org_id, user_id) references public.organization_members(org_id, user_id) on delete cascade
);
create index if not exists chat_room_members_by_user on public.chat_room_members(org_id, user_id);
alter table public.chat_room_members enable row level security;
revoke all on public.chat_room_members from public, anon, authenticated;
grant select on public.chat_room_members to authenticated;

create or replace function public.can_manage_chat_channels(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_use_workspace_chat(p_org) and (
    exists (select 1 from public.organization_members
      where org_id = p_org and user_id = auth.uid() and joined_at is not null and role::text = 'admin')
    or exists (select 1 from public.workspace_super_admins where org_id = p_org and user_id = auth.uid())
  );
$$;

create or replace function public.can_access_chat_channel(p_org uuid, p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_use_workspace_chat(p_org) and (p_room is null or exists (
    select 1 from public.chat_rooms r
    where r.org_id = p_org and r.id = p_room and r.archived_at is null
      and (not r.members_only or public.can_manage_chat_channels(p_org) or exists (
        select 1 from public.chat_room_members m
        where m.org_id = p_org and m.room_id = p_room and m.user_id = auth.uid()
      ))
  ));
$$;

drop policy if exists chat_rooms_read on public.chat_rooms;
create policy chat_rooms_read on public.chat_rooms for select to authenticated
  using (public.can_access_chat_channel(org_id, id));
drop policy if exists chat_rooms_create on public.chat_rooms;
revoke insert (org_id, name, created_by) on public.chat_rooms from authenticated;

drop policy if exists chat_room_members_read on public.chat_room_members;
create policy chat_room_members_read on public.chat_room_members for select to authenticated
  using (public.can_access_chat_channel(org_id, room_id));

create or replace function public.add_chat_channel_members(p_org uuid, p_room uuid, p_members uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_chat_channels(p_org) then
    raise exception 'Channel administration required' using errcode = '42501';
  end if;
  perform 1 from public.chat_rooms
    where org_id = p_org and id = p_room and members_only and archived_at is null for update;
  if not found then
    raise exception 'Selected-members channel unavailable' using errcode = '22023';
  end if;
  if p_members is null or array_position(p_members, null) is not null or exists (
    select 1 from unnest(p_members) as picked(user_id)
    where not exists (select 1 from public.organization_members m
      where m.org_id = p_org and m.user_id = picked.user_id and m.joined_at is not null)
  ) then
    raise exception 'Choose active workspace members' using errcode = '23514';
  end if;
  insert into public.chat_room_members(org_id, room_id, user_id)
    select p_org, p_room, user_id from unnest(p_members) as picked(user_id)
    on conflict do nothing;
end;
$$;

create or replace function public.create_chat_channel(
  p_org uuid, p_name text, p_members_only boolean, p_members uuid[]
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_room uuid;
begin
  if not public.can_manage_chat_channels(p_org) then
    raise exception 'Channel administration required' using errcode = '42501';
  end if;
  if p_name is null or lower(btrim(p_name)) in ('general', 'support')
    or p_members_only is null or p_members is null
    or (p_members_only and cardinality(p_members) = 0)
    or (not p_members_only and cardinality(p_members) <> 0) then
    raise exception 'Invalid channel configuration' using errcode = '22023';
  end if;
  insert into public.chat_rooms(org_id, name, created_by, members_only)
    values (p_org, btrim(p_name), auth.uid(), p_members_only) returning id into new_room;
  if p_members_only then
    perform public.add_chat_channel_members(p_org, new_room, array_append(p_members, auth.uid()));
  end if;
  return new_room;
end;
$$;

create or replace function public.manage_workspace_chat_room(p_org uuid, p_room uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_chat_channels(p_org) then
    raise exception 'Channel administration required' using errcode = '42501';
  end if;
  if p_name is not null and lower(btrim(p_name)) in ('general', 'support') then
    raise exception 'This channel name is reserved';
  end if;
  update public.chat_rooms set name = coalesce(btrim(p_name), name),
    archived_at = case when p_name is null then now() else null end
    where org_id = p_org and id = p_room and archived_at is null and lower(name) not in ('general', 'support');
  if not found then raise exception 'This channel is protected or unavailable'; end if;
end;
$$;

-- The existing message RLS checks room visibility. Definer edit/delete RPCs also need a write guard.
create or replace function public.guard_archived_chat_messages()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  prior_mentions uuid[] := '{}';
begin
  -- System updates such as an auth-user deletion can clear a message's author.
  if auth.role() is distinct from 'authenticated' then
    if new.room_id is not null and exists (
      select 1 from public.chat_rooms where org_id = new.org_id and id = new.room_id and archived_at is not null
    ) then raise exception 'This channel is archived'; end if;
    return new;
  end if;
  if not public.can_access_chat_channel(new.org_id, new.room_id) then
    raise exception 'Channel access denied' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then prior_mentions := old.mentioned_user_ids; end if;
  if exists (
    select 1 from public.chat_rooms r
    where r.org_id = new.org_id and r.id = new.room_id and r.members_only
  ) and exists (
    select 1 from unnest(new.mentioned_user_ids) as tag(user_id)
    where not (tag.user_id = any(prior_mentions)) and not exists (
      select 1 from public.chat_room_members m
      where m.org_id = new.org_id and m.room_id = new.room_id and m.user_id = tag.user_id
    )
  ) then
    raise exception 'Mentioned users must be channel members' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.can_manage_chat_channels(uuid),
  public.can_access_chat_channel(uuid, uuid), public.add_chat_channel_members(uuid, uuid, uuid[]),
  public.create_chat_channel(uuid, text, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.can_manage_chat_channels(uuid),
  public.can_access_chat_channel(uuid, uuid), public.add_chat_channel_members(uuid, uuid, uuid[]),
  public.create_chat_channel(uuid, text, boolean, uuid[]) to authenticated;
notify pgrst, 'reload schema';
commit;
