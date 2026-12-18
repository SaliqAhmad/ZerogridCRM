# Massachusetts property explorer

Open **Sales → Households** to review assignments or **Property Explorer** for the map. Legacy Incoming inquiries links open Households. Browsing a parcel does not create a lead.

## Field sales

- Sales needs browser location permission to open the map. Once granted, the visible Sales workspace attempts to share a fresh position every three seconds, including on other CRM screens. Only Admin and Super Admin in that workspace can view live positions and destinations. A fix outside the Massachusetts map bounds clears the shared position. Hidden tabs pause publishing. Live results exclude fixes after 45 seconds without an update.
- Choose **Start tracking** on an eligible assignment to open walking directions and visit actions. Converted, declined and blocked homes are excluded. Pan to pause camera follow, recenter to resume, or use the route overview. If routing fails, the straight-line estimate does not describe a walkable path. Ending directions clears the route on the next successful position update. Location sharing continues while the workspace is visible and permission remains granted.
- Sales can advance outreach. An Admin moving a household back must confirm. With migration 0065, a rollback or reassignment discards the unfinished interval and restarts timing. Completed intervals and activity history remain. Team Performance averages completed intervals and measures conversion from a known assignment or reset time. For existing assignments, status timing starts at migration and a matching assignment event can supply the conversion baseline.
- Apply [0065 after 0064](../db/migrations/README.md) for live routes, timing and the database rollback guard. With only 0064, admins can still see positions. The territory toolbar and built-in Sales simulator have been removed. See [field checks](staging-browser-checks.md#sales-location-routes-and-outreach-timing) for remote QA.

## Enable saved prospects

1. Run `db/migrations/0009_property_prospects.sql` in your own Supabase SQL Editor, first in staging. This only adds a table/index. It does not change existing leads.
2. Keep the existing server-only `SUPABASE_SERVICE_ROLE_KEY` configuration. Never expose it through a `VITE_` variable. No new map API key is needed for the public MassGIS services used here.
3. Build and deploy normally. `APP_URL` remains the application's canonical origin; changing your application domain does not change the public parcel-service URLs.

Until SQL is applied, parcel exploration still works and the interface explains that saving is unavailable. Saved prospects are accessed only through authenticated server functions: `inbox.view` for reading, `inbox.qualify` for saving/removing, and also `leads.edit` for linking. Pending memberships and suspended organizations are rejected. The table has RLS enabled and no anon/authenticated grants; only the server's service role can access it.

## Data and map behavior

A confirmed address with one assessment opens directly in the property sidebar. Clicking a parcel opens its details when the click resolves to one assessment. Shared footprints and ambiguous matches keep the assessment picker available. The sidebar groups municipal heating and living-area details, MassGIS building information, and the full source records. On smaller screens it opens over the map.

### Neighborhood cache

Boston, Lowell and Woburn use small geographic cells for published snapshot views of up to 64 cells. Edge cells cover only the requested bounds. Adjacent views reuse matching coverage and merge by assessment ID so units sharing one outline remain distinct. After a pan pauses for 600 ms, Explorer can prefetch up to eight cells ahead. It skips background tabs, offline connections, data saver and 2G.

Memory entries last five minutes. IndexedDB entries are scoped to workspace, user and town and expire after 24 hours. They include parcel geometry, street addresses and assessment facts. Owner names, mailing addresses, saved assessments, CRM records and GPS data stay out of this store. A reload checks server access and the published snapshot version before reusing stored data. A changed version triggers a full response. Slow or unavailable browser storage falls back to network reads. Large views, live MassGIS data and truncated responses bypass persistent caching.

### Phase 4 startup and filtering

On explicit Property Explorer navigation, a saved workspace ID lets the browser start the municipality and neighborhood queries alongside the session summary. Each endpoint still authorizes the signed-in user. Both requests reuse the same query keys as the mounted map.

The three pilot towns have a private `startup-v1.json.gz` under each published pilot version. It contains all assessments intersecting the default neighborhood plus a short pan buffer. After a pilot refresh run `node --env-file=.env scripts/refresh-parcel-startup.mjs --publish` with trusted server credentials. Omit `--publish` to validate without uploading. The publisher verifies the base revision, pilot version, object IDs and readback. The workflow runs it after the pilot refresh. Older versions remain intact. A missing or invalid file or a view outside coverage uses the original cells. Version checks and household permissions still apply.

For filters over 40 keys, optional migration `0066_explorer_assignment_filter.sql` joins visible leads, estimate households and prospects in one database call per batch of up to 800. It uses caller permissions and row-level security. Missing-function errors use the earlier query batches. Other errors stop the filter. Apply the migration in the target Supabase SQL Editor and test Sales and manager results before relying on the reduced query count.

### Private vector preview

Phase 3 is restricted to Lowell (town 160) in the publisher, server and browser. The local app is enabled. Other deployments default to off. The scheduled refresh workflow requests Lowell tiles. For a manual refresh, verify the Lowell base revision and set `PARCEL_PILOT_TOWN_IDS=160` and `PARCEL_VECTOR_TILES=1` when running `scripts/refresh-parcel-pilot.mjs` against that environment. This writes versioned private files and updates the pilot manifest. Use the same flag on the CRM server and build the client with `VITE_PARCEL_VECTOR_TILES=1`. Disable the server flag to stop tile reads without deleting files.

The publisher builds zoom 15 vector tiles from residential boundary lines with no assessment attributes. A cold viewport can stream up to 12 tiles inside the same authenticated response. Full data starts first. After 75 ms, a pending request can also read outline tiles. The manifest includes the four initial Lowell tiles (128 KB combined budget) so the startup view needs no separate tile downloads. Other areas use versioned files. The browser decodes them into a temporary Mapbox line layer for unfiltered area views. Counts, selection, unit details and CRM actions continue to use the full data. Failed or missing tiles leave the usual flow intact. Check for streaming support on the deployment and compare time to visible outlines and complete data separately. Extra bucket reads and storage may incur costs.

### Address and street autocomplete

Start by searching for a town, address, or street, for example `Lowell` or `Heritage Dr, Woburn`. The explorer waits for a search before requesting property cards. Suggestions appear after three characters and a 300 ms pause. Town suggestions use a cached directory with no parcel geometry. The field supports keyboard and touch selection.

Public municipality metadata is cached for one hour in a bounded per-instance cache to avoid resolving the same town for every keystroke. The client caches suggestion responses for five minutes, cancels obsolete requests and hides results for old input immediately. Neither cache is required for correctness and neither stores CRM contacts. No new service key, database migration or deployment variable is needed for autocomplete.

The grid displays up to 24 cards on each numbered page in source street and address order. Each page can be retried independently. Open a card to zoom directly to its parcel. **Back to properties** restores the search, current page, scroll position, and keyboard focus. In the map, **Whole town** fits the municipality's boundary. Users still choose and verify the correct property or condo assessment before saving.

The explorer fits the workspace height on desktop, with an independently scrolling results/details panel. Smaller screens split the available map/results area vertically; very short screens retain a minimum usable workspace height. Return to Households to review outreach.

### Town boundaries and visible parcels

- The map opens with the selected parcel and requests a buffered neighborhood. Panning within that area reuses loaded parcels and moving farther requests the new area. The map draws shared footprints once and fetches richer details on hover or click.
- Mapbox is the only basemap. Configure a URL-restricted VITE_MAPBOX_PUBLIC_TOKEN at build time. Map and directions requests can count toward provider usage. MassGIS and municipal assessors supply parcel boundaries and property details. The household preview loads only on request and offers satellite and streets views. Test a denied style request and retry before release.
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

**Search this area** follows the Mapbox viewport across town borders. **Whole town** stays scoped to one municipality. Street searches and team tracking retain their own views. A viewport inside the initial municipality needs no statewide boundary lookup. On crossing a boundary the client fetches the Massachusetts town polygons (lossless gzip with a plain fallback for browsers without DecompressionStream), caches them per workspace and account, then intersects them locally after 180 ms of settled movement. The center town takes priority and supplies the town for unqualified address searches. Up to two background reads run concurrently, and moving away cancels queued work.

At zoom 15 or above, nearby parcels use the existing buffered query and pilot cache, with additional reads clipped to neighboring municipalities. For small residential views up to 0.025 degrees on each axis, the live MassGIS fallback queries the spatial envelope and the server checks town identity after pagination. A slow or failed primary detail request can display compact saved markers while boundaries are unavailable. The delay is 350 ms for live-only towns and 2.5 seconds for snapshot pilots. The server reuses complete live viewport responses up to 500,000 characters for 60 seconds, capped at 16 entries keyed by organization, user, town and bounds. Authorization runs on every request. Intentional startup prefetch has its own 30-second timeout so mounting the map can reuse the request. Normal pan requests retain cancellation. These markers are separate from the Lowell vector outline pilot. Zoomed-out views group nearby residential footprints and retain authorized CRM and fuel filters. A missing compact overview never triggers full-town chunk downloads for a neighboring town.

More than 16 visible municipalities switches the unfiltered Admin map to an approximate residential grid with no CRM fields. Selecting a grid marker zooms into its area. Filtered, assignment-only and fallback views prioritize the nearest 16 municipalities and indicate limited coverage. Zoom in for detailed results.

**Private overview maintenance**. Run `node --env-file=.env scripts/backfill-town-overviews.mjs` to validate missing compact files from stored snapshots. Use `PARCEL_SNAPSHOT_TOWNS` for a comma-separated subset. Add `--publish` to write only missing versions after validating town identity, count and manifest, then verify readback. Run `node --env-file=.env scripts/build-statewide-overview.mjs --publish` after all 351 compact files are available. The aggregate contains only counts per 0.02-degree cell and is keyed by the ordered snapshot versions and record counts. The scheduled refresh rebuilds it after town updates. The server rechecks the revision after one minute and the client caches the grid for five minutes.


After the regular refresh, `scripts/refresh-parcel-pilot.mjs` builds a property search index and geographic cells in the existing private bucket. It verifies the current MassGIS source revision and parcel identity before publishing each town. Set `PARCEL_PILOT_TOWN_IDS=160` to publish Lowell only, or leave it unset to refresh all pilot towns.

For a Boston-only repair, first compare the base revision to MassGIS. If they agree, only the pilot needs a refresh. Set `PARCEL_PILOT_TOWN_IDS=35` and `PARCEL_VECTOR_TILES=0` for the pilot publisher. Newly generated manifests record the base version. The publisher rechecks the version and revision before switching the manifest. Boston reads verify freshness against the base in parallel with the manifest download and fall back to MassGIS if verification fails. Allow up to 60 seconds for the server manifest cache, then run the [read-only benchmark](staging-browser-checks.md#mobile-property-explorer) with `--town=35`.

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
- Confirm users without the required permissions cannot save/link/remove, pending/suspended members are denied and one organization cannot access another organization's saved property or lead.
- Verify legacy inquiry links open Households and test outreach, conversion, archive and timelines.
- Verify property/street scope survives parcel clicks, land-use changes and saved-list navigation; failed searches retain the prior scope; clear restores general browsing. Check both ends of long/curved streets, border roads, rear lots, condo units and mobile resizing. Confirm outside-area dragging/zooming works while clicks cannot open unrelated records or request new parcels.

Use a disposable workspace for authenticated writes. Check the target database before testing.

### Original saved-prospect verification

The isolated UI preview used the actual map and live MassGIS adapter with CRM writes disabled. Parcel rendering, result selection, full-address lookup and highlighting were checked against public Chelmsford records. The saved-prospect migration and real authenticated database writes still require the staging checks above; mocked regression tests do not replace those checks.

To roll back the interface, revert the feature commit. The additive table can remain safely unused; removing it is not required for a UI rollback.

## Lowell and Chelmsford assessor pilot

Selecting an assessment in either municipality loads its public Vision assessor card in the property panel. Heating fuel and type are displayed per building section. **Full assessor record** expands the card's published tables and links to available photos, sketches, and the source card. Assessor-reported equipment should be confirmed before using it in an estimate.

The pilot uses the towns' [Lowell assessor database](https://www.lowellma.gov/154/Assessors) and [Chelmsford assessor database](https://www.chelmsfordma.gov/502/Maps-Property-Info). The public [MassGIS parcel schema](https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0) lacks heating fields. A published municipal API or bulk feed with those fields could not be verified. The public Vision address lookup and HTML cards can change independently of the CRM. Confirm supported access and reuse terms with the municipality or Vision before expanding beyond the pilot.

Only an authenticated workspace user with Pre-Leads access can request a card. The server rechecks the MassGIS assessment and requires agreement on the municipality, assessment ID, and full situs address, including a unit where present. If those values differ or more than one card matches, the panel offers the municipal search link. Missing assessor data leaves the MassGIS overview available.

Requests run on demand, with a short in-memory cache and no new database migration. The integration doesn't populate estimate inputs or modify saved property records.
