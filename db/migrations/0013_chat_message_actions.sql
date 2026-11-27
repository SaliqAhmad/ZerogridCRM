-- Keep deleted message IDs for timeline continuity and send retry deduplication.
begin;

alter table public.chat_messages
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz,
  alter column body drop not null;

alter table public.chat_messages drop constraint if exists chat_messages_content_state;
alter table public.chat_messages add constraint chat_messages_content_state check (
  (deleted_at is null and body is not null)
  or (deleted_at is not null and body is null and cardinality(mentioned_user_ids) = 0)
);

create or replace function public.edit_workspace_chat_message(
  p_org_id uuid, p_room_id uuid, p_message_id integer, p_expected_edited_at timestamptz,
  p_body text, p_mentioned_user_ids uuid[]
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  original public.chat_messages%rowtype;
  tags uuid[];
begin
  if not public.can_use_workspace_chat(p_org_id) then
    raise exception 'Workspace chat access denied' using errcode = '42501';
  end if;
  select * into original from public.chat_messages
    where id = p_message_id and org_id = p_org_id and author_id = auth.uid()
      and room_id is not distinct from p_room_id
    for update;
  if not found or original.deleted_at is not null then return false; end if;
  if original.edited_at is distinct from p_expected_edited_at then
    raise exception 'Message changed while editing' using errcode = '40001';
  end if;
  if p_body is null or char_length(p_body) > 4000 or p_body !~ '[^[:space:]]'
    or p_mentioned_user_ids is null or cardinality(p_mentioned_user_ids) > 20
    or array_position(p_mentioned_user_ids, null) is not null then
    raise exception 'Invalid message content' using errcode = '22023';
  end if;
  tags := array(select distinct tag from unnest(p_mentioned_user_ids) as tags(tag) order by tag);
  if exists (
    select 1 from unnest(tags) as added(user_id)
    where not (added.user_id = any(original.mentioned_user_ids))
      and not exists (
        select 1 from public.organization_members m
        where m.org_id = p_org_id and m.user_id = added.user_id and m.joined_at is not null
      )
  ) then
    raise exception 'New mentions must be active workspace members' using errcode = '23514';
  end if;
  if original.body is distinct from p_body or original.mentioned_user_ids is distinct from tags then
    update public.chat_messages
      set body = p_body, mentioned_user_ids = tags, edited_at = clock_timestamp()
      where id = original.id;
  end if;
  return true;
end;
$$;

create or replace function public.delete_workspace_chat_message(
  p_org_id uuid, p_room_id uuid, p_message_id integer
)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_use_workspace_chat(p_org_id) then
    raise exception 'Workspace chat access denied' using errcode = '42501';
  end if;
  update public.chat_messages
    set body = null, mentioned_user_ids = '{}', deleted_at = clock_timestamp()
    where id = p_message_id and org_id = p_org_id and author_id = auth.uid()
      and room_id is not distinct from p_room_id and deleted_at is null;
  if found then return true; end if;
  return exists (
    select 1 from public.chat_messages
    where id = p_message_id and org_id = p_org_id and author_id = auth.uid()
      and room_id is not distinct from p_room_id and deleted_at is not null
  );
end;
$$;

revoke all on function public.edit_workspace_chat_message(uuid, uuid, integer, timestamptz, text, uuid[])
  from public, anon;
revoke all on function public.delete_workspace_chat_message(uuid, uuid, integer) from public, anon;
grant execute on function public.edit_workspace_chat_message(uuid, uuid, integer, timestamptz, text, uuid[])
  to authenticated;
grant execute on function public.delete_workspace_chat_message(uuid, uuid, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
