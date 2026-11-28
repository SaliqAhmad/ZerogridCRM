# Massachusetts property explorer

Property Explorer starts with a single centered search field for towns, streets, and addresses. **Incoming inquiries** keeps the existing CSV import/export, review, qualification and archive flow. Parcel records do not become leads automatically and do not affect the inbox badge or pipeline totals.

## Enable saved prospects

1. Run `db/migrations/0009_property_prospects.sql` in your own Supabase SQL Editor, first in staging. This only adds a table/index. It does not change existing leads.
2. Keep the existing server-only `SUPABASE_SERVICE_ROLE_KEY` configuration. Never expose it through a `VITE_` variable. No new map API key is needed for the public MassGIS services used here.
3. Build and deploy normally. `APP_URL` remains the application's canonical origin; changing your application domain does not change the public parcel-service URLs.

Until SQL is applied, parcel exploration still works and the interface explains that saving is unavailable. Saved prospects are accessed only through authenticated server functions: `inbox.view` for reading, `inbox.qualify` for saving/removing, and also `leads.edit` for linking. Pending memberships and suspended organizations are rejected. The table has RLS enabled and no anon/authenticated grants; only the server's service role can access it.

## Data and map behavior

A confirmed address with one assessment opens directly in the property sidebar. Clicking a parcel opens its details when the click resolves to one assessment. Shared footprints and ambiguous matches keep the assessment picker available. The sidebar groups municipal heating and living-area details, MassGIS building information, and the full source records. On smaller screens it opens over the map.

### Address and street autocomplete

Start by searching for a town, address, or street, for example `Lowell` or `Heritage Dr, Woburn`. The explorer waits for a search before requesting property cards. Suggestions appear after three characters and a 300 ms pause. Town suggestions use a cached directory with no parcel geometry. The field supports keyboard and touch selection.

Public municipality metadata is cached for one hour in a bounded per-instance cache to avoid resolving the same town for every keystroke. The client caches suggestion responses for five minutes, cancels obsolete requests and hides results for old input immediately. Neither cache is required for correctness and neither stores CRM contacts. No new service key, database migration or deployment variable is needed for autocomplete.

The grid displays up to 24 cards on each numbered page in source street and address order. Each page can be retried independently. Open a card to zoom directly to its parcel. **Back to properties** restores the search, current page, scroll position, and keyboard focus. In the map, **Whole town** fits the municipality's boundary. Users still choose and verify the correct property or condo assessment before saving.

The explorer fits the workspace height on desktop, with an independently scrolling results/details panel. Smaller screens split the available map/results area vertically; very short screens retain a minimum usable workspace height. The Incoming inquiries workflow remains available.

### Town boundaries and visible parcels

- The map opens with the selected parcel and requests a buffered neighborhood. Panning within that area reuses loaded parcels and moving farther requests the new area. The map draws shared footprints once and fetches richer details on hover or click.
- The simplified OpenStreetMap basemap from [OpenFreeMap](https://openfreemap.org/) is clipped to the selected town. If the street layer does not render, the selected town can use MassGIS roads while the basemap retries.
- Heating fuel and property type filters apply to the loaded neighborhood and current results. The explorer filters each assessment separately, including units that share an outline. CRM filters use live, permission-checked records for the current results and visible neighborhood.
- Nearby properties lists the parcels in view. The assessment picker remains available for shared footprints such as condominiums. A failed search leaves the current town open.

- Public source: https://www.mass.gov/info-details/massgis-data-property-tax-parcels
- Feature service: https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0
- Address locator: https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/MASSMAPPER_COMPOSITE/GeocodeServer
- Town IDs/boundaries: https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/L3_FTP_Download/FeatureServer/0
- Street search geometry: https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/MassGIS_Roads_Hosted_Feature_Layer/FeatureServer/0

The selected property's Map view and Street View links open Google Maps. Street View uses the parcel center to find nearby imagery where Google has coverage.

### Monthly stored town maps

The statewide refresh keeps gzip-compressed town parcels in a private Supabase Storage bucket. Each snapshot version has a compact address catalog used for suggestions, search, and 24-card pages. Searches load the catalog, saved owner and heating-system files, and stored fuel from Supabase. Opening a card loads the exact parcel geometry, the official MassGIS assessment fields, and any verified municipal record from the same private bucket. CRM status continues to load from permission-checked CRM endpoints.

The weekly priority refresh processes Lowell, Boston (including Dorchester), Chelsea, and Everett in that order. Monthly town refreshes use the same MassGIS assessor archive importer. The importer matches the town, location, and assessment IDs, and publishes a completion marker after writing the matching records. A daily municipal catch-up runs bounded Lowell and Chelsea batches on alternating UTC dates. Boston's bulk assessment import records published heating equipment and only assigns Electric fuel when the official source confirms it. The city of Everett uses Patriot Properties, which needs a separately verified import for additional owner and heating coverage.

Apply [0046_town_parcel_snapshots.sql](../db/migrations/0046_town_parcel_snapshots.sql) in the target Supabase SQL Editor. The migration adds the snapshot index and private bucket. Set up the GitHub Actions environment `parcel-snapshots` with the `SUPABASE_URL` variable and `SUPABASE_SERVICE_ROLE_KEY` secret for that same project. One **Refresh MassGIS town parcels** run with the default **statewide** option seeds all 351 municipalities. The job reads MassGIS in record-ID ranges, checks the geometry against the source index, and stages compressed files by town. It then publishes up to two towns at a time. A retry skips towns already current.

The statewide schedule runs at 08:17 UTC on the first of each month once the workflow is on the default branch. After checking MassGIS, it indexes the current saved snapshots, including unchanged versions missing a catalog. Run **catalogs-only** to backfill the current saved snapshots without contacting MassGIS. Manual runs with **configured** coverage use `PARCEL_SNAPSHOT_TOWNS`, which defaults to `all` and accepts a comma-separated list of MassGIS town IDs for staging. Woburn is `347` and Lowell is `160`.

To validate the MassGIS download without writing to Supabase, install dependencies and run `node scripts/refresh-town-parcels.mjs --dry-run`. Set `PARCEL_SNAPSHOT_TOWNS=347` for a Woburn-only check. To seed a configured project from the command line, provide the same server-only environment variables and omit `--dry-run`. Keep the service-role key out of browser configuration.

For a local initial seed, set `PARCEL_SNAPSHOT_CACHE_DIR` to an existing writable directory to reuse downloaded geometry if the job is restarted. Checkpoints are tied to a single MassGIS source revision. They are temporary and can be cleared after the seed succeeds.

The importer skips unchanged source revisions. For newer revisions it verifies every requested parcel ID, checks that the source revision is still current, and compares the town content hash. It uploads files only for a changed town and publishes the new version after every upload succeeds. An incomplete download or upload leaves the previous version active. The snapshot bucket retains older versions so existing sessions can finish loading safely. Review storage usage as the list of towns grows.

### Parcel snapshot pilots

Zoomed-out map views use a compact town overview derived from the private parcel snapshot. **Whole town** counts properties across the selected municipality. **Search this area** follows the map view within that municipality and uses nearby parcel data at parcel zoom. Both apply the selected property type, recorded fuel, and visible CRM assignments. Numbered markers group nearby matches, and the count represents individual properties. Missing snapshots, limited parcel coverage, and missing heating-fuel records can make a count incomplete. A town without a usable snapshot can still use the viewport filters at parcel zoom.

After the regular refresh, `scripts/refresh-parcel-pilot.mjs` builds a property search index and geographic cells in the existing private bucket. It verifies the current MassGIS source revision and parcel identity before publishing each town. Set `PARCEL_PILOT_TOWN_IDS=160` to publish Lowell only, or leave it unset to refresh all pilot towns.

Mapbox clicks within Lowell try the private spatial snapshot first when the Lowell boundary is cached. A missing, empty, unreadable, or slow snapshot falls back to the statewide MassGIS point lookup. Lowell uses smaller geographic cells for point lookups and keeps all assessments in each cell. The property panel can show basic assessment fields from the first response while it loads supplemental data. Boston and Woburn retain their existing snapshot-enabled searches. Assignment and lead status continue through live permission-checked CRM endpoints.

General viewport and point queries have a 15-second upstream timeout, and complete property or street scope searches have a 30-second deadline. The server reads up to two pages of 500 assessments per viewport and up to 50 assessments per point. Scope construction paginates road and assessment records in batches of 500, up to a limit of 5,000. A truncated, failed, or incomplete scope leaves the previous scope in place. The deployment must allow server requests to the MassGIS parcel, road, town and locator endpoints.

Search requires an official town name and a full address/street name or an exact MAP_PAR_ID / PROP_ID / LOC_ID. The server resolves the municipality first. Address search uses the public MassMapper locator (no paid geocoder or API key), accepts only candidates scored at least 90, then verifies assessor address/footprint matches. Geocoding alone does not establish ownership or a confirmed parcel. Geocoder responses are not stored in Supabase; saved snapshots come from the parcel service. Exact parcel-ID searches are constrained by municipality ID and extent. Unknown street aliases and inconsistent municipal records can require a more specific address or manual property confirmation; the app does not substitute a guessed neighborhood. Land-use groups are broad prefixes: 1 residential, 3 commercial, 4 industrial, everything else Other. These are not qualification scores. Colors represent returned assessment records. The map draws a mixed-category condominium footprint once under Other.

Selecting a point lists all returned assessments so condominium units remain separate. Saved identity uses town + LOC_ID + PROP_ID; records missing these fields cannot be saved. OBJECTID is only used for a fresh source lookup. Saving verifies the expected assessment key against the current source to detect republished/reassigned OBJECTIDs. Saving twice preserves the original snapshot and CRM link. A subsequent snapshot refresh/identifier reconciliation job is outside this first release.

Saved properties retain their source timestamp and assessment FY. Public owner data may be outdated; boundaries are not survey authority. Lot size is shown with its original units. Assessed value never populates CRM estimated deal value. Public records have no owner email/phone fields. Add contact information through the existing lead workflow, then link that lead from the saved-property panel. Linking does not overwrite contact data, duplicate a lead or qualify it. Deleting a saved property preserves its linked CRM lead.

## Release checks

- Browse, select and search representative residential/commercial properties and condominium units in your operating towns.
- Test a dense area with truncated results, missing fields, zoom-out behavior and upstream outage/retry.
- Verify mobile layout, keyboard results selection, map resizing, attribution and slow connections/WebGL failure.
- Apply SQL in staging; save the same property twice, reload, link/unlink an existing lead, remove a prospect and verify the lead remains.
- Confirm Viewer cannot save/link/remove, pending/suspended members are denied and one organization cannot access another organization's saved property or lead.
- Verify Incoming inquiries still supports CSV, qualification, archive and timelines.
- Verify property/street scope survives parcel clicks, land-use changes and saved-list navigation; failed searches retain the prior scope; clear restores general browsing. Check both ends of long/curved streets, border roads, rear lots, condo units and mobile resizing. Confirm outside-area dragging/zooming works while clicks cannot open unrelated records or request new parcels.

No production SQL is applied by the coding agent. No existing production records are created/updated by local tests. Bulk prospect imports, contact enrichment, automatic address matching and new-lead conversion remain later phases.

### Verified locally

The isolated UI preview used the actual map and live MassGIS adapter with CRM writes disabled. Parcel rendering, result selection, full-address lookup and highlighting were checked against public Chelmsford records. The saved-prospect migration and real authenticated database writes still require the staging checks above; mocked regression tests do not replace those checks.

To roll back the interface, revert the feature commit. The additive table can remain safely unused; removing it is not required for a UI rollback.

## Lowell and Chelmsford assessor pilot

Selecting an assessment in either municipality loads its public Vision assessor card in the property panel. Heating fuel and type are displayed per building section. **Full assessor record** expands the card's published tables and links to available photos, sketches, and the source card. Assessor-reported equipment should be confirmed before using it in an estimate.

The pilot uses the towns' [Lowell assessor database](https://www.lowellma.gov/154/Assessors) and [Chelmsford assessor database](https://www.chelmsfordma.gov/502/Maps-Property-Info). The public [MassGIS parcel schema](https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0) lacks heating fields. A published municipal API or bulk feed with those fields could not be verified. The public Vision address lookup and HTML cards can change independently of the CRM. Confirm supported access and reuse terms with the municipality or Vision before expanding beyond the pilot.

Only an authenticated workspace user with Pre-Leads access can request a card. The server rechecks the MassGIS assessment and requires agreement on the municipality, assessment ID, and full situs address, including a unit where present. If those values differ or more than one card matches, the panel offers the municipal search link. Missing assessor data leaves the MassGIS overview available.

Requests run on demand, with a short in-memory cache and no new database migration. The integration doesn't populate estimate inputs or modify saved property records.
