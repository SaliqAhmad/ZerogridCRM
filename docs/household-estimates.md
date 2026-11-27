# Household estimates and tracking

The dedicated property evaluation page now uses the [automatic evaluation workflow](automatic-evaluation.md). The manual input and pricing details below describe existing saved manual estimates and their calculation basis.

## Enable in Supabase

Run `db/migrations/0010_household_estimates.sql` in your own Supabase SQL Editor, first in staging. This migration is independent of `0009_property_prospects.sql` (0009 enables the separate saved-prospect shortlist). Do not change existing proposal storage. No new environment variables, paid service, or dependencies are required; existing server-side Supabase service-role configuration is used. Never expose that key in the browser.

0010 creates:

- `estimate_households`: one organization + assessment key + canonical household/unit key, a public-property snapshot, and latest version counter.
- `household_estimate_versions`: append-only estimate snapshots, actor ID, database timestamp, per-household version and retry/request ID.
- `append_household_estimate`: restricted transaction that locks the household, checks the expected latest version, appends history and advances latest atomically. A repeated request ID returns the original saved version. A conflicting edit is rejected rather than overwritten.
- `household_estimate_status`: a bounded, organization-scoped map-summary lookup. The map endpoint accepts at most 5,000 footprint identifiers.

RLS is enabled. Anonymous/authenticated browser roles have no direct table access or RPC execution. The service role has SELECT on these tables; writes occur through the restricted SECURITY DEFINER append function. There is no application update/delete operation for history. Deleting a saved prospect does not delete estimates. Organization deletion cascades its estimate records; deleting an auth user removes the author foreign-key value while preserving the estimate.

Until the migration is installed, the map and property details continue to work, tracking returns `unavailable`, and generation is disabled. A failed save never displays an unsaved calculation as a saved estimate.

## Permissions

All endpoints require an active organization and joined membership through the existing strict parcel access guard.

- Map markers/evaluated-property list: `inbox.view`; only property/tracking metadata is returned.
- Estimate history and pricing options: `inbox.view` plus `proposals.view`.
- Generate/recalculate: `inbox.qualify` plus `proposals.create`. The UI also requires estimate viewing access.

Financial inputs and pricing snapshots stay within the organization. Estimate history authors are resolved with the shared profile-ID lookup, not embedded joins to profiles.

## Use

Run `0016_prelead_placement.sql` and `0017_property_evaluations.sql` after the existing `0010` and `0014` migrations. Placement is now tracked separately from the sales status. The backfill uses recorded qualification activity or an assigned conversion workflow as evidence of a historical move. Review historical imported records with missing conversion history after applying the migration.

Open **Evaluate property** from a parcel or an incoming inquiry. An inquiry can be queued before its parcel is known. Confirm the correct residential assessment before entering the installation scope, and confirm the unit for multifamily properties. **Pre-Leads → Evaluations** lists pending intake and completed households. Reopening a completed row loads its latest estimate and history. Existing versions are preserved.

Apply `0018_evaluation_actions.sql` after `0017` to manage evaluations. **Archive evaluation** moves it to the Archived tab without changing its estimates or linked lead. Reopen it there to restore it. **Move to Leads** converts the original inquiry or uses a confirmed contact to check for existing leads by email or phone before creating a qualified HVAC lead. Staff can choose to link a match. **Open Lead** appears once the handoff succeeds.

1. Review the existing heating information and the suggested system to investigate. Record confirmed fuel and equipment type with a source when needed. These observations are saved with the estimate version alongside its original property snapshot.
2. Choose a ducted, ductless, or supplemental heat-pump option, or open **Custom scope**. Review the scope prefilled from the parcel classification or explicit site-address unit. Multifamily records require a unit identifier. A resident count is optional and only used for the unverified income reference.
3. Confirm the work scope, catalog items, quantities, and labor hours per item. Quantities start at one and labor starts from the proposal catalog defaults. The installed-cost preview uses current organization proposal pricing. Assessor-reported heating can help prioritize options to investigate. Equipment selection and sizing require team confirmation.
4. Enter current and expected annual operating costs for the same heating/cooling scope and period, with source/assumption notes. A projected operating cost must come from the operator's external model or source; the app does not invent it.
5. Explicitly choose no incentives, or enter a total manually verified incentive amount with its verification source, date and program.
6. Review the confirmation and select **Generate & save estimate**. Generation and persistence are a single user action; results appear only after the database confirms saving.
7. Open a household's latest version to review saved inputs, results, source/property snapshot, pricing fingerprint and method version. **Review inputs & recalculate** loads prior inputs for review but uses current server pricing and the current calculation method for the new version.
8. Select an older version to compare it with latest. History and household lists are paginated in groups of 20.

Blue dashed parcel outlines indicate at least one saved household estimate. Purple indicates at least one household has a recalculated version. These indicators apply to the footprint and may represent one unit of a shared parcel. Markers are restricted to currently displayed parcels.

Unit keys normalize case, Unicode compatibility forms, whitespace and common `Unit`, `Apt`, `Apartment`, `Suite`/`#` prefixes. They identify a property/unit, not a particular resident; occupant changes should be explained in a new estimate's scope/source notes. Condos with separate assessment keys remain separate. Records without a complete assessment identity cannot be estimated safely.

## Calculation and reference data

Pricing reuses `src/lib/proposals/pricing.ts` (`tierTotals` and retail/margin/labor behavior) with current organization equipment, add-ons, cost overrides, margin and labor rate. Estimate reads fail closed when current pricing cannot be loaded; existing proposal fallback behavior is unchanged. No proposal store, proposal ID, contract or lead activity is created or modified by estimation.

- Installed price = proposal equipment/add-on retail total + labor.
- Net investment = installed price minus manually verified incentives. Inputs exceeding installed price are rejected.
- Annual operating savings = current annual operating cost minus projected annual operating cost; negative/zero results are retained.
- Simple payback = net investment / positive annual savings. No payback is reported for zero/negative savings. It excludes financing, maintenance, inflation and rate changes.

Automatic legacy Mass Save and federal 25C calculations are disabled for estimates. No eligibility is inferred from income-reference matching. Existing proposals are not rewritten. There is no automatic energy simulation, system sizing, financing calculation or household-income prediction in this feature.

`src/data/household-income.json` permanently stores all 108 source ZIP rows and 864 ranges, source pages, original labels, PDF SHA-256 and dataset version `pdf-reference-v1`. Its effective year/program are unknown and all ranges are labeled unverified. It is a reference range, not actual household income. The original PDF is not needed at runtime.

Lookup uses the property's site ZIP (supports ZIP+4) and town, never the owner's mailing ZIP. Known Boston postal/neighborhood labels can match Boston. Conflicting locations and source rows 01054/Everett, 01089/Springfield and 01090/Springfield require review and provide no range. Missing ZIP coverage and household sizes above eight provide no range and do not prevent a manually supported project estimate. No source location is silently corrected and no income range is extrapolated.

Each saved version retains the complete calculation inputs, source/assumption notes, verified incentive evidence, exact line-item pricing/margin/labor snapshot, pricing SHA-256, income-reference result/version, property snapshot/retrieval time, and method ID `manual-operating-costs-v1`. Future rule/data changes must increment their version identifiers; old snapshots remain unchanged.

## Verification and staging release checks

Local regression tests cover dataset integrity/matching, unit normalization, multifamily restrictions, pricing parity, manual-source validation, negative savings, missing migrations, authorization, organization scoping, source identity changes, current-pricing failures, history author lookup and optimistic-version/request-ID forwarding. An isolated browser preview with synthetic property data and simulated storage verified first save, reload/review, recalculation, old/latest comparison, separate unit histories, map tracking and desktop/mobile sizing. This preview did not execute PostgreSQL or write production records.

After applying 0010 in staging:

- Generate an estimate, reload, open it through Evaluated households, and verify saved inputs/author/timestamps.
- Recalculate with changed annual costs and changed catalog pricing; verify v1 remains unchanged and v2 uses current pricing.
- Try `Apt 2` then `#2`: there should be one household with multiple versions. `Unit B` should have its own history.
- Submit two stale edits from separate sessions: only the first should append; the other should ask to refresh. Retry a timed-out submission with its original request ID and confirm it does not append twice.
- Confirm direct authenticated/anon table writes and RPC execution are denied; check cross-organization read/write isolation and Viewer/pending/suspended membership restrictions.
- Confirm proposal drafts, saved proposals, contacts and lead activities are unchanged after estimate generation.
- Check both first-estimate and recalculated outlines, condos sharing a footprint, missing ZIPs, source lookup failure, removed equipment, zero/negative savings and missing-table behavior.

No migration, production deployment, or production financial record was created by the coding agent.
