-- Images inherit support_messages SELECT policies and conversation deletion.
begin;
alter table public.support_messages
  add column if not exists image_jpeg text check (
    length(image_jpeg) between 8 and 900000 and left(image_jpeg,4)='/9j/'
    and image_jpeg !~ '[^A-Za-z0-9+/=]'
  );
alter table public.support_messages add column if not exists has_image boolean
  generated always as (image_jpeg is not null) stored;

create or replace function public.write_support_image(
  p_org uuid, p_id uuid, p_action text, p_subject text, p_body text, p_image text
) returns uuid language plpgsql security definer set search_path='' as $$
declare thread_id uuid;
begin
  if p_action is null or p_action not in ('create','reply') or p_image is null then
    raise exception 'Invalid support attachment';
  end if;
  -- Reuse the existing participant, workspace and resolution checks atomically.
  thread_id := public.write_support_conversation(p_org,p_id,p_action,p_subject,p_body);
  update public.support_messages set image_jpeg=p_image
    where conversation_id=thread_id and sender_id=auth.uid()
    and id=currval(pg_get_serial_sequence('public.support_messages','id')::regclass);
  if not found then raise exception 'Attachment could not be saved'; end if;
  return thread_id;
end $$;
revoke all on function public.write_support_image(uuid,uuid,text,text,text,text) from public,anon;
grant execute on function public.write_support_image(uuid,uuid,text,text,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
