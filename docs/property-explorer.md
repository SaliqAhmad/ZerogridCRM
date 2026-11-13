# Massachusetts property explorer

Pre-Leads defaults to a map-first property explorer. **Incoming inquiries** keeps the existing CSV import/export, review, qualification and archive flow. Parcel records do not become leads automatically and do not affect the inbox badge or pipeline totals.

## Enable saved prospects

1. Run `db/migrations/0009_property_prospects.sql` in your own Supabase SQL Editor, first in staging. This only adds a table/index. It does not change existing leads.
2. Keep the existing server-only `SUPABASE_SERVICE_ROLE_KEY` configuration. Never expose it through a `VITE_` variable. No new map API key is needed for the public MassGIS services used here.
3. Build and deploy normally. `APP_URL` remains the application's canonical origin; changing your application domain does not change the public parcel-service URLs.

Until SQL is applied, parcel exploration still works and the interface explains that saving is unavailable. Saved prospects are accessed only through authenticated server functions: `inbox.view` for reading, `inbox.qualify` for saving/removing, and also `leads.edit` for linking. Pending memberships and suspended organizations are rejected. The table has RLS enabled and no anon/authenticated grants; only the server's service role can access it.

## Data and map behavior

A confirmed address with one assessment opens directly in the property sidebar. Clicking a parcel opens its details when the click resolves to one assessment. Shared footprints and ambiguous matches keep the assessment picker available. The sidebar groups municipal heating and living-area details, MassGIS building information, and the full source records. On smaller screens it opens over the map.

### Address and street autocomplete

Address search offers suggestions after three characters and a 400 ms pause. One input accepts an address/street and its town (for example `Heritage Dr, Woburn`), or a full autocomplete selection. No separate town input or implicit default town is used. Parcel-ID mode accepts `ID, Town`. Suggestions are limited to six unique Massachusetts results, and use the public MassMapper locator's selection token when searched. Arrow Up/Down, Enter, Escape, touch/mouse selection and a clear button are supported. Editing the address clears the old token. Partial input is ranked within Massachusetts; include the town for precise results. The selected label supplies the town for strict server-side municipality resolution; no browser geolocation is requested. Failed suggestions leave manual full-address search available.

Public municipality metadata is cached for one hour in a bounded per-instance cache to avoid resolving the same town for every keystroke. The client caches suggestion responses for five minutes, cancels obsolete requests and hides results for old input immediately. Neither cache is required for correctness and neither stores CRM contacts. No new service key, database migration or deployment variable is needed for autocomplete.

Search results automatically move the map to matching parcels. If a composite-locator suggestion token returns no candidates, the server retries the same full label once without the token, within the existing timeout. Users still choose and verify the correct property or condo assessment before saving.

The explorer fits the workspace height on desktop, with an independently scrolling results/details panel. Smaller screens split the available map/results area vertically; very short screens retain a minimum usable workspace height. The Incoming inquiries workflow remains available.

### Focused search boundaries

- Address and parcel-ID searches lock to one confirmed property footprint. An address must match its house number and normalized street name; nearby houses are not automatically accepted. Ambiguous results require the user to select the correct property. All assessments on the chosen footprint, including condo units, are fetched before establishing the lock.
- Street searches resolve the exact standardized street within the selected town using the public MassGIS Roads layer. All road pages are loaded. Matching property records are queried by town and FULL_STR, with common suffix/direction variants, across the whole town, so rear lots are not limited by distance to the centerline. A narrow road corridor is clipped to the municipality and combined with complete matching parcel polygons. The scope does not use the geocoder's street-center radius.
- Surrounding basemap remains visible with a light neutral tint and is view-only. Users can drag, zoom and navigate outside the searched area. Only accepted search footprints can be selected; background houses cannot open details. Return to search recenters the map. Rotation/pitch are disabled while locked.
- The initial search view uses an aspect-aware envelope enclosing the complete street/property. Camera movement remains free within the regional map extent; it is not clamped to the searched street. This is a UI exploration boundary; existing server authorization still controls workspace access.
- While locked, viewport and point parcel requests stop. Selection uses only the complete accepted collection and polygon containment; unrelated visible parcels cannot open details. Land-use filters and panel changes preserve the scope.
- A failed search preserves the previous successful lock; cached results are not accepted while a replacement request is pending or failed. An outside saved property requires confirmation before replacing it. Clearing the address/parcel input, or using either Clear search button, removes the selection scope and tint and restores general Massachusetts browsing at the current location.
- Geometry uses focused Turf helpers (buffer, union, intersection, difference and point containment), not a second map library. No additional SQL, secret or deployment variable is needed for the boundary feature.

- Public source: https://www.mass.gov/info-details/massgis-data-property-tax-parcels
- Feature service: https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0
- Display tiles: https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services/MassGIS_Level3_Parcels/MapServer
- Basemap: https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services/MassGISBasemap/MapServer
- Address locator: https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/MASSMAPPER_COMPOSITE/GeocodeServer
- Town IDs/boundaries: https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/L3_FTP_Download/FeatureServer/0
- Whole-street geometry: https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/MassGIS_Roads_Hosted_Feature_Layer/FeatureServer/0

MapLibre is loaded only when the explorer opens. Initial location is Chelmsford, matching the existing operating-area examples; users can search any Massachusetts town. Queries are bounded to neighborhood extents at zoom 15+, debounced 600 ms and cached in TanStack Query for five minutes. No statewide browser download or persistent statewide copy is created. Vercel instances do not rely on an in-memory shared cache.

General viewport/point queries have a 15-second upstream timeout; complete property/street scope searches have a shared 30-second deadline. General area responses are capped at 500 assessments and point candidates at 50. Scope construction paginates road and assessment records in batches of 500, up to a safety limit of 5,000. A truncated, failed or incomplete scope is never silently presented as a complete street/property; the old scope remains in place. Queries may be slow or unavailable; service limits and availability are outside our control. Browser tile requests and server requests to the parcel, road, town and locator endpoints must be allowed by deployment network/CSP configuration.

Search requires an official town name and a full address/street name or an exact MAP_PAR_ID / PROP_ID / LOC_ID. The server resolves the municipality first. Address search uses the public MassMapper locator (no paid geocoder or API key), accepts only candidates scored at least 90, then verifies assessor address/footprint matches. Geocoding alone does not establish ownership or a confirmed parcel. Geocoder responses are not stored in Supabase; saved snapshots come from the parcel service. Exact parcel-ID searches are constrained by municipality ID and extent. Unknown street aliases and inconsistent municipal records can require a more specific address or manual property confirmation; the app does not substitute a guessed neighborhood. Land-use groups are broad prefixes: 1 residential, 3 commercial, 4 industrial, everything else Other. These are not qualification scores. Colors describe returned assessment records; mixed-category condominium footprints draw once under Other. Cached background boundaries are hidden while a scope or category filter is active; the basemap remains visible for context.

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

No production SQL is applied by the coding agent. No existing production records are created/updated by local tests. Bulk prospect imports, contact enrichment, automatic address matching, new-lead conversion and statewide indexing remain later phases.

### Verified locally

The isolated UI preview used the actual map and live MassGIS adapter with CRM writes disabled. Parcel rendering, result selection, full-address lookup and highlighting were checked against public Chelmsford records. The saved-prospect migration and real authenticated database writes still require the staging checks above; mocked regression tests do not replace those checks.

To roll back the interface, revert the feature commit. The additive table can remain safely unused; removing it is not required for a UI rollback.

## Lowell and Chelmsford assessor pilot

Selecting an assessment in either municipality loads its public Vision assessor card in the property panel. Heating fuel and type are displayed per building section. **Full assessor record** expands the card's published tables and links to available photos, sketches, and the source card. Assessor-reported equipment should be confirmed before using it in an estimate.

The pilot uses the towns' [Lowell assessor database](https://www.lowellma.gov/154/Assessors) and [Chelmsford assessor database](https://www.chelmsfordma.gov/502/Maps-Property-Info). The public [MassGIS parcel schema](https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0) lacks heating fields. A published municipal API or bulk feed with those fields could not be verified. The public Vision address lookup and HTML cards can change independently of the CRM. Confirm supported access and reuse terms with the municipality or Vision before expanding beyond the pilot.

Only an authenticated workspace user with Pre-Leads access can request a card. The server rechecks the MassGIS assessment and requires agreement on the municipality, assessment ID, and full situs address, including a unit where present. If those values differ or more than one card matches, the panel offers the municipal search link. Missing assessor data leaves the MassGIS overview available.

Requests run on demand, with a short in-memory cache and no new database migration. The integration doesn't populate estimate inputs or modify saved property records.
