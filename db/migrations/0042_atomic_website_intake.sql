begin;

-- Keep the lookup used by CSV and website intake in one place.
create function public.find_duplicate_lead(p_org uuid, p_email text, p_phone text)
returns uuid language sql stable set search_path = '' as $$
  select lead.id
  from public.leads as lead
  cross join (
    select nullif(lower(btrim(p_email)), '') as email,
      nullif(btrim(p_phone), '') as phone,
      regexp_replace(p_phone, '[^0-9]', '', 'g') as digits
  ) as contact
  where lead.org_id = p_org and lead.deleted_at is null and (
    lower(btrim(lead.email)) = contact.email
    or btrim(lead.phone) = contact.phone
    or (length(contact.digits) >= 7
      and regexp_replace(lead.phone, '[^0-9]', '', 'g') = contact.digits)
  )
  order by lead.created_at, lead.id
  limit 1
$$;

create function public.save_website_inquiry(
  p_org uuid, p_api_key uuid, p_lead jsonb, p_campaign text, p_idempotency_key text
)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  lead_id uuid;
  lead_created_at timestamptz;
  body jsonb;
  activity_type text;
  description text;
begin
  -- Serialize website submissions within the workspace, including requests
  -- that share only one contact field or reuse a key with a different payload.
  perform pg_advisory_xact_lock(hashtextextended('website-inquiry:' || p_org::text, 0));

  if p_idempotency_key is not null then
    select cached.response into body
    from public.api_idempotency_keys as cached
    where cached.org_id = p_org and cached.idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('body', body, 'status', 200, 'replayed', true);
    end if;
  end if;

  lead_id := public.find_duplicate_lead(p_org, p_lead->>'email', p_lead->>'phone');
  if lead_id is null then
    insert into public.leads (
      org_id, name, email, phone, address, service_type, status, source,
      is_prelead, assigned_to, estimated_value, notes
    ) values (
      p_org, p_lead->>'name', nullif(p_lead->>'email', ''), nullif(p_lead->>'phone', ''),
      p_lead->>'address', (p_lead->>'service_type')::public.service_type, 'new', 'website',
      true, null, (p_lead->>'estimated_value')::numeric, p_lead->>'notes'
    ) returning id, created_at into lead_id, lead_created_at;
    body := jsonb_build_object('id', lead_id, 'created_at', lead_created_at, 'duplicate', false);
    activity_type := 'lead_created';
    description := 'Website inquiry received';
  else
    body := jsonb_build_object('id', lead_id, 'duplicate', true);
    activity_type := 'api_duplicate';
    description := 'Duplicate website inquiry';
  end if;

  insert into public.lead_activities (org_id, lead_id, event_type, description, metadata)
  values (
    p_org, lead_id, activity_type, description || coalesce(' (' || p_campaign || ')', ''),
    jsonb_strip_nulls(jsonb_build_object(
      'source', 'website', 'api_key_id', p_api_key, 'submitted_source', p_campaign
    ))
  );

  if p_idempotency_key is not null then
    insert into public.api_idempotency_keys (org_id, idempotency_key, lead_id, response)
    values (p_org, p_idempotency_key, lead_id, body);
  end if;

  return jsonb_build_object(
    'body', body, 'status', case when lead_created_at is null then 200 else 201 end,
    'replayed', false
  );
end;
$$;

revoke all on function public.find_duplicate_lead(uuid,text,text) from public, anon, authenticated;
revoke all on function public.save_website_inquiry(uuid,uuid,jsonb,text,text) from public, anon, authenticated;
grant execute on function public.find_duplicate_lead(uuid,text,text) to service_role;
grant execute on function public.save_website_inquiry(uuid,uuid,jsonb,text,text) to service_role;

notify pgrst, 'reload schema';
commit;
