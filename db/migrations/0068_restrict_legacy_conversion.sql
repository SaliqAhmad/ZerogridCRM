-- Only after every deployed CRM sharing this database runs 0067-aware code.
-- The security-definer wrapper still calls the internal workflow function.
begin;
do $$
begin
  if to_regprocedure('public.crm_qualify_prelead(uuid,uuid,uuid,uuid,text,jsonb,uuid,numeric,boolean,text,text,text,text)') is null then
    raise exception 'Apply 0067 first';
  end if;
end;
$$;
revoke execute on function public.convert_prelead_workflow(uuid,uuid,text,jsonb,public.lead_status,uuid,numeric)
  from public, anon, authenticated, service_role;
commit;
