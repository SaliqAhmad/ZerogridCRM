# Household assignment and estimate handoff

## What changed

- Saved estimates show living area, total rooms, bedrooms and year built in a responsive summary above the recommendation. Living area comes from an unambiguous assessor value or MassGIS residential area, never gross building area. Missing/conflicting room counts stay “Not reported”; separate buildings are not silently combined. Unit estimates disclose that assessor counts describe the building/property.
- A selected single-family property can be assigned directly. The selection basket remains available for multiple properties; unit entry is shown only for multifamily properties.
- Household assignment accepts up to 20 Sales users and divides unique households evenly, retaining one accountable owner per household and the existing activity/notification/access model.
- An address search resolved as a **street** exposes **Assign street** beside its search-area controls. The server fetches the complete street result, checks existing CRM identities and presents a preview. Street assignment is capped at 500 households and rejects truncated/address-only searches. Known multifamily units can be assigned; unidentified units require individual review. Converted Leads, archived inquiries and ambiguous matches are excluded.
- Street previews use stored town catalogs when available. Numeric street-name variants are merged only when the same town also records the plain street with a recognized suffix. Confirmation verifies new household snapshots against the expected parcel key and eligibility. Refresh the preview if records changed.
- A street confirmation rechecks the preview and saves all owner groups in one transaction. Concurrent conversions, changed owners or newly linked properties cause a refresh request rather than reassignment from stale information.
- Converting an assigned Explorer household now finds its existing CRM record through property/unit identity, preserving the ID and estimate history. An Interested household can convert without an estimate when the required contact and workflow details are supplied. When a saved estimate is used, the selected estimate option's typical customer installation price, before incentives, supplies the Lead value. Manual estimates use their installed price. Savings and wholesale costs are not used as Lead values.
- Existing Leads with missing values are backfilled only when a matching saved estimate provides a valid price. Existing recorded values are preserved. Editing a Lead without supplying a value no longer clears its saved value.

## Database setup

Run these files in the Supabase SQL Editor, in order, after migration 0028:

1. `db/migrations/0029_household_handoff_values.sql`
2. `db/migrations/0030_street_sales_assignment.sql`

Both are additive and rerunnable. They preserve users, records, estimate versions and workflows. Migration 0029 updates only missing Lead values with known estimate prices. New batch/match functions are callable only by the service role; application endpoints authenticate and require Admin access, and the database assignment routine also validates the actor and owners. Existing single-owner assignment remains available before 0030; new street/team actions report missing setup explicitly.

No migrations were applied to the live database as part of this work.

## Verification

- Unit tests cover source facts, ambiguous/multiple buildings, deterministic even allocation, deduplication, batch limits, incomplete street results, excluded records, missing setup and stale preview fingerprints.
- `node.exe scripts/validate-household-handoff.mjs` executes the actual migrations in a local PostgreSQL-compatible fixture alongside the existing assignment/RLS regression suite. It checks same-record conversion, selected-option value, history retention, retry preservation, missing-value backfill, organization isolation, atomic rollback, stale street guards and service-only access.
- `node.exe scripts/check-mobile-layouts.mjs` uses synthetic CRM data to exercise the summary and street picker across nine mobile/tablet/desktop viewports, including team allocation and confirmation. It also retains the existing navigation, income chart, dashboard, dialog and chat checks.
- Type checking, lint, production build, public-asset boundaries and server authentication inventory are checked separately. Live GIS availability and production user sessions still need acceptance testing after the migrations and deployment.
