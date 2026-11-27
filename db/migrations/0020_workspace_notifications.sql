begin;
create table if not exists public.workspace_notifications (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('lead', 'mention')),
  target_id text not null,
  occurred_at timestamptz not null default clock_timestamp(),
  read_at timestamptz,
  primary key (org_id, user_id, kind, target_id)
);
create index if not exists workspace_notifications_recipient
  on public.workspace_notifications(org_id, user_id, occurred_at desc);
create index if not exists task_assignment_notifications_recipient
  on public.task_assignment_notifications(org_id, user_id, assigned_at desc);
alter table public.workspace_notifications enable row level security;
revoke all on public.workspace_notifications from public, anon, authenticated;
grant select, update (read_at) on public.workspace_notifications to authenticated;
drop policy if exists workspace_notification_recipient on public.workspace_notifications;
create policy workspace_notification_recipient on public.workspace_notifications to authenticated
  using (user_id = auth.uid() and public.can_use_workspace_chat(org_id))
  with check (user_id = auth.uid() and public.can_use_workspace_chat(org_id));

create or replace function public.notify_workspace_chat_mentions()
returns trigger language plpgsql security definer set search_path = '' as $$
declare previous uuid[] := '{}';
begin
  if tg_op <> 'INSERT' then previous := old.mentioned_user_ids; end if;
  if tg_op = 'DELETE' then
    delete from public.workspace_notifications where org_id = old.org_id
      and kind = 'mention' and target_id = old.id::text;
    return old;
  end if;
  delete from public.workspace_notifications n where n.org_id = new.org_id
    and n.kind = 'mention' and n.target_id = new.id::text
    and (new.deleted_at is not null or not (n.user_id = any(new.mentioned_user_ids)));
  if new.deleted_at is null then
    insert into public.workspace_notifications(org_id,user_id,kind,target_id)
    select new.org_id, m.user_id, 'mention', new.id::text
    from public.organization_members m
    where m.org_id = new.org_id and m.joined_at is not null
      and m.user_id is distinct from new.author_id and m.user_id = any(new.mentioned_user_ids)
      and not (m.user_id = any(previous))
    on conflict (org_id,user_id,kind,target_id) do update
      set occurred_at = excluded.occurred_at, read_at = null;
  end if;
  return new;
end;
$$;
revoke all on function public.notify_workspace_chat_mentions() from public, anon, authenticated;
drop trigger if exists notify_workspace_chat_mentions on public.chat_messages;
create trigger notify_workspace_chat_mentions after insert or update of mentioned_user_ids, deleted_at or delete
  on public.chat_messages for each row execute function public.notify_workspace_chat_mentions();

create or replace function public.notify_workspace_lead_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    delete from public.workspace_notifications where org_id = old.org_id
      and kind = 'lead' and target_id = old.id::text;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if old.assigned_to is not distinct from new.assigned_to and old.is_prelead = new.is_prelead
      and old.deleted_at is not distinct from new.deleted_at then return new; end if;
  end if;
  delete from public.workspace_notifications where org_id = new.org_id
    and kind = 'lead' and target_id = new.id::text;
  if new.assigned_to is not null and not new.is_prelead and new.deleted_at is null
    and new.assigned_to is distinct from auth.uid() and exists (
      select 1 from public.organization_members m where m.org_id = new.org_id
      and m.user_id = new.assigned_to and m.joined_at is not null
    ) then
    insert into public.workspace_notifications(org_id,user_id,kind,target_id)
    values (new.org_id,new.assigned_to,'lead',new.id::text)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.notify_workspace_lead_assignment() from public, anon, authenticated;
drop trigger if exists notify_workspace_lead_assignment on public.leads;
create trigger notify_workspace_lead_assignment after insert or update of assigned_to, is_prelead, deleted_at or delete
  on public.leads for each row execute function public.notify_workspace_lead_assignment();

create or replace view public.workspace_notification_feed with (security_invoker = true) as
select n.org_id,n.user_id,n.kind,n.target_id,n.occurred_at,n.read_at,
  'Lead assigned'::text as title,l.name as detail,l.id as lead_id,null::uuid as room_id
from public.workspace_notifications n join public.leads l
  on n.kind = 'lead' and l.id::text = n.target_id and l.org_id = n.org_id
where l.deleted_at is null and not l.is_prelead
union all
select n.org_id,n.user_id,n.kind,n.target_id,n.occurred_at,n.read_at,
  'Chat mention',coalesce(r.name,'General'),null::uuid,m.room_id
from public.workspace_notifications n join public.chat_messages m
  on n.kind = 'mention' and m.id::text = n.target_id and m.org_id = n.org_id
left join public.chat_rooms r on r.id = m.room_id and r.org_id = m.org_id
where m.deleted_at is null
union all
select n.org_id,n.user_id,'task',n.task_id::text,n.assigned_at,n.read_at,
  'Task assigned',t.title,t.lead_id,null::uuid
from public.task_assignment_notifications n join public.lead_tasks t
  on t.id = n.task_id and t.org_id = n.org_id
join public.leads l on l.id = t.lead_id and l.org_id = n.org_id and l.deleted_at is null
where t.status = 'open' and public.can_use_workspace_chat(n.org_id);
revoke all on public.workspace_notification_feed from public, anon, authenticated;
grant select on public.workspace_notification_feed to authenticated;
notify pgrst, 'reload schema';
commit;
