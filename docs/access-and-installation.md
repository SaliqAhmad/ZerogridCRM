# Workspace access and installation assignments

## Release steps

1. Deploy the matching application build. Existing Admins immediately receive safe customer-price responses; Super Admin features stay unavailable until the migration is applied.
2. Run `db/migrations/0024_super_admin_financial_access.sql` in the current project's Supabase SQL Editor, after migrations through 0023. This is an additive migration, not a fresh-project installer.
3. The migration requires **mohsin@zerogridhomes.com** to exist as a joined workspace member. It stops and rolls back if that account cannot be found. It preserves account IDs, passwords, CRM records, estimate history and linked leads.
4. Sign out and sign in again (or refresh the workspace) to refresh role information. Confirm that this account shows **Super Admin**, and that other Admins still show **Admin**.
5. Verify permissions using separate browser profiles for Super Admin, Admin, Manager, Sales and Viewer. Complete the checks below before treating this as a verified production release.

The migration is required to close raw Supabase access to sensitive organization JSON. Deploying UI/server changes alone does **not** complete the database security boundary. Apply the migration immediately after deploying the matching app. Old app builds that directly read or write organization themes/member roles are incompatible with these database grants; deploy the matching app before applying the migration, and avoid rolling back to an older app alone.

No SMTP, environment-variable or auth-provider changes are required for these features. Supabase service-role credentials remain server-only.

## Roles

| Capability | Super Admin | Admin | Manager | Sales | Viewer |
| --- | --- | --- | --- | --- | --- |
| View leads, incoming queries, team | Yes | Yes | Yes | Yes | Yes |
| Create/edit leads, convert incoming queries | Yes | Yes | Yes | Yes | No |
| Task changes | Yes | Yes | Yes | Yes | No |
| Create proposals and estimates | Yes | Yes | Yes | Only with explicit proposal grant | No |
| View proposals | Yes | Yes | Yes | Yes | No by default |
| Invite members | Yes | Yes | Roles within own authority | No | No |
| Manage roles/workflow/settings | Yes | Yes, except Super Admin and private pricing | No; settings-view permission remains | No | No |
| Material ordering / installation scheduling stages | Yes | Yes | No | No | No |
| Assign partner or installer | Yes | Yes | No | No | No |
| Individual lead values and customer-facing prices | Yes | Yes | Where relevant module is allowed | Where relevant module is allowed | Lead values only |
| Organization financial totals | Yes | No | No | No | No |
| Wholesale catalog, margins, profit | Yes | No | No | No | No |

Custom operational roles still use configured permissions. `finances.view` and `proposals.manage_catalog` are reserved for Super Admin, even if a custom role has an Admin base role. Chat and personal profile settings remain available to active members; Viewer is read-only for CRM records rather than being barred from team communication.

Super Admin is **workspace-scoped** and does not grant access to unrelated tenants or platform administration. A protected `workspace_super_admins` table is the authority, not the editable role label in organization JSON. Initial access is assigned only to the approved existing account. Subsequent promotions/demotions use the protected member-role action; invitations cannot directly grant Super Admin. The last Super Admin cannot be demoted. Demote a Super Admin before removing their membership.

Member-role changes lock the organization and update base membership, custom-role mapping and the Super Admin grant atomically. Browser clients cannot write these authority tables directly.

## Financial boundaries

- Non-Super-Admin dashboard financial totals and service-value aggregates are returned as `null`. Financial cards are omitted rather than displaying Restricted; operational lead counts remain visible, and lost-lead count replaces average deal size. Individual lead values remain visible.
- Non-Super-Admin proposal and estimate responses contain customer prices instead of wholesale costs. Actual margins and wholesale overrides are removed. Saved version history is redacted too.
- Pricing is still calculated using organization wholesale prices and margins on the server. Redacting a response does not modify stored estimate history.
- Proposal line prices stay consistent across restricted responses and saved proposals. Fixed customer prices are retained on save; private equipment costs are restored server-side from catalog IDs for authorized financial review. A custom retail-only line has no invented wholesale cost.
- Wholesale catalog data is separated into server-only source files. Client catalog metadata contains zero price placeholders and must be priced using the authorized API. The proposal builder waits for those prices and reports errors instead of using placeholder prices.
- Browser draft persistence contains customer-price data only. The older draft-cache key is cleared on hydration to remove previously cached private prices. Existing server-saved proposals are preserved.
- Raw organization `theme` reads/writes and membership writes are revoked for browser roles. Authorized server functions read this JSON and return narrow responses, including an allowlisted branding theme.

Individual lead values are deliberately retained, so a user can still derive approximate totals by summing records they can see. This policy hides the organization's financial reporting and internal pricing; it is not a guarantee that visible customer prices cannot be aggregated.

## Partner and installer assignment

The **Installation team** card lives below workflow progress on a lead. It does not allow workflow reassignment or change the current stage, stage dates, or stage history.

- Every Turnkey lead resolves to **Energy Hero** unless **Colt Home Services** is explicitly selected. The same partner is used throughout the lead, including both document handoff stages; it is not a separate selection per stage.
- Selecting a partner saves it immediately. Partner-specific stage labels use the selected name without changing stage IDs or rewriting historical activity.
- Partner assignment is visible before the handoff stages so the team can prepare it; it is available at both stages the user referred to as step 6.
- Installer assignment is independent of CRM login roles. It supports an external installer without creating an Auth account. Admins can assign, edit, or unassign it on any converted lead with a configured workflow.
- Recommended and implemented installer fields: **name** (required), company, email, phone, license/registration reference, and installation scope/notes. These are recorded references, not automatic license verification.
- Only Admins/Super Admins can save assignments. Backend validation checks the workspace, converted lead, partner and contact input. Concurrent theme changes cause a refresh/retry error instead of overwriting another update.
- Material-order and scheduling stage IDs remain Admin-only even if a workflow configuration attempts to unset their `adminOnly` flag. Non-admins cannot skip over restricted stages.

## Income screening and lead list

The property estimate page uses **Qualified · ZIP screening** for a valid listed ZIP/town match and **Not qualified · ZIP screening** when the supplied list has no matching ZIP. Conflicting town matches and source-flagged locations remain **ZIP match needs review**. This is the user's internal ZIP-list screening rule, not verified household-income or Turnkey-program eligibility. Historical `qualification: unconfirmed` fields are retained, with a separate `zipScreening` classification; older saved versions display using the current rule without rewriting history.

Covered locations display the annual reference chart for sizes 1–8 even when household size is blank. The selected size is highlighted. Missing coverage displays one concise explanation instead of eight empty rows. Program year/cutoffs remain unspecified, and actual household income is never inferred. General Rebates remains the conversion default.

A read-only source audit confirmed that the PDF hash matches the dataset's recorded hash and all 108 extracted ZIP rows and their eight lower/upper ranges match the supplied PDF. This checks extraction accuracy; it does not verify current program rules. Three previously flagged source locations retain review status.

The lead list displays workflow type under the lead name. The Installation Stage badge contains only the stage name; filters retain workflow context.

## Post-migration acceptance checks

1. Super Admin can view financial dashboard totals, edit catalog/margins, and create/update a proposal at its permitted stage.
2. Admin can view customer proposal/estimate prices, including old versions; network responses contain no wholesale line costs, actual margins or catalog overrides. Financial dashboard cards are omitted.
3. Using the browser Supabase client, an organization `theme` read/update and direct membership update fail. Metadata-only organization reads still work. A forged Super Admin JSON label grants no authority.
4. Admin cannot grant or demote Super Admin. Super Admin can promote an existing joined member; demoting the last Super Admin is rejected.
5. Sales/Manager cannot advance into, modify, or skip material ordering/scheduling. Admin/Super Admin can. Viewer cannot mutate leads/tasks through either CRM actions or direct REST.
6. On a Turnkey lead, choose Colt Home Services, refresh, and inspect both document handoff stages. Confirm the partner persists and the existing stage, due date and history remain intact. General Rebates has no Turnkey partner selector.
7. Assign an installer, refresh, edit contacts, then unassign. Existing notes, tasks and workflow history stay unchanged.
8. Open an estimate with a covered ZIP and one with missing coverage; verify Qualified/Not qualified ZIP-screening labels, covered charts, and the missing-reference explanation. Saved household-size changes remain versioned.

Automated unit tests cover permission reservation, service-only Super Admin authority, financial redaction/customer price preservation, branding allowlisting, installer/partner validation and persistence, restricted stage customization and income-chart rendering. Local typecheck and production build must also pass. Applying and exercising the migration in Supabase is a separate deployment verification step; local tests do not substitute for it.
