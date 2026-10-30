# Pre-deployment audit — 30 October 2026

**Verdict: do not sign off for general production use yet.** A production bundle
builds and the main deployed screens load, but authorization, data isolation,
persistence and verification gaps remain. Use an isolated staging environment for
the remaining mutation and permission tests.

Scope: repository review, current unit/regression suite, strict type checking,
repository lint, production build, and authenticated browser smoke checks at
https://zerogridcrm.vercel.app. Browser observations cover the deployed version;
the additional fixes below are local source changes awaiting deployment. No live
memberships, leads, tasks, invitations, API keys or settings were created/changed/deleted.

## Verification results

| Check                                         | Result                                    | Limit                                                                                               |
| --------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Unit/regression suite                         | 98 tests pass in 15 files                 | Auth/database operations are mocked; not PostgreSQL integration tests                               |
| Production build                              | Pass                                      | Build does not enforce a clean TypeScript check                                                     |
| Strict TypeScript check                       | Fail: 75 diagnostics                      | Reduced from 78 before this pass; remaining errors span leads, workflows, proposals and other files |
| Repository lint                               | Fail: 5,626 errors and 12 warnings        | Mostly formatting, plus explicit-any/prefer-const issues; generated build directories now excluded  |
| Lint for files changed in this audit          | No errors; existing Fast Refresh warnings | Does not substitute for repository-wide lint                                                        |
| Sign-in page and empty-form validation        | Pass live                                 | No invalid-password attempts or account creation                                                    |
| Dashboard, Pre-Leads, Leads, Tasks, Customers | Load live                                 | Read-only inspection, not CRUD completion                                                           |
| Lead details and edit form                    | Load live                                 | Form was canceled without saving                                                                    |
| Proposals, Team, API Keys, Settings           | Load live                                 | Proposal/role requests initially took time to settle; eventual load verified                        |
| Invitation dialog and empty-form validation   | Pass live                                 | No actual new invitation or account was created                                                     |
| Member removal confirmation                   | Pass live                                 | In-app dialog opened and was canceled; no real member removed                                       |
| Invalid manual invitation                     | Rejected live                             | Raw validation details were displayed; friendly local error fix added                               |
| Saved proposal contract                       | Incorrect waiting state observed live     | Store snapshot regression reproduced and fixed locally; needs post-deploy verification              |
| Public leads API, missing key                 | 401 JSON, `missing_api_key`               | No valid key used and no lead written                                                               |
| Public leads API OPTIONS                      | 204                                       | Not a successful authenticated ingestion test                                                       |
| HTTPS transport                               | HSTS present                              | CSP and `X-Content-Type-Options` absent on checked responses                                        |
| Supabase SQL/grants and migration execution   | Not verified live                         | No SQL Editor/database session was used                                                             |

## Focused fixes made during this pass

1. **Workspace logo crash:** removed an undefined `servnLogo` reference from
   `src/components/app/workspace.tsx`; the fallback now uses the existing logo asset.
2. **Branding overwriting business data:** `updateOrgSettings` now reads/preserves
   existing operational namespaces and changes only branding keys through the tested
   `src/lib/branding-theme.ts` helper. Resetting branding also preserves roles,
   proposals and workflows. This fixes sequential overwrites; concurrent whole-JSON
   updates still need the architecture work below.
3. **Fail-open API throttling:** an errored/non-boolean `check_rate_limit` result now
   returns 503 before ingestion; legitimate denials still return 429. Added endpoint
   regression tests for error/null/malformed RPC results.
4. **Pending invites crashing assignment selectors:** the shared member query now
   selects only active users with nonempty Auth IDs for assignment controls, while
   retaining the full raw cache for Teams. Added a regression covering both manual
   and legacy pending invitations.
5. **Qualification form crash:** replaced its empty-valued Radix option with the
   existing shared `OwnerSelect`, including a usable label/trigger ID.
6. **Saved contract not updating:** `loadQuoteIntoStore` and hydration now publish
   immutable snapshots, so `useSyncExternalStore` subscribers receive changed saved
   proposal state. A regression failed before the fix and passes afterward.
7. **Recipient error presentation:** invalid invitation inspection now shows a
   user-facing error instead of the raw server/Zod validation payload.
8. **Lint scope:** exclude generated Vercel/Nitro/TanStack output and generated route
   code instead of scanning deployment artifacts as authored source.

## Remaining production blockers

| Priority          | Finding / evidence                                                                                                                  | Impact and required remedy                                                                                                                                                                                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High              | Lead endpoints in `src/lib/leads.functions.ts` often require only membership; shipped lead/task RLS also grants broad member access | Viewer/custom role restrictions can be bypassed outside the UI. Define an operation-permission matrix and enforce it in server handlers **and additive RLS SQL**, then test direct Supabase calls as distinct roles. UI hiding is insufficient.                                                             |
| High              | Membership guards and SQL helpers do not consistently enforce suspended organizations or legacy pending membership state            | Pending/suspended access can remain effective. Decide legacy migration/activation behavior and enforce it on both authorization layers without breaking invite acceptance.                                                                                                                                  |
| High              | Roles, proposals, prices, catalog and workflow records are stored in `organizations.theme`, which members may read                  | Module permissions cannot protect sensitive subfields from direct database reads. Separate protected operational/access data from publicly readable organization branding, with scoped grants/RLS and graceful rollout.                                                                                     |
| High              | Whole-document theme read/modify/write occurs across roles, proposals and workflows                                                 | Concurrent saves can overwrite unrelated work, including access configuration. Use transactional per-namespace updates as containment, then move growing records into dedicated tables. The branding fix above does not solve concurrency.                                                                  |
| High              | `src/lib/proposals/store.ts` uses one browser key and module state across users/organizations                                       | Customer drafts and pricing settings can carry across account/workspace changes. Namespace by authenticated user and organization, clear memory on transitions/sign-out, and prevent local settings from overriding authoritative server settings. Immutable snapshots do not address this isolation issue. |
| High              | Several catalog/proposal/workflow mutations ignore Supabase result errors in `proposals.server.ts` / `workflow.server.ts`           | UI can report saves that failed. Check results and affected records consistently; add fault-injection integration tests before relying on business records.                                                                                                                                                 |
| High              | Proposal/settings inputs accept generic records and cast them to domain types                                                       | Invalid persisted tiers/customer/pricing data can break documents and calculations. Apply bounded shared Zod schemas server-side and validate linked lead ownership before service-role writes.                                                                                                             |
| High release gate | 75 TypeScript diagnostics; repository lint still fails                                                                              | Some errors flag real broken contracts, including `listLeads` returning a `config` property its declared return type omits. Resolve the errors without disabling strict checks, then require tests/typecheck/build in CI. Formatting cleanup should be a separate reviewable change.                        |

## Other important findings

| Priority                        | Finding                                                                                                                 | Recommended next step                                                                                                                                                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium                          | Proposal activity insert uses `user_id`/`type` instead of `actor_id`/`event_type` and omits `org_id`                    | Use existing `lead_activities` schema and check the returned error. Verify a saved, lead-linked proposal appears in its timeline.                                                                                             |
| Medium                          | Public API idempotency and lead deduplication are separate lookup/insert operations                                     | Make reservation/creation transactional and handle concurrent duplicate submissions. Preserve the shared same-org email/phone rule.                                                                                           |
| Medium                          | Shared duplicate lookup ignores errors and compares normalized incoming phones against variably formatted stored phones | Propagate lookup failures; introduce normalized indexed contact keys and backfill existing rows.                                                                                                                              |
| Medium                          | Custom status IDs can be configured while lead validators/database enums remain fixed                                   | Make custom status semantics coherent across UI, storage and pure pipeline classification, or restrict configuration to supported IDs until implemented.                                                                      |
| Medium                          | Dashboard computes totals from an unpaginated leads query and caps tasks at 100                                         | Move totals into complete database aggregates and bound the action lists separately; preserve the current aggregate response contract.                                                                                        |
| Medium                          | Server/browser clients have hardcoded Supabase project fallbacks and inconsistent environment requirements              | Centralize validation and fail explicitly on missing/mismatched configuration; never silently choose another project. No secret values were included in this audit.                                                           |
| Medium                          | Base SQL server-only RPC helpers grant execution to `service_role` without revoking default broad privileges            | Inspect deployed function grants, then apply additive revokes for `PUBLIC`, `anon` and `authenticated` where appropriate. Migration 0008 explicitly restricts its own acceptance RPC.                                         |
| Medium                          | Contract page does not clearly distinguish missing/failed proposal fetch from its global draft                          | Block rendering/printing until the requested saved quote and settings are verified; show explicit unavailable/not-found states. Test stale IDs and network failures.                                                          |
| Medium                          | Removal is a multi-step operation rather than a database transaction                                                    | Existing code reports partial failures honestly; move membership/link/access cleanup into a transactional service-only operation for stronger consistency under concurrent acceptance/removal. Preserve global Auth accounts. |
| Medium / intentionally deferred | SMTP is not configured                                                                                                  | Manual invitations can operate without SMTP once migration 0008 is applied, but password recovery cannot be signed off. Clearly communicate recovery availability until email is configured.                                  |
| Low                             | Checked deployed responses lack CSP and `nosniff`; some legacy branding remains in page titles                          | Introduce and test security headers without breaking inline styles/printing, then normalize titles. These are separate from the higher-priority authorization findings.                                                       |

## Required staging acceptance pass

After the blockers are resolved, use a dedicated test organization and disposable
records in an isolated Supabase staging project. Do not use production customer data
for destructive/security tests.

1. Apply the required additive migrations, including 0008, and verify table/function
   grants and RLS with anonymous, Viewer, Sales, Manager, Admin and wrong-org sessions.
2. Exercise new and existing-user manual invitations, expiry, replacement, revocation,
   replay, wrong-account rejection, and concurrent acceptance. Verify no membership
   before acceptance and no change to an existing account's credentials.
3. Remove active and legacy pending members. Verify the selected membership and
   invitation access are gone, assignments/overrides are cleaned, and other organizations
   and global Auth/profile records remain intact.
4. Create/edit/search/qualify/archive/import/export leads; check case/phone duplicates,
   malformed CSV, assignment, custom statuses, history/author attribution and backdating.
5. Create/edit/complete/delete tasks and verify dashboard totals and due dates.
6. Save/reload proposals, modify catalog settings, render contracts/PDFs and simulate
   save failures. Check pricing against known fixtures and actual authorized settings.
7. Switch accounts/workspaces in one browser; verify drafts, customer data and settings
   remain isolated. Verify unauthorized server/API/database calls are rejected.
8. Exercise public ingestion with disposable API keys, revocation, throttling failure,
   retries, idempotency and concurrent submissions.
9. Confirm `APP_URL`, matching browser/server Supabase projects, migration status,
   custom-domain callback transition and secret placement. See `auth-and-domains.md`.
10. Require a clean typecheck and agreed lint baseline, rerun tests/build, then verify
    the deployed revision and repeat the critical smoke checks before production rollout.

The current tests and successful page reads are useful evidence, but they do not
establish that every write, permission boundary or deployed migration is correct.
