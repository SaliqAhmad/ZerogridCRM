# CRM navigation, screening, financial visibility and bulk actions

## Deployment

Apply **0028_property_explorer_assignment.sql** after 0027 to fix Property Explorer Sales assignment. The older 0016 placement trigger overwrote `is_prelead=true` for the `property-explorer` source, causing the contact-or-property constraint to reject new households. Migration 0028 adds that source to the pre-lead classification without updating any existing records. The SQL regression fixture now includes the actual 0016 trigger, reproduces the constraint failure before the fix, and verifies assignment and duplicate prevention after applying 0028 twice.

Deploy this code with **migration 0027_crm_bulk_actions.sql**, after 0026 (and earlier migrations). Run SQL in the current Supabase project's SQL Editor. The migration is transactional and rerunnable. This change has not automatically applied SQL or deployed to production.

Until 0027 is installed, bulk actions and the paginated performance preview show a setup message. Existing household ownership and individual CRM operations retain their earlier permission checks.

## Behaviour

- Management defaults to Property Explorer; Sales defaults to Households. Explicit bookmarked tabs still take precedence.
- The dashboard shows at most five salesperson rows. View all performance opens Pre-Leads > Performance with server pagination (25 per page), search and household drilldowns. Sales can only retrieve their own metrics; Admin/Super Admin/Manager scope remains as in 0026.
- The date in the dashboard is labelled Today and is informational. It is not a reporting date filter. Existing deadline classification is unchanged.
- ZIP-list matches now say Potential program match - verification needed. Missing/list-excluded ZIPs describe missing reference coverage, not household ineligibility. Historical estimate payloads are not rewritten. Actual income and program eligibility remain unconfirmed. The chart is labelled Annual income reference chart.
- Income & program screening is open by default. Equipment, assumptions and older versions remain available without dominating the initial estimate view.
- Proposal counts and accepted counts remain visible to permitted users. Gross/net organization totals are rendered and calculated only for Super Admin financial access. Individual customer-facing prices remain visible under existing proposal permissions; users who can access those records can independently calculate their totals.
- Lead detail groups Overview & notes, Activity & tasks and Installation workflow. A compact current-stage summary and existing stage controls remain accessible. Material-ordering/scheduling restrictions, required stages, workflow selection at conversion and configurable proposal stages remain enforced.
- Lead Delete is labelled Archive, with a reversible explanation. Archived leads are available from Leads; archived incoming households are available from Pre-Leads > Households. Restoration preserves pre-lead/lead classification, owner, status, workflow and history.
- Chat uses a compact channel header, tighter message spacing, grouped nearby messages by the same author and focus/touch-accessible message controls. Mentions, edit indicators, scroll preservation and own-message restrictions remain.

## Bulk action boundaries

Select visible records and review the confirmation before applying a batch. Selection is page-scoped; up to 100 records are accepted. The SQL function applies each batch in one transaction, so a stale, inaccessible or invalid record aborts the whole batch. Unknown transport failures tell the user to refresh before retrying rather than claiming the server rolled back.

- Leads and household CRM records: archive/restore requires `leads.delete` plus record scope. No permanent lead deletion is added.
- Estimates: archive/restore requires the existing qualification and proposal-view permissions plus estimate scope. Permanent deletion additionally requires Admin authority and an archived estimate. It removes that estimate and its version history; linked Leads are retained.
- API keys: Admin/Super Admin may permanently delete revoked keys only. Active keys must first be revoked. Existing API-key management remains administrative. Key deletion removes associated rate-limit counters through the existing FK; it does not delete leads or organization-level idempotency responses. Audit events remain, without exposing the key secret.
- No new bulk deletion of users, proposals or chat messages is introduced.

Restoring a lead can fail if another active record already occupies its property identity. Resolve that conflict instead of creating duplicate active household records.

## Verification

Run:

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
# Temporary local PostgreSQL test runtime; no application dependency:
npm.cmd install --prefix tmp/household-sql-check --no-save --package-lock=false --ignore-scripts @electric-sql/pglite@0.5.16
node.exe scripts/validate-crm-bulk-actions.mjs
```

The SQL check builds a representative in-memory schema and executes migrations 0026 and 0027 twice. It exercises assignment/access policies, atomic rollback, archive/restore, active-key protection, archived estimate/history deletion with linked Lead preservation, rate-limit cleanup, RPC permissions and bounded performance responses. It does not connect to Supabase.

After deployment and SQL, use separate Admin, Manager and Sales sessions to verify the default tabs, assigned-record visibility, financial-card visibility, permission-controlled bulk actions, archive/restore and chat controls on desktop/mobile. Check manual and automatic estimates, long lists and keyboard focus. Browser-based authenticated production sign-off remains a separate step from local tests.
