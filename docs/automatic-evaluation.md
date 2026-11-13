# Automatic evaluation

## Review and PDF refinements

The loading screen tracks the evaluation request and authoritative saved-version read. Save completion no longer waits for unrelated workspace invalidations. The page hides the property grid while work is pending. Reopening history uses five-version pages, avoids focus-triggered refetches, and requests company branding separately from the full equipment catalog.

The results view presents one selected heating option at a time. Unavailable metrics are omitted, with missing information collected in a review list. Review / correct property inputs allows residential area, heating fuel and heating type to be supplied with a confirmation source. Corrections create a new version, retain original source snapshots, and carry forward into later recalculations.

Review & export PDF allows the reviewer to select an option, add missing information, or continue with available data. PDFs are generated on demand with dynamically imported jsPDF. This removes the hidden duplicate document trees and browser-generated URL/title headers. Documents use repeated brand headers, financial rows, equipment sections, disclosed assumptions and page footers. Existing manual versions also use direct PDF export after review. The PDF can be printed from a PDF viewer.

These refinements use the existing migration 0021 and require no additional schema changes. Live authenticated database and browser validation should follow deployment. Automated checks cover source corrections, persistence failures, financial ranges and PDF content. The generated sample PDF was rendered for visual review.

Dependency audit on 12 November 2026 also flagged existing critical advisories for [MapLibre DOM sanitization](https://github.com/advisories/GHSA-jrc7-96c5-q579) and [shell-quote command quoting](https://github.com/advisories/GHSA-pqg4-j6r4-53mv). Dependency remediation remains a separate deployment review item.

The dedicated evaluation page now starts a preliminary heating screen automatically for a new matched property. Incoming inquiries automatically attach a single unambiguous address match. Multiple assessments or missing addresses remain visible for review. Existing saved evaluations reopen their latest version. Recalculate explicitly appends a version.

## Deployment

Run `db/migrations/0021_automatic_evaluation_status.sql` in your Supabase SQL Editor after the earlier migrations through 0020. This adds an atomic automatic-save wrapper and a `needs_review` queue status. It uses existing estimate household and history tables. The save wrapper locks the intake and household in the same order as existing saves and deletion, checks archive state, and delegates to the existing append/finish functions. Only the service role may execute it. The server checks organization membership and evaluation permissions first.

Until the migration is applied, attempted automatic saves display an actionable message. Existing manual history remains readable. No new environment variables are required. Deploy the latest application after applying SQL. A signed-in staging check must verify both entry points, save/reopen, concurrent recalculation, archive handling and PDF output against the actual database.

## Reference data and calculation

`src/data/ma-heating-reference.json` contains 6,656 successful simulated single-family Massachusetts baseline homes from ResStock 2025 Release 1 using AMY2018 weather. Demographic and income fields were excluded. The source URL and archive SHA-256 are included. Regenerate with the standard-library-only command `python scripts/build-evaluation-reference.py <downloaded MA_upgrade0.csv.gz>`. The upstream file is a tar.gz archive despite the filename. The builder reads its CSV without extracting archive paths to disk.

The reference is imported only by server generation. Match detached homes by heating fuel, area within 0.65–1.5 times the subject area, and vintage within 25 years when known. Hydronic properties use boiler references. Prefer Middlesex County with at least 50 matches, otherwise expand to Massachusetts. At least 50 records and an effective weighted sample of 50 are required for energy figures. Area preference is a single assessor living-area field, MassGIS residential area, then explicitly labeled building-area proxy. Condominiums, ambiguous units, shared buildings and locations outside the two-town pilot receive a saved screening with the unsupported energy figures unavailable.

### Seasonal screening assumptions

This release uses annual comparable-home heating demand and seasonal sensitivity scenarios. Detailed temperature-bin dispatch and matched-system performance simulation remain future model improvements. The UI and saved result identify the current method as `automatic-heating-screen-v1`.

- Seasonal COP sensitivity is 2.0, 2.5 and 3.0. These are scenario assumptions, not measured performance for the selected home or a manufacturer's matched-system prediction.
- Supplemental heating coverage is assumed at 25%, 35% and 50%. Multi-zone and dual-fuel coverage is assumed at 50%, 65% and 80%. Each is capped by nominal package capacity divided by the comparable scaled peak load. This is a screening coverage proxy, not a calculated annual dispatch fraction.
- Existing fuel and electrical heating consumption are repriced using explicit Massachusetts reference prices. Proposed heat-pump electricity uses comparable delivered heating demand divided by assumed COP. Existing heat supplies the residual demand. New-furnace dual-fuel scenarios use a stated 97% furnace assumption.
- Results show weighted 10th, 50th and 90th percentiles across the sampled scenarios. These represent scenario spread, not calibrated prediction intervals for the individual property. Savings are calculated within each scenario before percentiles, preserving the pairing between baseline and proposed costs.
- Costs cover heating only. Cooling, water heating, solar credits, incentives, discounts, financing and future escalation are excluded. Zero or negative savings remain visible. Payback is withheld if the lower savings range is nonpositive.

The suggested option prioritizes the highest modeled coverage in a compatible family, then lower estimated cost. Gas forced-air records prioritize new-furnace dual-fuel scenarios. Other supported properties show conditional multi-zone scenarios. Exact zone layouts, equipment combinations, ducts and site suitability still require verification.

## Commercial defaults

Seven package candidates and exact item quantities are in `src/lib/automatic-evaluation.ts`. Generation uses the organization's current catalog, cost overrides, margin and labor rate. A package with a deleted component is omitted completely. Quantities and catalog labor match the proposal setup prepared in the research plan.

Installation allowance ranges are explicit preliminary business assumptions adopted for the automatic screen. They cover additional electrical work, permits, materials and commissioning. The upper estimate also adds one additional set of catalog labor hours. These allowances were selected during implementation because the supplied proposal documents one central project and does not establish installation budgets for every package.

| Scope | Additional allowance before additional labor |
| --- | --- |
| Bosch single-zone wall system | $1,500–$3,500 |
| Fujitsu two-zone scenario | $2,500–$5,500 |
| Fujitsu three-zone scenario | $3,000–$6,500 |
| Fujitsu four-zone scenario | $3,500–$7,500 |
| Bosch new-furnace dual-fuel system | $3,500–$7,500 |

Exact Fujitsu head combinations remain conditional. Installation ranges are budget assumptions and require validation against completed jobs. Standard and complex project costs should later replace these allowances with measured business data. Catalog add-ons are not silently added on top of included allowances.

Reference prices are versioned as `ma-reference-rates-2026-11-12`. Electricity is $0.3041/kWh from the 2025 MA residential average. Gas is $25.06/Mcf converted using an assumed 1,037 Btu/cu ft. Oil is $6.176/gallon and propane $3.812/gallon from 2 November 2026 MA residential data, excluding taxes. Average tariffs, seasonal variation, fixed charges and taxes differ from marginal household bills. The result saves the exact rates and source links. These are dated reference scenarios rather than live tariff detection.

## Saved history and documents

The common JSON version storage holds distinct automatic and manual payloads. Legacy manual results keep their existing inputs, financials and proposal-styled document. Automatic results save all options, current prices, quantities, allowances, model/data versions, reference record IDs, assumptions, missing-data reasons, assessor/property snapshots, rates and author metadata. Reopening performs no recalculation. Stable request IDs recognize retries, and optimistic version checks reject stale recalculation. Initial concurrent opens reuse an already-saved household version instead of appending a duplicate. Inquiry linking and append run through one transaction.

Saved versions can be compared from Evaluation history. Each automatic version has a proposal-branded PDF print/download action using its saved figures and assumptions. Archive/restore, permanent deletion of archived evaluations and Move to Leads continue through the existing household associations. Applying 0021 makes incomplete saved screenings appear as Needs review in the central list.

## Validation limits

Regression tests exercise financial ranges, source gaps, unit identity, pricing overrides, missing components, weighted matching, negative savings, permissions, organization scoping, transactional saves, duplicate reuse, retries and archive/stale checks. Production scientific accuracy requires calibration against more Manual J reports, installed systems and bills. The supplied proposal remains an example with account-specific solar and tariff assumptions. Its displayed payback needs reconciliation before becoming an exact test benchmark.
