# ZeroGrid CRM Database Migrations Ledger

All schema changes ship as additive SQL files in `db/migrations/` and are applied manually in each Supabase project's SQL Editor (or via `supabase db query`).

> [!IMPORTANT]
> Several numeric prefixes repeat (`0006_*`, `0048_*`, `0055_*`). Always track and apply migrations by **full filename**.

## Environment Status Summary

- **Production / Source (`tqpvesfcjtiyrvvuqpqq`):** `0001`–`0057` applied **except** `0048_parcel_heating_systems.sql` and `0053_engine_proposal_drafts.sql`. Live `training_attempts` also includes `email_status`, `email_recipients`, and `email_error`.
- **Test Clone (`avumegvzummyfhzpkklk`):** 1-to-1 schema + data clone of `tqpvesfcjtiyrvvuqpqq` (created 2026-12-07). `0001`–`0057` applied **except** `0048_parcel_heating_systems.sql` and `0053_engine_proposal_drafts.sql`.

December 15 production checks confirmed canvassing and offline visit writes in disposable workspaces, territory listing and a prior territory handoff test. The test clone was not checked. Disposable workspace tests confirmed the delegated-task policies in `0060_sales_task_assignment.sql` and opt-in sharing with `0064_live_sales_locations.sql`.

The December 16 app shares automatically while the Sales workspace is visible and location permission is granted. With 0064 alone, only positions are shared. Check 0065 separately in each project. Local SQL tests do not establish deployment. Also reconcile the pending 0058 and 0059 entries against the target schema before relying on the recorded 0060 status.

## Migration Inventory (68 files)

| File | Main Objects / Purpose | Prod (`tqpvesfcjtiyrvvuqpqq`) | Test (`avumegvzummyfhzpkklk`) |
| --- | --- | --- | --- |
| `0001_servn_init.sql` | Core multi-tenant tables (`profiles`, `platform_admins`, `organizations`, `organization_members`, `leads`, `lead_notes`, `lead_activities`, `organization_api_keys`, `audit_log`, `api_rate_limits`, `api_idempotency_keys`), RLS, `org-assets` bucket | Applied | Applied |
| `0002_leads_lost_reason.sql` | `leads.lost_reason` column | Applied | Applied |
| `0003_leads_owner_qualified.sql` | `qualified` lead status, `leads.assigned_to`, filter indexes | Applied | Applied |
| `0004_lead_tasks.sql` | `lead_tasks` table, `task_status` enum, `enforce_task_scope` | Applied | Applied |
| `0005_quick_activity_guards.sql` | `validate_quick_contact_activity` trigger on `lead_activities` | Applied | Applied |
| `0006_custom_roles_and_permissions.sql` | `organization_roles` table & RLS | Applied | Applied |
| `0006_org_theme.sql` | `organizations.theme` jsonb column | Applied | Applied |
| `0007_lead_workflow_and_installation.sql` | Installation stage columns on `leads` | Applied | Applied |
| `0008_manual_team_invitations.sql` | `organization_invitations` table, `accept_organization_invitation` | Applied | Applied |
| `0009_property_prospects.sql` | `property_prospects` table & RLS | Applied | Applied |
| `0010_household_estimates.sql` | `estimate_households`, `household_estimate_versions`, `append_household_estimate`, `household_estimate_status` | Applied | Applied |
| `0011_workspace_chat.sql` | `chat_rooms`, `chat_messages`, `can_use_workspace_chat`, `validate_chat_mentions` | Applied | Applied |
| `0012_user_profiles.sql` | `profile-avatars` bucket, `validate_profile_avatar_path` | Applied | Applied |
| `0013_chat_message_actions.sql` | `edit_workspace_chat_message`, `delete_workspace_chat_message` | Applied | Applied |
| `0014_prelead_workflow_conversion.sql` | `convert_prelead_workflow` RPC | Applied | Applied |
| `0015_task_assignees.sql` | `task_assignment_notifications`, `lead_tasks.assignee_ids`, assignee sync/notification triggers | Applied | Applied |
| `0016_prelead_placement.sql` | `guard_prelead_placement` trigger, updated `convert_prelead_workflow` | Applied | Applied |
| `0017_property_evaluations.sql` | `property_evaluation_intakes`, `property_evaluation_queue` view, `finish_property_evaluation` | Applied | Applied |
| `0018_evaluation_actions.sql` | `carry_evaluation_actions`, `move_evaluation_to_leads`, updated `property_evaluation_queue` | Applied | Applied |
| `0019_evaluation_delete.sql` | `delete_archived_evaluation` | Applied | Applied |
| `0020_workspace_notifications.sql` | `workspace_notifications`, `workspace_notification_feed` view, mention/assignment triggers | Applied | Applied |
| `0021_automatic_evaluation_status.sql` | `save_automatic_property_evaluation`, updated `property_evaluation_queue` | Applied | Applied |
| `0022_estimate_archive_guard.sql` | `guard_archived_estimate_revision` trigger | Applied | Applied |
| `0023_lead_proposal_workflows.sql` | `assign_lead_workflow`, updated `convert_prelead_workflow` | Applied | Applied |
| `0024_super_admin_financial_access.sql` | `workspace_super_admins`, `set_workspace_member_role`, `workspace_has_permission` | Applied | Applied |
| `0025_lead_handoff_and_workflow_saves.sql` | `patch_workspace_workflow`, `save_workspace_proposal`, `estimate_pipeline_value`, `lead_saved_estimate_value`, `move_estimate_to_leads` | Applied | Applied |
| `0026_household_sales_access.sql` | `leads.property_key`, `leads.property_unit`, `leads.outreach_status`, `crm_*` sales access & outreach RPCs | Applied | Applied |
| `0027_crm_bulk_actions.sql` | `crm_bulk_action`, `crm_sales_performance_page`, `crm_actor_*` | Applied | Applied |
| `0028_property_explorer_assignment.sql` | `guard_prelead_placement` update for Property Explorer | Applied | Applied |
| `0029_household_handoff_values.sql` | Updated `lead_saved_estimate_value` & `move_estimate_to_leads` | Applied | Applied |
| `0030_street_sales_assignment.sql` | `crm_sales_assignment_matches`, `crm_assign_sales_batch` | Applied | Applied |
| `0031_parcel_heating_fuel.sql` | `parcel_heating_fuel` table, `get_parcel_heating_fuel` | Applied | Applied |
| `0032_complete_installation.sql` | `complete_workspace_installation` | Applied | Applied |
| `0033_private_support_chat.sql` | `support_agents`, `support_conversations`, `support_messages`, `manage_workspace_chat_room`, retention cron | Applied | Applied |
| `0034_private_support_notifications.sql` | Support notification triggers & updated `workspace_notification_feed` | Applied | Applied |
| `0035_qualified_direct_leads.sql` | `create_qualified_workspace_lead`, `qualify_legacy_direct_lead` | Applied | Applied |
| `0036_correct_legacy_direct_leads.sql` | Legacy direct-lead cleanup & `qualify_legacy_direct_lead` | Applied | Applied |
| `0037_optional_lead_ownership.sql` | Updated `convert_prelead_workflow`, `move_estimate_to_leads` | Applied | Applied |
| `0038_backfill_unassigned_lead_creators.sql` | Backfill unassigned lead creators | Applied | Applied |
| `0039_require_active_lead_owner.sql` | `active_lead_owner_fallback`, `ensure_active_lead_has_owner` trigger | Applied | Applied |
| `0040_protect_super_admin_membership.sql` | `protect_super_admin_membership` trigger | Applied | Applied |
| `0041_team_admin_boundaries.sql` | `set_workspace_member_proposal_access`, updated `set_workspace_member_role` & `workspace_has_permission` | Applied | Applied |
| `0042_atomic_website_intake.sql` | `find_duplicate_lead`, `save_website_inquiry` | Applied | Applied |
| `0043_atomic_member_removal.sql` | `check_member_removal`, `member_removal_impact`, `remove_workspace_member`, `validate_lead_member_assignment` | Applied | Applied |
| `0044_sales_team_visibility.sql` | Updated `workspace_has_permission`, `check_member_removal` | Applied | Applied |
| `0045_coowner_approval.sql` | `workspace_owners`, `ownership_change_requests`, co-owner protection & stepdown RPCs | Applied | Applied |
| `0046_town_parcel_snapshots.sql` | `town_parcel_snapshots` table, `massgis-parcel-snapshots` bucket | Applied | Applied |
| `0047_protected_workspace_devs.sql` | `protect_workspace_dev_access` trigger | Applied | Applied |
| `0048_parcel_heating_systems.sql` | `parcel_heating_fuel.heating_type`, `heating_checked_at`, `save_parcel_heating_systems` | Pending | Pending |
| `0048_standalone_tasks_and_dev_keys.sql` | `lead_task_coowners`, nullable `lead_tasks.lead_id`, `is_workspace_dev`, `crm_task_targets` | Applied | Applied |
| `0049_backfill_won_after_signing.sql` | Backfill won-after-signing & updated `complete_workspace_installation` | Applied | Applied |
| `0050_workspace_resources.sql` | `workspace_resources` table | Applied | Applied |
| `0051_prelead_admin_assignment.sql` | `crm_assign_households` update | Applied | Applied |
| `0052_allow_super_admin_prelead_owners.sql` | `crm_assign_households` super-admin owner update | Applied | Applied |
| `0053_engine_proposal_drafts.sql` | `engine_proposal_drafts` table | Pending | Pending |
| `0054_chat_channel_members.sql` | `chat_room_members` table & channel access RPCs | Applied | Applied |
| `0055_training.sql` | `training_progress`, `training_attempts` tables | Applied | Applied |
| `0055_won_lead_estimate_values.sql` | `capture_won_lead_estimate_value` trigger & backfill | Applied | Applied |
| `0056_portal_access.sql` | `portal_accounts`, `portal_lead_access`, `validate_portal_lead_org` | Applied | Applied |
| `0057_optional_task_deadlines.sql` | Drops `NOT NULL` on `lead_tasks.due_date` | Applied | Applied |
| `0058_retire_manager_and_viewer_roles.sql` | Removes legacy workspace role definitions and assignments, revokes outstanding invitations for those roles, and drops their SQL grants | Pending | Pending |
| `0059_personal_sales_tasks.sql` | Limits Sales task access to their assigned tasks and keeps task audit titles in the admin timeline. Apply after 0058 | Pending | Pending |
| `0060_sales_task_assignment.sql` | Allows Sales to delegate, edit, and delete their own tasks. Tasks assigned to Sales by others support completion and reopening only. Apply after 0059 | Applied | Pending |
| `0061_canvassing.sql` | Property claims, door visits, daily counts and organization-wide Do Not Knock. Apply after 0060 | Applied | Pending |
| `0062_sales_territories.sql` | Named boundaries, household coverage and guarded handoffs. Apply after 0061 | Applied | Pending |
| `0063_offline_visits.sql` | Phase 5 offline visit sync and capability check. Requires 0061. Adds service-only crm_sync_door and crm_field_summary_offline | Applied | Pending |
| `0064_live_sales_locations.sql` | Sales location sessions and 45-second expiry. Adds service-only crm_live_locations | Applied | Pending |
| `0065_sales_timing_and_routes.sql` | Apply after 0064. Adds outreach rollback checks, `household_status_intervals`, `crm_sales_timing`, `sales_live_locations.route` and `crm_live_routes` | Applied | Pending |
| `0066_explorer_assignment_filter.sql` | Optional Phase 4 map filter. One invoker-rights lookup for up to 800 assessment keys, with the existing per-table reads retained for older installations. | Applied and verified December 16 (authenticated Admin) | Pending |
| `0067_prelead_permissions.sql` | Apply before the new CRM. Allows Admin self-assignment, blocks door claims and direct pre-lead owner/source changes, and adds atomic qualification. | Applied and verified December 17 on shared Supabase | Pending |
| `0068_restrict_legacy_conversion.sql` | **Wait until every deployment sharing the database uses 0067**, including dev and production. Revokes the service role's direct access to the old conversion function. Older builds cannot convert after this step. | Pending | Pending |
| `0069_household_outreach.sql` | Apply after 0067 and before deploying Phase 2. Independent of 0068. Saves contact and status together, checks current assignment and status, and reconciles generated follow-up tasks. | Applied and verified December 17 on shared Supabase | Pending |
| `0070_admin_field_visits.sql` | After 0069. Enables Admin and Super Admin offline visit replay on personally assigned pre-leads. The app falls back to online visits before application. Independent of 0068. | Applied and verified December 17 on shared Supabase | Pending |
| `0071_task_descriptions.sql` | Optional task instructions with the existing creator and admin edit rules from 0060. No backfill. | Pending | Pending |
| `0072_support_images.sql` | Optional private image on support requests and replies. Requires 0033 and 0034. | Pending | Pending |

## Updating This Ledger

Whenever you add a new `db/migrations/00XX_*.sql` file or run a pending migration in a Supabase project:

1. Add the new filename (never reusing a prefix if avoidable, or listing the full filename here) with its involved tables/functions.
2. Mark `Pending` until executed in that environment's SQL Editor, then update to `Applied`.

## Application-only changes · 2026-12-08

Street map selection and freehand lasso reuse the existing household assignment RPCs. Explicit whole-building assignments use `leads.property_unit = 'building'`; individual apartments retain `unit:<identifier>` and single-family properties retain `single`. No SQL migration is required or was applied for this change. Existing unit records remain separate.
