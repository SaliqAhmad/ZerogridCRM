begin;

alter table public.workspace_notifications
  drop constraint workspace_notifications_kind_check,
  add constraint workspace_notifications_kind_check check (kind in ('lead', 'mention', 'support'));

create function public.notify_private_support_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  conversation public.support_conversations%rowtype;
  sender uuid;
begin
  if tg_table_name = 'support_messages' then
    select * into strict conversation from public.support_conversations where id = new.conversation_id;
    sender := new.sender_id;
  else
    conversation := new;
    sender := auth.uid();
  end if;

  insert into public.workspace_notifications(org_id,user_id,kind,target_id)
  select conversation.org_id,m.user_id,'support',conversation.id::text
  from public.organization_members m
  where m.org_id = conversation.org_id and m.joined_at is not null
    and m.user_id is distinct from sender
    and (
      (sender is distinct from conversation.requester_id and m.user_id = conversation.requester_id)
      or
      (sender = conversation.requester_id and exists (
        select 1 from public.support_agents a where a.org_id = m.org_id and a.user_id = m.user_id
      ))
    )
  on conflict (org_id,user_id,kind,target_id) do update
    set occurred_at = excluded.occurred_at, read_at = null;
  return new;
end $$;

revoke all on function public.notify_private_support_activity() from public,anon,authenticated;
create trigger notify_private_support_message after insert on public.support_messages
  for each row execute function public.notify_private_support_activity();
create trigger notify_private_support_reopened after update of resolved_at on public.support_conversations
  for each row when (old.resolved_at is not null and new.resolved_at is null)
  execute function public.notify_private_support_activity();

create function public.remove_private_support_notifications()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.workspace_notifications
    where org_id = old.org_id and kind = 'support' and target_id = old.id::text;
  return old;
end $$;
revoke all on function public.remove_private_support_notifications() from public,anon,authenticated;
create trigger remove_private_support_notifications after delete on public.support_conversations
  for each row execute function public.remove_private_support_notifications();

create or replace view public.workspace_notification_feed with (security_invoker = true) as
select n.org_id,n.user_id,n.kind,n.target_id,n.occurred_at,n.read_at,
  case when l.is_prelead then 'Household assigned' else 'Lead assigned' end as title,l.name as detail,l.id as lead_id,null::uuid as room_id
from public.workspace_notifications n join public.leads l
  on n.kind = 'lead' and l.id::text = n.target_id and l.org_id = n.org_id
where l.deleted_at is null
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
where t.status = 'open' and public.can_use_workspace_chat(n.org_id)
union all
select n.org_id,n.user_id,n.kind,n.target_id,n.occurred_at,n.read_at,
  'Support activity',c.subject,null::uuid,null::uuid
from public.workspace_notifications n join public.support_conversations c
  on n.kind = 'support' and c.id::text = n.target_id and c.org_id = n.org_id;
notify pgrst, 'reload schema';
commit;
