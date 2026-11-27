-- Run after 0027 in the Supabase SQL Editor.
-- Preserve Property Explorer households as pre-leads when assigning Sales.
-- No existing records, assignments, estimates or workflows are modified.
begin;
create or replace function public.guard_prelead_placement()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.is_prelead := lower(btrim(new.source)) in (
      'website', 'csv-import', 'pre-lead', 'inquiry', 'import', 'property-explorer'
    );
  elsif new.is_prelead is distinct from old.is_prelead and current_user in ('authenticated', 'anon') then
    raise exception 'Convert pre-leads through the intake workflow' using errcode = '42501';
  end if;
  return new;
end;
$$;
commit;
