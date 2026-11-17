begin;
create extension if not exists pg_cron;

create table public.support_agents (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (org_id,user_id),
  foreign key (org_id,user_id) references public.organization_members(org_id,user_id) on delete cascade
);
create table public.support_conversations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (char_length(btrim(subject)) between 1 and 120),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  delete_after timestamptz generated always as
    (timezone('UTC',timezone('UTC',resolved_at) + interval '48 hours')) stored
);
create table public.support_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null,
  body text not null check(char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index support_conversations_inbox on public.support_conversations(org_id,updated_at desc);
create index support_conversations_expiry on public.support_conversations(delete_after) where resolved_at is not null;
create index support_messages_conversation on public.support_messages(conversation_id,id desc);
alter table public.support_agents enable row level security;
alter table public.support_conversations enable row level security;
alter table public.support_messages enable row level security;
revoke all on public.support_agents,public.support_conversations,public.support_messages from public,anon,authenticated;
grant select on public.support_agents,public.support_conversations,public.support_messages to authenticated;

create function public.can_access_support(p_org uuid,p_requester uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select public.can_use_workspace_chat(p_org) and
    (p_requester=auth.uid() or exists(select 1 from public.support_agents
      where org_id=p_org and user_id=auth.uid()));
$$;
create function public.can_manage_support(p_org uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select public.can_use_workspace_chat(p_org) and exists(select 1
    from public.workspace_super_admins where org_id=p_org and user_id=auth.uid());
$$;
create policy support_agents_read on public.support_agents for select to authenticated
  using (public.can_use_workspace_chat(org_id) and (user_id=auth.uid() or public.can_manage_support(org_id)));
create policy support_conversations_read on public.support_conversations for select to authenticated
  using (public.can_access_support(org_id,requester_id) and (delete_after is null or delete_after>now()));
create policy support_messages_read on public.support_messages for select to authenticated
  using (exists(select 1 from public.support_conversations c where c.id=conversation_id));

create function public.set_support_agent(p_org uuid,p_user uuid,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.can_manage_support(p_org) then
    raise exception 'Only Super Admins can manage Support Agents' using errcode='42501';
  end if;
  if p_enabled then
    if not exists(select 1 from public.organization_members where org_id=p_org and user_id=p_user and joined_at is not null)
      then raise exception 'Choose an active workspace member'; end if;
    insert into public.support_agents values(p_org,p_user) on conflict do nothing;
  else
    delete from public.support_agents where org_id=p_org and user_id=p_user;
  end if;
end $$;

create function public.write_support_conversation(
  p_org uuid,p_id uuid,p_action text,p_subject text default null,p_body text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare c public.support_conversations%rowtype;
begin
  if not public.can_use_workspace_chat(p_org) then raise exception 'Support unavailable' using errcode='42501'; end if;
  if p_action='create' then
    insert into public.support_conversations(org_id,requester_id,subject)
      values(p_org,auth.uid(),btrim(p_subject)) returning * into c;
  else
    select * into c from public.support_conversations where org_id=p_org and id=p_id for update;
    if not found or not coalesce(public.can_access_support(p_org,c.requester_id),false)
      or (c.delete_after is not null and c.delete_after<=clock_timestamp())
      then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  end if;
  if p_action in ('create','reply') and c.resolved_at is null then
    insert into public.support_messages(conversation_id,sender_id,body) values(c.id,auth.uid(),btrim(p_body));
    update public.support_conversations set updated_at=now() where id=c.id;
  elsif p_action='resolve' and c.resolved_at is null and c.requester_id<>auth.uid() and exists(
    select 1 from public.support_agents where org_id=p_org and user_id=auth.uid()
  ) then
    update public.support_conversations set resolved_at=now(),updated_at=now() where id=c.id;
  elsif p_action='reopen' and c.resolved_at is not null and c.requester_id=auth.uid() then
    update public.support_conversations set resolved_at=null,updated_at=now() where id=c.id;
  else
    raise exception 'This action is unavailable for this conversation';
  end if;
  return c.id;
end $$;

revoke all on function public.can_access_support(uuid,uuid),public.can_manage_support(uuid),
  public.set_support_agent(uuid,uuid,boolean),public.write_support_conversation(uuid,uuid,text,text,text)
  from public,anon,authenticated;
grant execute on function public.can_access_support(uuid,uuid),public.can_manage_support(uuid),
  public.set_support_agent(uuid,uuid,boolean),public.write_support_conversation(uuid,uuid,text,text,text)
  to authenticated;

insert into public.support_agents(org_id,user_id)
select m.org_id,m.user_id from public.organization_members m join auth.users u on u.id=m.user_id
where m.joined_at is not null and lower(u.email)='saliq@evecture.com' on conflict do nothing;
select cron.schedule('zerogrid-support-retention','*/5 * * * *',
  $job$delete from public.support_conversations where resolved_at is not null and delete_after<=now()$job$);

alter table public.chat_rooms add column archived_at timestamptz;
create policy active_chat_rooms on public.chat_rooms as restrictive for select to authenticated using (archived_at is null);
create policy active_chat_messages on public.chat_messages as restrictive for select to authenticated
  using (room_id is null or exists(select 1 from public.chat_rooms r where r.org_id=chat_messages.org_id and r.id=room_id));
create policy active_chat_sends on public.chat_messages as restrictive for insert to authenticated
  with check (room_id is null or exists(select 1 from public.chat_rooms r where r.org_id=chat_messages.org_id and r.id=room_id));
create policy reserve_support_room on public.chat_rooms as restrictive for insert to authenticated
  with check (lower(name)<>'support');

create function public.guard_archived_chat_messages()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.room_id is not null and exists(select 1 from public.chat_rooms
      where org_id=new.org_id and id=new.room_id and archived_at is not null)
    then raise exception 'This channel is archived'; end if;
  return new;
end $$;
revoke all on function public.guard_archived_chat_messages() from public,anon,authenticated;
create trigger guard_archived_chat_messages before insert or update on public.chat_messages
  for each row execute function public.guard_archived_chat_messages();

create function public.manage_workspace_chat_room(p_org uuid,p_room uuid,p_name text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.can_use_workspace_chat(p_org) or not exists(
    select 1 from public.organization_members where org_id=p_org and user_id=auth.uid()
    and joined_at is not null and role::text='admin'
  ) then raise exception 'Only Admins can manage chat rooms' using errcode='42501'; end if;
  if p_name is not null and lower(btrim(p_name)) in ('general','support')
    then raise exception 'This channel name is reserved'; end if;
  update public.chat_rooms set name=coalesce(btrim(p_name),name),
    archived_at=case when p_name is null then now() else null end
    where org_id=p_org and id=p_room and archived_at is null and lower(name) not in ('general','support');
  if not found then raise exception 'This channel is protected or unavailable'; end if;
end $$;
revoke all on function public.manage_workspace_chat_room(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.manage_workspace_chat_room(uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
