# CRM staging browser checks

Use a disposable workspace on a staging CRM deployment. Install the optional browser runner with `npm install --prefix tmp/mobile-qa --no-save playwright-core`. The scripts use installed Chrome. Set `CRM_QA_BROWSER` to an executable path to select a different Chromium browser.

Set these variables in a local, ignored `.env.staging.local` file or in the staging runner’s environment.

| Variable                             | Test fixture                                                               |
| ------------------------------------ | -------------------------------------------------------------------------- |
| `CRM_QA_BASE_URL`                    | Staging CRM origin                                                         |
| `CRM_QA_WORKSPACE`                   | Exact name of the active disposable workspace                              |
| `CRM_QA_EMAIL` and `CRM_QA_PASSWORD` | Admin credentials for that workspace                                       |
| `CRM_QA_PROPERTY_ADDRESS`            | Searchable street address followed by the town                             |
| `CRM_QA_LEAD_ID`                     | Disposable lead with an installation workflow at an uncompleted assessment |
| `CRM_QA_CUSTOMER_NAME`               | Unique name of a visible won customer                                      |

Run `node --env-file=.env.staging.local scripts/check-staging-crm.mjs`. By default it signs in, finds the property and opens the assignment form, opens the workflow preview, and opens customer portal access.

For the write checks, set `CRM_QA_ALLOW_WRITES=1`, `CRM_QA_OWNER` to the owner’s displayed name, and `CRM_QA_PROPERTY_UNIT` if the property needs a unit. Use a customer with no existing access grants and set `CRM_QA_PORTAL_EMAIL` to a unique `@example.test` address. The runner saves the assignment and assessment date and links then revokes the synthetic portal grant. The assignment, assessment date, and pending portal account remain in the disposable workspace between runs.

## Mobile Property Explorer

Run `node --env-file=.env.staging.local scripts/check-staging-crm.mjs --profile-map` with the staging origin, workspace name, and login variables. This takes three cold HTTP-cache samples in a Pixel 7 viewport with 150 ms latency, 1.6 Mbps download, and 4× CPU throttling. Each sample reports canvas time, provider and assets, then waits for the current parcel area and CRM filters to resolve or fail. Check `parcelState`, `observedMs` and `visibleFootprints` together. An empty area or an error does not establish a successful household load. This measures data availability after canvas creation. It does not measure the final WebGL paint or assessor enrichment. Use a disposable Admin session at neighborhood zoom.

Run `node --env-file=.env scripts/measure-explorer.mjs` from a trusted development machine for a read-only Lowell snapshot benchmark. Use `--cells-only` in a separate process for the original storage baseline. The default run checks first, repeat, reload and pan assessment IDs against the original cell reads. Use `--town=35` for Boston or `--town=347` for Woburn. Each uses the Explorer startup neighborhood and checks exact assessment IDs against full reads. It uses the configured server credentials, checks decoded results against the original, and logs aggregate counts, storage time, JSON sizes and estimated gzip sizes. Filter request counts model the entire buffered response. Add `--compare-display` to compare the outline-only data. The second mode reuses the manifest. The benchmark excludes sign-in, permission checks, CRM database latency and browser rendering.

The first view, repeat, simulated reload and short eastward pan use the selected town’s published data with a warm server and an in-memory storage adapter. Compare assessment IDs against full viewport reads. Byte counts measure packed JSON only and exclude HTTP and RPC overhead. Run `node scripts/check-mobile-layouts.mjs` separately for synthetic Chrome checks of real IndexedDB persistence, owner redaction and shared outlines.

On signed-in staging, clear site storage in a test profile and sign back in. Time the first visible households, revisit the same area, reload and pan east. Check parcel requests separately from CRM reads. Confirm individual units, owner details and Sales filters in Boston, Lowell and Woburn. Repeat with storage disabled to check the network fallback.

For a local transfer baseline, run `npm run build` followed by `node scripts/measure-mobile-map-assets.mjs`. This serves the provider JavaScript, CSS, and fallback worker from the production build with gzip and measures their download on the same throttled network. It excludes shared dependencies, tile requests, JavaScript execution, and CRM data fetching.

## Sales location, routes and outreach timing

Run these checks manually in a disposable workspace with separate Sales and Admin browser profiles. Verify the preview commit and the connected Supabase project first. Check [migration 0065](../db/migrations/README.md) after 0064. The staging script above does not exercise this flow.

1. Assign a test household to Sales. For remote testing, set Chrome DevTools Sensors to coordinates near that Massachusetts household before granting location access. The app sends browser overrides as ordinary fixes, so keep them isolated from client workspaces.
2. Deny location and verify the Sales map offers a retry. Allow it and check that Admin sees the rep even when Sales opens another CRM screen in the foreground. A second Sales user must have no team tracking access.
3. Select **Start tracking**, change the simulated position along the route, and verify progress, pan, recenter and return navigation. Check the route and destination on the Admin map. End directions and confirm the route clears while the position remains. Hide the Sales tab for over 45 seconds and check that the next Admin refresh removes the marker. Test an out-of-area fix separately.
4. Advance outreach and check that Sales cannot move it back. As Admin, cancel a rollback, then confirm it. Check that history remains, the unfinished interval is excluded and timing restarts. Log one visit, mark Interested and convert without an estimate. Verify one visit, retained ownership and the new conversion interval in Team Performance.
5. Remove only the test fixtures. Repeat GPS, walking, screen lock and offline reconnect on a Massachusetts phone with a separate Admin device before release. Confirm a queued visit syncs once with its original capture time and a synced Do Not Knock is visible on the second device.
