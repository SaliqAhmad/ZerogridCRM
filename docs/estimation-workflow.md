# Property estimation

## Deployment

Apply `db/migrations/0022_estimate_archive_guard.sql` in the Supabase SQL Editor
after migrations through 0021, then deploy the application. It adds an archive
guard to all estimate-version inserts, including the older manual save path.
It does not delete or rewrite data. Existing unique `(org_id, parcel_key, unit_key)`
storage already reserves the same household identity while archived.

## Identity and history

An estimate is one household container per organization, assessment and canonical
unit. Opening the same assessment/unit reuses it. Recalculations and saved package
selections append versions, with expected-version concurrency checks and request
IDs for retries. Archive does not free the identity; restore to revise, or use
the existing confirmed permanent-delete action. Permanent deletion preserves
linked Leads. Existing building screenings retain their separate building scope;
they are not silently attributed to an apartment.

## Recommendations and corrections

Known property inputs prefill the correction editor. Original GIS and assessor
records remain in the saved snapshot; corrections and their source note are
stored separately and carried forward during recalculation.

The default prioritizes retaining existing heating. Recorded gas forced-air
systems get a conditional heat-pump/coil addition, excluding a replacement
furnace. Ductless supplemental candidates avoid assuming reusable ducts.
Within those candidates, modeled coverage ranks first, installed cost second.
Without supported modeling, the least-cost available candidate is explicitly a
provisional budget option, not a size determination; savings remain unavailable.
Missing catalog components exclude the entire package.

Whole-home replacement is a separate design alternative. No existing partial-
coverage scenario is relabeled as a validated whole-home system. Manual J,
distribution design, compatible matched equipment and site scope are required
before a final whole-home package can be priced. Electrical-panel upgrades,
water heaters and oil-tank removal are not silently included.

Selections are saved from authoritative stored option snapshots, without
refetching GIS or repricing. Recalculation refreshes prices and retains the
chosen package if still available. Previewing another option blocks export until
saved; historical versions can export their saved choice. Old records without
a recommendation are not assigned the first catalog package automatically.

## Income screening and lead handoff

The estimation page shows a household-income screening card alongside the saved
system and financial highlights. The ZIP/town reference comes from the reusable
PDF dataset, marked unverified. Household size is optional, is never inferred
from property units, and can be saved/cleared as a new estimate version. Saving
size uses the existing atomic version RPC without refetching GIS or changing
equipment prices. Recalculation retains the saved size and refreshes the reference.

The displayed result is **Qualification not confirmed**, including when a ZIP
has a matching reference range. The source does not establish a current Turnkey
cutoff, verified actual household income, or complete eligibility. Missing ZIP
coverage, conflicting locations, and unsupported sizes do not imply ineligibility.
The panel links to official Mass Save verification information rather than
claiming approval or applying an incentive.

Move to Leads defaults to General Rebates in both the inquiry and estimation
dialogs, and in the corresponding server input defaults. Users can still choose
Turnkey or another configured workflow explicitly. The workflow choice does not
certify eligibility. No new SQL migration is required for the JSON screening data.

## PDF

PDF exports use the selected saved option, retail equipment pricing from the
shared proposal margin helper, labor, allowances and supported savings figures.
Supplier costs and margin percentages are not printed. Source limitations and
model assumptions remain concise. No browser printing or browser-added URL
headers are used. Existing internal routes and table names remain compatible;
user-facing terminology is Property Estimation / Estimates.

## Verification

Run `npm run typecheck`, `npm test` and `npm run build`. After applying SQL,
verify with an authenticated workspace: open from Explorer and Incoming Queries;
reopen the same unit; save an alternative; compare history; archive and attempt
creation again; restore and revise; export PDFs; and verify permanent deletion
leaves linked Leads intact. Live SQL and authenticated browser checks require
the destination project and a signed-in session.
