# Lead conversion, pipeline saves and estimate PDF release

## Apply this release

1. Deploy the matching application code.
2. Run `db/migrations/0025_lead_handoff_and_workflow_saves.sql` in the current Supabase project's SQL Editor, after migration 0024.
3. Refresh the CRM and verify the checks below. No environment, SMTP or authentication changes are required.

Until 0025 is applied, the app reports that the migration is needed when saving workflow changes, converting pre-leads, or saving/deleting proposals. Reading existing records and estimate history remains available. The migration retires the previous estimate-handoff RPC, so do not roll back the app alone to an older release after applying it.

The migration creates/replaces service-only functions and repairs missing/zero values on linked leads. It does not delete users, leads, proposals or estimate history, or assign arbitrary owners to existing leads.

## Root cause of the stage-save failure

The previous optimistic save compared the entire `organizations.theme` JSON using a PostgREST URL filter. A read-only reproduction against the configured project found a 17,502-byte settings document producing an encoded filter of 25,824 bytes. Supabase rejected that request with HTTP 400 before a stage could be saved. The same filter pattern also affected proposal saving.

Workflow saves now send expected/current data in the request body to `patch_workspace_workflow`. PostgreSQL locks the organization, compares the relevant workflow record and configuration context, and merges only the requested section. Unrelated lead workflows, pricing and organization settings are preserved. Genuine concurrent edits receive a distinct refresh message; missing migrations receive an explicit setup message. A network error does not claim a save was definitely rolled back.

Proposal saves/deletes use `save_workspace_proposal` with the same body-based approach. New proposal creation still requires a converted lead at the configured Create a Proposal stage; existing proposals remain editable afterward, and their lead association remains protected.

## Conversion and ownership

- Both Incoming Queries and property-estimate handoffs require an owner.
- Only active, joined members of the same workspace are selectable. Server validation and the conversion SQL both check ownership; hiding an Unassigned option is not the only safeguard.
- The existing inquiry is converted in place, preserving its ID, notes and relationships. Explorer handoffs retain organization/email/phone duplicate detection and explicit match linking.
- Linking an already-converted Lead preserves that Lead's current owner and workflow. Required ownership applies to newly created/converted leads rather than silently reassigning existing ones.
- General Rebates remains the default workflow, with the workflow selected during conversion.

## Automatic lead value

The saved estimate's customer-facing installation price supplies lead project value:

- Automatic estimates: selected option's `installedCost.typical`; if no selection exists, use the saved recommended option. Lower/upper bounds remain in the estimate/PDF.
- Manual estimates: saved `results.installedPrice`.
- These are prices before incentives. Annual savings, assessed property value and wholesale equipment costs are not pipeline project value.
- If no usable saved estimate exists, preserve the inquiry's existing estimated value. Do not invent an amount.
- Incoming Queries previews this value before conversion. The database recomputes the authoritative value during the handoff transaction.
- Migration 0025 fills null/zero values only on already-linked, non-deleted pipeline leads with a usable saved estimate. Positive values are preserved.
- The main lead edit dialog removes Service while retaining the stored service field for compatibility. Project value is prefilled and remains editable if the budget later changes. Clearing an optional value no longer coerces it to zero.

## Pipeline interaction

The progress display uses a horizontal, scrollable stepper with circular milestone icons and connectors. The current stage is centered within the track without moving the page. It distinguishes current, next, completed and skipped milestones, shows configured durations and administrative restrictions, and exposes accessible progress semantics. Stage-position percentage is separate from completed/skipped counts.

Sales/Manager users can advance one step at a time or edit the current permitted stage's date/notes. Only Admin/Super Admin authority can skip optional stages or revisit earlier stages. Required milestones, including Turnkey Manual J, remain protected. Material ordering and scheduling remain Admin-only. The same transition helper governs the UI and server mutation, and history is preserved when moving stages.

## Estimate PDF

The direct PDF export uses the CRM's dark-green, cream and lime branding, a clearer property header, selected-system panel, prominent installation/savings ranges, equipment quantity/retail-price table, and emphasized cost totals. Long equipment tables repeat their headers across pages. Page headers and footers remain consistent, without browser URL headers or background watermarks.

The PDF retains existing saved calculations. It omits unavailable operating-cost figures and does not invent equipment prices for old records that lack pricing snapshots. Saved verified incentives/net investment remain available for manual estimates. The PDF omits the separate Installation cost breakdown, Confirm before a final proposal, and Estimate basis sections. The main installation/savings summary and concise preliminary-estimate footer remain. Missing data and assumptions remain available in the CRM review panel rather than being repeated as long PDF sections.

## Validation

Local PostgreSQL testing (temporary PGlite runtime, no application dependency) exercises the actual migration SQL: compilation, required/active owners, inquiry and Explorer conversion, automatic/manual value selection, zero-value repair, preservation of positive values, idempotent conversion, large-theme saves, preservation of unrelated records, rejection of stale writes, proposal save/delete and browser-role RPC denial. These tests do not modify the live database.

Regression tests cover stage skipping and mandatory milestones, workflow save errors, value selection and blank-value normalization, and progress rendering. Normal and long sample PDFs were generated and rendered to inspect page breaks and table layout. Typecheck, the production build, and the public-bundle financial boundary check are also required.

After applying the migration, verify in the live CRM:

1. From Incoming Queries, select an owner, confirm the previewed saved value, convert, and reopen the same Lead.
2. From an Explorer estimate, select an owner, create/link once, retry, and confirm no duplicate appears. Verify owner, value and retained estimate history.
3. Advance through Apply for Permits and subsequent stages. Test a parallel update to the same lead and an update to another lead.
4. Verify ordinary members cannot skip/revisit stages; Admin/Super Admin can skip optional milestones. Confirm required and restricted stages remain protected.
5. Create/update a proposal at its permitted stage, then advance the lead and confirm the existing proposal can still be edited.
6. Review/export PDFs for missing heating data, negative savings, manual estimates with verified incentives, and a long equipment list.

## Page navigation and accessibility refinements

The workspace navigation remains outside the scrolling content. Shared page headings and actions stay visible while scrolling, including lead Edit, status and Delete actions. Pre-Leads navigation and the property-estimate identity/actions also stay visible. Headers wrap on narrower screens; on short viewports (including high browser zoom) they scroll normally so they do not cover the content. A skip-to-content link and measured scroll padding keep keyboard focus and section navigation clear of sticky headings.

Review & export PDF opens the review section, scrolls it into view and focuses it. Repeated clicks return to the same review section. Reduced-motion preferences disable smooth scrolling.

## Configurable proposal stage

In Settings, choose a workflow and set its **Proposal creation stage**. Exactly one stage is required per workflow. The role is independent of the stage name, ID and order, so it can move to another stage without changing application code. Old workflows without explicit flags retain the original `proposal` stage. Once configured, explicit flags take precedence, including preventing the old stage from authorizing new proposals. General Rebates, Turnkey and custom workflows remain independent.

Creation still requires the existing `proposals.create` permission and a converted lead at the designated stage. Both lead-page controls and the server save check use the same helper. This does not grant proposal access based on ownership alone. Existing saved proposals remain editable after the lead advances.

## Saved-estimate opening fix

Previously, generation's asynchronous success callback waited for an extra history read before committing the saved household ID. A slow read therefore kept the save mutation pending with “Opening the saved estimate…”, and a read error could make a confirmed save appear failed. The normal history query also had no end-to-end deadline.

The success callback now commits the confirmed household ID/version immediately and lets a single observed history query open the result. Reads started before saving are cancelled before invalidation. History loading has a 20-second deadline covering client middleware as well as fetch, uses query cancellation, and rejects a response older than the confirmed saved version. A history failure shows that the estimate was saved and offers **Retry opening saved estimate**, which performs a read without generating another version. Offline loading displays a connection message and resumes with connectivity. The parent loader clears when the required version is available or an actionable error/offline state is reached.

Existing history pages and map/list indicators continue to invalidate appropriately. The fix requires no additional SQL migration; migration 0025 remains required for the handoff and workflow saves described above.

Regression checks include stalled history middleware, cancellation of pre-save reads, immediate cached/saved reads, stale version rejection, error propagation, proposal-stage reassignment and server enforcement, independent workflows, horizontal progress markup and the simplified PDF output.
