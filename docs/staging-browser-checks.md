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

Run `node --env-file=.env.staging.local scripts/check-staging-crm.mjs --profile-map` with the staging origin, workspace name, and login variables. This takes three cold HTTP-cache samples in a Pixel 7 viewport with 150 ms latency, 1.6 Mbps download, and 4× CPU throttling. Each sample reports time to the visible map canvas, the provider, and the map assets observed by that point. Tile rendering and household data can continue after the canvas appears.

For a local transfer baseline, run `npm run build` followed by `node scripts/measure-mobile-map-assets.mjs`. This serves the provider JavaScript, CSS, and fallback worker from the production build with gzip and measures their download on the same throttled network. It excludes shared dependencies, tile requests, JavaScript execution, and CRM data fetching.
