# Codebase refactor and security review

> Update, 16 November 2026: the dependency findings in this historical review have been remediated. See [security upgrade and validation](security-upgrade-2026-11-16.md) for the patched versions and current audit result.

Review date: 14 November 2026. Scope: the local repository and installed dependency lockfile. This is not a penetration test or a certification of the deployed Supabase/Vercel configuration.

## Changes delivered

- Removed `.lovable/` generation metadata and its archived plan files. Added an ignore rule to prevent regeneration from being committed accidentally.
- Retained `@lovable.dev/vite-tanstack-config`: `vite.config.ts` still imports it, and removing it would require replacing and retesting the build configuration. Removing metadata is separate from removing this active build dependency.
- Split Settings into the route plus independent role management, audit-log and workflow-settings components under `src/components/app/settings/`. Compared the parsed bodies of all eight original Settings functions against their extracted versions: no body changes.
- Extracted workspace navigation, navigation item definitions and organization logo into dedicated components. Kept permission filtering, role labels, badges, account actions, mobile drawer and desktop sidebar behavior.
- Memoized the workspace context and permission callback so navigation-only state changes do not invalidate pages consuming workspace data. Session, organization, permissions and role changes remain dependencies; no additional authorization cache was introduced.
- Replaced 103 deprecated `inputValidator` references with `validator`, including corresponding test mocks. Inspected the installed TanStack implementation: both names refer to the same `setValidator` function. Validation schemas and handlers remain unchanged.
- Replaced the untyped duplicate-query client with the existing Supabase client interface. Added regression coverage for organization scoping, active-record filtering, normalized email/phone matching, empty contacts and no match. CSV and API still share `lead-dedupe.ts`.
- Normalized source formatting and excluded temporary diagnostics, previews and generated data from formatting/lint noise. Historical SQL and generated estimation reference data are unchanged.
- Added a public-asset credential check to mandatory `postbuild`, alongside the existing private pricing check. It detects service-role JWTs, Supabase secret-key literals, private-key markers and known configured service credentials; errors never print credential values. Publishable/anonymous client configuration remains permitted.
- Added `npm run check:security`, which inventories authentication middleware on 108 server functions, with three explicitly documented public authentication entry points. This is an automated regression tripwire, not proof of correct authorization.

No database schema, users, stored CRM records, workflow stages, permission rules, estimate formulas, income datasets, API contracts or package versions were changed. No production deployment or live database writes were performed.

## Security boundaries reviewed

| Area                       | Evidence and limits                                                                                                                                                                                                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signed-in functions        | Authentication middleware validates bearer sessions with `supabase.auth.getUser()` rather than trusting client IDs. Inventory covers `.functions.ts` exports.                                                                                                                       |
| Organization/record access | Reviewed `org.server.ts`, `roles.server.ts`, `record-access.server.ts`, and corresponding tests. Assigned-record restrictions and management visibility remain intact.                                                                                                              |
| Financial access           | Reviewed Super Admin grant resolution and financial access helpers. Production build still passes the private wholesale pricing boundary check.                                                                                                                                     |
| Public lead API            | Existing API-key hashing, active organization/revocation checks, per-key throttling, validation, duplicate helper and idempotency behavior remain unchanged. API responses already use `no-store`. Wildcard CORS does not provide authentication; callers still need their API key. |
| Invitations                | Public token inspection and registration intentionally work before login. Reviewed token validation/expiry checks and existing invitation tests; public endpoint exceptions remain explicit.                                                                                        |
| Uploads                    | Profile uploads restrict size, MIME type, image signature and user-specific paths. Existing concurrency and cleanup logic retained.                                                                                                                                                 |
| External property data     | Assessor fetching uses known municipal source configuration, timeouts, response-size limits and rejects redirects. Parcel map uses property sources; no `setHTML`, popup HTML or `setDOMContent` call was found in the map component.                                               |
| Credentials                | Real environment files are ignored for Git/deployment. Only `.env.example` is tracked. New output check passed on 113 public assets; this is pattern/value-based scanning and cannot prove the absence of every possible secret format.                                             |
| Database permissions       | Existing local representative SQL fixtures cover assignment/reassignment, own-record RLS, management scope, conversion attribution and bulk-action authorization/rollback. They do not inspect the live installed database.                                                         |

## Dependency findings remain open

`bun audit --json` reported advisories in ten package groups. These findings are **not resolved by this refactor**. No dependency upgrade was bundled into a behavior-preserving change. Audit entries can overlap across multiple package versions and do not by themselves prove exploitability through a CRM feature.

| Package/version observed         | Highest reported severity | Context and recommended next work                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `maplibre-gl` 5.24.0             | Critical                  | Browser map dependency. Published sanitizer fix is 6.4.1, requiring a major upgrade and full property-map regression testing. [Upstream advisory](https://github.com/advisories/GHSA-jrc7-96c5-q579). Current map component does not call the affected HTML popup/sanitizer entry points directly; this is not a blanket safety guarantee. |
| `zod` 3.25.76                    | High                      | Runtime validation dependency. Published fix is 4.6.6; migration from Zod 3 needs explicit validation/error-contract tests. [Advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).                                                                                                                                                 |
| `shell-quote` 1.10.0             | Critical                  | Installed through build tooling → devtools → launch-editor, not a CRM shell-execution feature. Published fix is 1.11.0. [Advisory](https://github.com/advisories/GHSA-pqg4-j6r4-53mv).                                                                                                                                                     |
| `vite` 8.2.0                     | High                      | Development/build server advisories. Plan a compatible patched release with build-wrapper and preview regression checks.                                                                                                                                                                                                                   |
| `launch-editor` 2.14.1           | High                      | Build/devtools dependency; includes Windows editor-launch advisories. Update with its parent tooling and test preview behavior.                                                                                                                                                                                                            |
| `brace-expansion` 1.1.16 / 5.0.8 | High                      | Lint/tooling dependency. Use fixes in each compatible major range; do not force one major globally.                                                                                                                                                                                                                                        |
| `js-yaml` 4.3.0                  | High                      | Appears in tooling paths including Start build dependencies and ESLint. Update compatible package/parents and retest.                                                                                                                                                                                                                      |
| `source-map-js` 1.2.1            | High                      | CSS/build tool dependency. Test patched dependency with production builds.                                                                                                                                                                                                                                                                 |
| `nanoid` 3.3.16                  | High                      | Observed under PostCSS/Vite. Update within compatible range and retest tooling.                                                                                                                                                                                                                                                            |
| `minimatch` 3.1.5                | Moderate                  | Observed in lint/tooling dependency paths. Resolve with parent-toolchain updates.                                                                                                                                                                                                                                                          |

The practical next security task is a dedicated dependency-patching change: compatible tooling fixes first, then separately tested MapLibre and Zod major migrations. Re-run the advisory audit after each stage. Do not interpret a green test/build run as a clean vulnerability audit.

## Validation

- Baseline: 327 tests across 54 files passed.
- After refactor: 331 tests across 56 files passed.
- TypeScript typecheck passed.
- Whole-repository lint: no errors; 13 existing Fast Refresh warnings remain. They concern modules that also export helpers, not a new runtime failure.
- Production build passed, with financial and credential checks across 113 public assets.
- Authentication inventory: 108 server functions; three public auth entry points explicitly checked.
- Settings extraction: all eight function bodies verified unchanged using the TypeScript parser/printer.
- Verified handler bodies unchanged across all 22 server-function modules.
- Synthetic component browser regression: nine phone/tablet/desktop viewports; navigation, focus restoration, long forms, income reference, metric cards and chat composer checked. Added a workspace-context render probe for navigation state changes.
- Local SQL fixture scripts validate existing household and bulk-action security boundaries; these use representative schemas and are not live production DB verification.

## Follow-up scope

Remaining large modules include the property explorer, dashboard, lead-detail screen, proposal builder and lead server functions. Continue extracting presentation boundaries in focused changes with explicit regression coverage. Avoid simultaneous rewrites of pricing, RLS, conversion and workflow persistence. Other items to review separately include explicit request-body size ceilings on the public API, production response/cache policy, and sanitizing internal error details in user-facing failures. Those alter externally observable behavior and were not silently changed here.
