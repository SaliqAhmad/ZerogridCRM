# Massachusetts property explorer

Pre-Leads opens Property Explorer with a statewide Massachusetts map and search above it. **Incoming inquiries** keeps the existing CSV import/export, review, qualification and archive flow. Parcel records do not become leads automatically and do not affect the inbox badge or pipeline totals.

## Enable saved prospects

1. Run `db/migrations/0009_property_prospects.sql` in your own Supabase SQL Editor, first in staging. This only adds a table/index. It does not change existing leads.
2. Keep the existing server-only `SUPABASE_SERVICE_ROLE_KEY` configuration. Never expose it through a `VITE_` variable. No new map API key is needed for the public MassGIS services used here.
3. Build and deploy normally. `APP_URL` remains the application's canonical origin; changing your application domain does not change the public parcel-service URLs.

Until SQL is applied, parcel exploration still works and the interface explains that saving is unavailable. Saved prospects are accessed only through authenticated server functions: `inbox.view` for reading, `inbox.qualify` for saving/removing, and also `leads.edit` for linking. Pending memberships and suspended organizations are rejected. The table has RLS enabled and no anon/authenticated grants; only the server's service role can access it.

## Data and map behavior

A confirmed address with one assessment opens directly in the property sidebar. Clicking a parcel opens its details when the click resolves to one assessment. Shared footprints and ambiguous matches keep the assessment picker available. The sidebar groups municipal heating and living-area details, MassGIS building information, and the full source records. On smaller screens it opens over the map.

### Address and street autocomplete

Search above the map by town name, a full address, or street plus town, for example `Lowell` or `Heritage Dr, Woburn`. Town, address, and street suggestions appear after three characters and a 300 ms pause. Town suggestions use a cached directory with no parcel geometry. Within a town, unqualified addresses and streets can reuse that town. The field supports keyboard and touch selection.

Public municipality metadata is cached for one hour in a bounded per-instance cache to avoid resolving the same town for every keystroke. The client caches suggestion responses for five minutes, cancels obsolete requests and hides results for old input immediately. Neither cache is required for correctness and neither stores CRM contacts. No new service key, database migration or deployment variable is needed for autocomplete.

Selecting a town opens its first neighborhood and starts fetching visible properties. Zooming into a town from the statewide map also selects it and loads properties around that location. Street and address matches open at their location. **Whole town** fits the municipality's boundary. If a composite-locator suggestion token returns no candidates, the server retries the same full label once without the token, within the existing timeout. Users still choose and verify the correct property or condo assessment before saving.

The explorer fits the workspace height on desktop, with an independently scrolling results/details panel. Smaller screens split the available map/results area vertically; very short screens retain a minimum usable workspace height. The Incoming inquiries workflow remains available.

### Town boundaries and visible parcels

- The CRM renders Massachusetts with a simplified OpenStreetMap basemap from [OpenFreeMap](https://openfreemap.org/) and MassGIS municipal and parcel boundaries. The statewide map shows municipal outlines and a few place labels. Street names, buildings, and parcels appear as the map zooms in. Results open beside the map or in a bottom panel on smaller screens.
- Streets and parcels load independently. The basemap requests tiles for the current view directly from `tiles.openfreemap.org`, over HTTPS, without a key. The statewide view doesn't request individual parcels. At neighborhood zoom, the CRM clips parcel requests to the selected town's extent. If the OpenStreetMap layer does not render, the selected town can use MassGIS roads while the basemap retries.
- The Heating fuel filter is available above the map and applies to the map and results. Other property and CRM filters operate on the current results or visible area.
- Nearby properties lists the parcels in view. The assessment picker remains available for shared footprints such as condominiums. A failed search leaves the current town open.

- Public source: https://www.mass.gov/info-details/massgis-data-property-tax-parcels
- Feature service: https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0
- Address locator: https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/MASSMAPPER_COMPOSITE/GeocodeServer
- Town IDs/boundaries: https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/L3_FTP_Download/FeatureServer/0
- Street search geometry: https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/MassGIS_Roads_Hosted_Feature_Layer/FeatureServer/0

The selected property's Map view and Street View links open Google Maps. Street View uses the parcel center to find nearby imagery where Google has coverage.

### Monthly stored town maps

The statewide refresh keeps gzip-compressed town parcels in a private Supabase Storage bucket. The stored snapshots feed the Boston and Woburn pilot's map, search and property detail indexes. Property Explorer requests pilot cells at neighborhood zoom and uses town-scoped MassGIS queries elsewhere.

Apply [0046_town_parcel_snapshots.sql](../db/migrations/0046_town_parcel_snapshots.sql) in the target Supabase SQL Editor. The migration adds the snapshot index and private bucket. Set up the GitHub Actions environment `parcel-snapshots` with the `SUPABASE_URL` variable and `SUPABASE_SERVICE_ROLE_KEY` secret for that same project. One **Refresh MassGIS town parcels** run with the default **statewide** option seeds all 351 municipalities. The job reads MassGIS in record-ID ranges, checks the geometry against the source index, and stages compressed files by town. It then publishes up to two towns at a time. A retry skips towns already current.

The statewide schedule runs at 08:17 UTC on the first of each month once the workflow is on the default branch. Manual runs with **configured** coverage use `PARCEL_SNAPSHOT_TOWNS`, which defaults to `all` and accepts a comma-separated list of MassGIS town IDs for staging. Woburn is `347`.

To validate the MassGIS download without writing to Supabase, install dependencies and run `node scripts/refresh-town-parcels.mjs --dry-run`. Set `PARCEL_SNAPSHOT_TOWNS=347` for a Woburn-only check. To seed a configured project from the command line, provide the same server-only environment variables and omit `--dry-run`. Keep the service-role key out of browser configuration.

For a local initial seed, set `PARCEL_SNAPSHOT_CACHE_DIR` to an existing writable directory to reuse downloaded geometry if the job is restarted. Checkpoints are tied to a single MassGIS source revision. They are temporary and can be cleared after the seed succeeds.

The importer skips unchanged source revisions. For newer revisions it verifies every requested parcel ID, checks that the source revision is still current, and compares the town content hash. It uploads files only for a changed town and publishes the new version after every upload succeeds. An incomplete download or upload leaves the previous version active. The snapshot bucket retains older versions so existing sessions can finish loading safely. Review storage usage as the list of towns grows.

### Boston and Woburn pilot

After the regular refresh, `scripts/refresh-parcel-pilot.mjs` builds a property search index and geographic cells in the existing private bucket. It verifies the current MassGIS source revision and parcel identity before publishing each town. In Woburn and Boston, the browser caches parcel blocks by snapshot version, loads visible blocks first and warms one nearby ring in the background. Existing blocks remain visible while missing blocks load. Results and CRM or fuel lookups use the current view. Search, hover and map clicks reuse the stored assessments. Assignment and lead status continue through live permission-checked CRM endpoints. The existing viewport request uses MassGIS when a pilot has not been published for a town.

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
