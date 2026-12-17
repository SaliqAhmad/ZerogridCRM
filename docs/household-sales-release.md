# Household assignments and salesperson access

## Release and migration

This release adds assignment and outreach tracking to existing CRM records. It preserves existing lead IDs, users, installation workflows, proposals, estimate versions and financial access restrictions.

Deploy the matching app and run `db/migrations/0026_household_sales_access.sql` in the active Supabase SQL Editor **after 0025**. Apply them together during a maintenance window: the database policies and server checks are both required. This work does not apply SQL or deploy to production automatically. Before applying, retain a normal database backup and review the migration in the destination project. Migration 0026 is transactional and can be rerun.

The new Household list and Sales access fail closed or show setup feedback when 0026 is missing. Existing Admin operations remain available where they do not depend on new fields. Until SQL is applied, the new database access restrictions are not in effect.

## Roles and permissions

- Super Admin and Admin: all operational household records and performance; with 0067 and the updated CRM, Admins can assign households and streets to themselves or eligible Sales members. Super Admins can also assign other administrators. Use household assignment to change a pre-lead owner.
- Migration 0058 retired Manager and Viewer. The original 0026 fixture still tests legacy roles.
- Sales and other non-administrative custom roles: assigned household/lead records only, subject to their existing module permissions. Sales cannot claim unassigned doors.
- Existing estimate, conversion and proposal permissions remain required. This release grants no new Sales proposal or conversion permissions and does not change existing role assignments. Grant or revoke those through Team/Settings as appropriate.
- Organization finances, wholesale costs and margins remain exclusive to Super Admin.
- Public parcel browsing remains available with the existing Explorer permission. Public GIS data does not grant access to other salespersons' CRM notes, contacts, estimates or overlays.
- Task assignees retain access to their assigned task, without receiving access to an unrelated household. Household follow-up tasks transfer with a reassigned household; other task assignments are preserved.

The restrictions cover direct lead reads and writes, notes, activities, tasks, JSON-stored proposals, search, estimate history, estimate actions and map indicators. Service-level writes explicitly check record access; read-only estimate queries use the caller's RLS-bound client for restricted roles. Profiles still resolve through the existing shared lookup.

## Household identity and assignments

`leads.assigned_to` remains the authoritative owner. The new nullable `property_key` and `property_unit` fields link map properties to the same CRM record; they do not create a second ownership system. A partial unique index prevents duplicate live records for the same organization/parcel/unit.

Admin can select records in Pre-Leads > Households or assign an incoming inquiry directly. In Explorer, add one or more properties to an assignment basket and select a joined salesperson. Multifamily assignment requires an explicit unit identifier. Unit names use the same canonicalization as estimates. Existing unambiguous estimate/inquiry links are reused; ambiguous links are rejected rather than merged.

A map property can become a pre-lead without invented contact details. The database permits missing email/phone only on property-linked pre-leads. Ordinary lead forms and public API contact validation remain unchanged. Add an email or phone in household details before conversion. Ownership, history and property links survive conversion, and General Rebates remains the existing default.

Existing leads without property links remain in the Household list. No automatic address-based merges or arbitrary reassignment occurs.

## Outreach and performance

Statuses: Not Contacted, Contacted, Visited, Follow-Up Required, Interested and Not Interested. Converted is derived from the actual pre-lead-to-lead transition, not a manually selectable outreach status.

Record calls, texts and visits using existing activity types/outcomes. An answered call, text reply or completed visit counts as a successful reach. No-answer calls, voicemail, sent-only texts and unsuccessful visits remain attempts. Successful contacts automatically update Not Contacted; completed visits advance an initial Contacted status. Later manual decisions are not overwritten.

Follow-Up Required needs a date and creates an open task. Repeating the same household/date does not create duplicate open follow-up tasks. Assignment/reassignment and outreach changes append activity records. Protected events cannot be forged through direct browser inserts.

Dashboard metrics refresh every 30 seconds and after local changes:

- Assigned and Interested reflect current ownership/current status.
- Contacted, Visited and Reached count distinct households with qualifying logged activity, attributed to the person who logged it. Repeated activity does not inflate household counts.
- Follow-ups count open Household follow-up tasks under current ownership.
- Converted credits the owner at conversion time, starting with this release. Older conversions are not retroactively attributed without evidence; existing sales and pipeline records are preserved.
- Reassignment does not transfer historical activity or conversion credit.

Select a salesperson from the performance table to open their assigned households; open a household's details/history to inspect its timeline. Sales gets its own workload by default.

## UI changes

Pre-Leads includes a Household workspace, bulk assignment, owner/status filters, outreach controls and current owner names/avatars. Existing Explorer, Inquiries and Estimates remain.

Building Area is removed from normal property displays; the estimator retains its underlying fallback input with its existing proxy/uncertainty labels. Living Area remains assessor-sourced and is not fabricated where unavailable. Explorer's address placeholder is Address or Street. Estimates prioritize system, cost/savings and PDF export; income screening, equipment details and assumptions remain expandable. Leads no longer show the value column; long names, addresses, contact details and stage labels wrap within bounded widths. Stored project values and calculations remain intact.

## Verification

Local tests cover role scope, guessed IDs, exact parcel/unit checks, proposal filtering and permission/setup failures. The temporary PostgreSQL integration fixture executes the actual migration twice and tests RLS, Admin/Manager visibility, deduplication, reassignment, follow-ups, performance, preserved conversion credit and contact requirements. No application runtime dependency was added.

Before production sign-off, verify with separate Super Admin, Admin and Sales sessions:

1. Assign several inquiries and map properties, including a multifamily unit. Repeat assignment and confirm there is one CRM record per identity.
2. Verify Sales cannot open another person's record, estimate, PDF source or proposal through a copied URL or search/export. Verify reassignment revokes household access.
3. Log failed/successful contacts and visits; compare status changes, unique reach counts and activity attribution.
4. Schedule and complete follow-ups, reassign a household and confirm its open household follow-up transfers. Verify existing multi-user tasks still work.
5. Grant/revoke estimate/proposal/conversion permissions and verify backend rejection as well as UI visibility.
6. Estimate from an assigned inquiry and Explorer, reopen history and export PDF. Confirm the assigned unit is retained and resident count is not inferred.
7. Add contact information, convert once, confirm the existing workflow selection, required stages, Admin-only material ordering/scheduling and proposal-stage guard still work.

Browser sessions may need refresh after deployment. Role/permission changes are polled and cached record data is cleared when the effective access changes. Already downloaded PDFs cannot be revoked.

### Reproduce the SQL integration check

From the repository root, install only the temporary test runtime (not an application dependency):

```powershell
npm.cmd install --prefix tmp/household-sql-check --no-save --package-lock=false --ignore-scripts @electric-sql/pglite@0.5.16
node.exe scripts/validate-household-sales.mjs
```

The fixture runs in memory and does not use Supabase credentials or modify a remote database. `tmp` is excluded from deployment uploads. The fixture checks the actual migration against a representative schema; it is not a substitute for the separate-account production checks above.
