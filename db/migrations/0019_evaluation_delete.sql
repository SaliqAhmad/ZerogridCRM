begin;
create or replace function public.delete_archived_evaluation(p_org uuid, p_kind text, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'intake' then
    delete from public.property_evaluation_intakes
    where org_id = p_org and id = p_id and household_id is null and archived_at is not null;
    return found;
  elsif p_kind = 'household' then
    -- Estimate writes lock the intake before the household. Use the same order.
    perform 1 from public.property_evaluation_intakes
      where org_id = p_org and household_id = p_id order by id for update;
    perform 1 from public.estimate_households
      where org_id = p_org and id = p_id and archived_at is not null for update;
    if not found then return false; end if;
    delete from public.property_evaluation_intakes where org_id = p_org and household_id = p_id;
    delete from public.estimate_households where org_id = p_org and id = p_id;
    -- Estimate versions cascade from the household. Leads are only referenced.
    return found;
  end if;
  return false;
end;
$$;
revoke all on function public.delete_archived_evaluation(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.delete_archived_evaluation(uuid,text,uuid) to service_role;
notify pgrst, 'reload schema';
commit;
