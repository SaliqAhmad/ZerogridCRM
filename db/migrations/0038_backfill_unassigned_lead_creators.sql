begin;
-- The assignment guard also runs for SQL Editor migrations.
set local "request.jwt.claim.role" = 'service_role';

-- Run before deploying the optional-ownership controls. Only existing, active Leads
-- with a creator who is still an active member of the same workspace are eligible.
with assigned as (
  update public.leads as lead
  set assigned_to = lead.created_by
  where lead.assigned_to is null
    and not lead.is_prelead
    and lead.deleted_at is null
    and lead.created_by is not null
    and exists (
      select 1 from public.organizations as org
      join public.organization_members as member on member.org_id = org.id
      where org.id = lead.org_id and org.status = 'active'
        and member.user_id = lead.created_by and member.joined_at is not null
    )
  returning lead.id, lead.org_id, lead.assigned_to
)
insert into public.lead_activities(org_id,lead_id,actor_id,event_type,description,metadata)
select org_id,id,null,'lead_updated','Unassigned Lead assigned to its original creator',
  jsonb_build_object('assigned_to',assigned_to,'reason','original_creator_backfill')
from assigned;

commit;
