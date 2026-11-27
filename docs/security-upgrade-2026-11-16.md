# Security dependency upgrade — 16 November 2026

## Result

The post-update `bun audit --json` result is `{}` (zero known advisories reported for the updated lockfile at review time). This resolves the ten dependency groups identified in the 14 November review. It is not a guarantee against unknown vulnerabilities or a production penetration-test result.

No production deployment or live database writes were performed. No migration is required.

## Dependency changes

| Dependency                                    | Before  | Installed after              |
| --------------------------------------------- | ------- | ---------------------------- |
| MapLibre GL                                   | 5.24.0  | 6.4.1                        |
| Zod                                           | 3.25.76 | 4.6.7                        |
| Vite                                          | 8.2.0   | 8.2.4                        |
| Modern minimatch (TypeScript ESLint consumer) | 10.2.6  | 11.0.8                       |
| Legacy minimatch (ESLint consumer)            | 3.1.5   | 3.1.5, callable API retained |
| brace-expansion (legacy)                      | 1.1.16  | 1.1.21                       |
| brace-expansion (modern)                      | 5.0.8   | 5.0.13                       |
| js-yaml                                       | 4.3.0   | 4.3.2                        |
| launch-editor                                 | 2.14.1  | 2.14.2                       |
| shell-quote                                   | 1.10.0  | 1.12.0                       |
| nanoid                                        | 3.3.16  | 3.3.18                       |
| source-map-js                                 | 1.2.1   | 1.2.2                        |

Version-scoped overrides update only the modern minimatch consumer to v11. Legacy ESLint still requires the older callable module API, so it was not forced to v11. A regression test checks both dependency resolutions and representative matching behavior. Tooling overrides use compatible major lines for brace-expansion and the other libraries.

Primary references: [MapLibre advisory](https://github.com/advisories/GHSA-jrc7-96c5-q579), [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), [minimatch advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249), and [Bun scoped overrides documentation](https://bun.com/docs/pm/overrides).

## Package manager and deployment compatibility

Use **Bun 1.4.4 or newer**. The project pins `packageManager: bun@1.4.4` and declares its supported engines. The existing globally installed Bun was not modified.

Scoped overrides require the Bun v3 lockfile. An isolated trial verified that Bun 1.3.6 did not apply those scoped overrides; Bun 1.4.4 applies them correctly. The exact pinned install was tested with `bunx bun@1.4.4 install --frozen-lockfile` and reported no dependency changes.

`vercel.json` explicitly pins that install command, following [Vercel's version-pinning guidance](https://vercel.com/kb/guide/how-to-pin-a-specific-bun-version-for-vercel-builds). This changes dependency installation only; it does not switch the application server to the Bun runtime. Existing Vercel/Nitro output and Node server behavior remain in place. Hosting settings were not changed remotely.

## MapLibre migration

MapLibre 6 ships its worker separately as ESM. The real-browser test caught a missing worker request when Vite prebundled the map library. The map component now imports `maplibre-gl-worker.mjs?worker&url` and calls `setWorkerUrl` before constructing a map, as required by the [official migration guide](https://maplibre.org/maplibre-gl-js/docs/guides/v5-to-v6-migration-guide/).

The production app emits a self-contained worker asset. The standalone production-map fixture emitted the same worker asset hash and successfully exercised it in a real browser.

Existing parcel sources, category colors, estimate indicators, selection layers, callbacks, zoom limits, scope masking and navigation restrictions remain in place.

The security regression targets AttributionControl, which uses the vulnerable `DOM.sanitize()` path. It checks adjacent unsafe event attributes and `javascript:` links. `Popup.setHTML()` is a trusted-HTML API, not this sanitizer, and the CRM map does not use it.

## Zod migration and preserved contracts

- All identifier validation uses `crmUuid()`, backed by Zod 4's GUID validator. It retains the earlier 8-4-4-4-12 hexadecimal syntax contract without adding new RFC version/variant restrictions to existing CRM IDs. Record authorization remains a separate server/database check.
- An optional inquiry-tab default behaved differently in Zod 4. The query schema now preserves the old omitted-tab behavior instead of silently filtering to pending inquiries. Its schema was extracted into a pure module and covered by a regression test.
- Record schemas explicitly declare string keys. The proposal validation result type uses Zod 4's supported type. No estimate formulas, proposal totals, eligibility rules or workflow stages changed.
- The real React Hook Form Zod resolver is tested against valid lead input and missing-contact errors.
- A one-time differential check compared the old Zod 3 shared schemas with the migrated Zod 4 schemas: **1,781 acceptance comparisons**, including **445 successful parsed-output comparisons**, passed. Cases covered contact forms, email syntax, legacy-shaped identifiers, task assignments, invitations, defaults and numeric coercion. The old package snapshot was kept only under ignored temporary QA data, never in app dependencies or production assets.

## Validation completed

- **336 tests passed across 58 files.**
- TypeScript typecheck passed.
- Lint passed with zero errors; 13 pre-existing Fast Refresh warnings remain.
- Production build passed. Mandatory private-pricing and credential scans passed across **105 public JavaScript assets**.
- Authentication inventory passed for 108 server functions, including three explicitly documented public authentication entry points.
- Local representative SQL fixtures passed for household assignment/reassignment, duplicate prevention, scoped reads, conversion credit, bulk archive/restore/delete, authorization and rollback. No new SQL was introduced.
- Real Chromium/WebGL2 map tests passed in development and production-bundled fixtures: map/worker loading, parcel and estimate layers, click selection, zoom, dynamic source updates, scope guard, responsive sizes, sanitizer regression, teardown and remount. Raster tiles and parcel data were local fixtures; external GIS requests were blocked.
- Existing synthetic component browser checks passed across nine phone/tablet/desktop viewports, covering record lists, income chart, dashboard, navigation focus, long forms, chat and stable workspace context updates.
- Frozen dependency install and a final advisory audit passed.

These checks do not constitute signed-in production acceptance testing against the live Supabase project, live municipal GIS reliability testing, or physical iOS/Android device testing. Existing records, roles, workflows and business calculations were preserved rather than migrated.

## Repeating checks

```sh
bunx bun@1.4.4 install --frozen-lockfile
npm run typecheck
npm run test
npm run lint
npm run check:security
npm run build
npm run audit:security
node scripts/validate-crm-bulk-actions.mjs
node scripts/check-map-security.mjs
node scripts/check-mobile-layouts.mjs
```

For the production-bundled map fixture, set `CRM_QA_PRODUCTION=1` before running `check-map-security.mjs`. The browser scripts use optional Playwright tooling under ignored `tmp/mobile-qa`, with Chrome or `CRM_QA_BROWSER`; they are not application dependencies. The SQL fixture scripts likewise use the existing optional PGlite runtime under `tmp/household-sql-check`.

After updating dependencies, restart an existing development server. The standalone component fixture forces a fresh dependency optimization because its temporary root has an independent optional QA installation.
