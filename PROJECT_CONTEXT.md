# ZeroGrid CRM project context

Read this file and [AGENTS.md](AGENTS.md) before changing the project. This guide is the single living context and status document for the repository, updated December 15, 2026 (`dev` at `48eb6a0` as the base for the Log contact timestamp fix and latest verification notes). Source code, migrations, and package manifests take precedence over historical chats and older documentation. Verify the target branch, deployment, and Supabase schema separately.

## 1. Project overview

ZeroGrid CRM serves Massachusetts home-energy contractors. Sales staff find properties, assign households, log outreach, and qualify them into Leads. The operations team creates proposals and follows General Rebates or Turnkey installation workflows. Won leads appear in Customers. Users, Tasks, Chat, Support, Training, and Resources support those workflows.

This repository contains the CRM UI, the CRM server, schema migrations, and a Python engineering-draft service. Customer and Installer Portals are sibling projects that use the same Supabase project.

## 2. Overall architecture

- **Browser → CRM server.** File routes under `src/routes/` render the React UI. TanStack Query calls typed TanStack Start server functions through `useServerFn`. Each handler validates input and applies its access rules. `src/start.ts` registers middleware. `auth-attacher.ts` attaches the Supabase session bearer, and `auth-middleware.ts` verifies it and creates a user-scoped client.
- **CRM server → data.** `org.server.ts`, `permissions.ts`, `roles.server.ts`, and `record-access.server.ts` resolve workspace membership and record visibility. Supabase PostgreSQL stores CRM records and enforces RLS. Explicitly authorized server paths use the service-role client. Organization JSON in `organizations.theme` holds workflow configuration and per-lead progress. Storage holds published parcel snapshots. Chat and notifications use query polling, and `workspace.tsx` subscribes to profile changes.
- **Property Explorer → assessor data.** `parcels.functions.ts` uses stored catalogs, chunks, and overviews where available. MassGIS supplies live parcel fallback, and municipal assessor lookups enrich details. `household-sales.functions.ts` joins visible CRM assignments and outreach outcomes to parcel identities. Mapbox and the fallback renderer share those outcomes.
- **CRM → proposal engine.** `runEngineProposal` validates access, proposal stage, and PDF before calling FastAPI server-to-server. Python extracts Manual J loads and selects equipment. The CRM validates the response and stores engineering drafts in `engine_proposal_drafts` when enabled by schema.
- **Portals.** CRM admins provision accounts and grants through `portal-accounts.functions.ts`. Portal servers authenticate against shared Supabase Auth and check account kind and active status. Customer project access requires a lead grant. The installer sign-in path exists, but live job delivery is a separate dependency.

## 3. Tech stack

CRM manifest ranges and pins are in `package.json`. Use `bun.lock` for resolved versions.

| Area | Stack |
| --- | --- |
| CRM frontend | React 19.2, TypeScript 5.8, TanStack Router 1.170.41, Query 5.101, Tailwind 4.2, Radix, Lucide, Recharts |
| CRM server and build | Node 24.x, Bun 1.4.4, TanStack Start 1.168.60, Vite 8.2, Nitro 3.0 beta, Zod 4.6, Vercel |
| Data and maps | Supabase JS 2.112, PostgreSQL/RLS, Supabase Auth/Storage/Realtime, Mapbox GL JS 3.32.0, MapLibre GL 6.4.1 with OpenFreeMap fallback |
| Engineering service | Python 3.12 container, FastAPI 0.115+, Uvicorn 0.34+, Pydantic 2, pdfplumber 0.11, OR-Tools 9.15.6755 |
| Verification | December 15 `dev` update passed 744 tests across 118 files, type checking, authentication inventory (174 server functions), production build, and public asset checks (144 public JavaScript assets). Changed TypeScript/JS files pass ESLint with Prettier disabled (existing repo-wide formatting issues remain outside this update) |
| Sibling portals | Customer uses TanStack Start 1.168.60, React 19.2.8, Bun. Installer uses Next.js App Router 16.4.6 (lockfile) and React 19.2 |

The CRM display version is `3.2.1` in `src/lib/app-version.ts`.

## 4. Folder structure

| Path | Responsibility |
| --- | --- |
| `src/routes/_authenticated/`, `src/routes/auth/` | CRM file routes and authenticated layout. Users currently lives in `team.tsx` |
| `src/components/app/`, `src/components/ui/`, `src/components/proposals/`, `src/styles.css` | Feature UI, shared primitives, proposal documents, and styles |
| `src/lib/*.functions.ts`, `src/lib/*.server.ts`, `src/integrations/supabase/` | Server functions, server integrations, client/session boundary. Pure domain helpers and colocated tests also live in `src/lib/` |
| `src/routes/api/`, `src/start.ts`, `src/server.ts` | Explicit HTTP API, Start middleware, server entry |
| `db/migrations/`, `db/recovery/`, `supabase/config.toml` | Additive SQL, recovery guidance, Supabase CLI config |
| `services/proposal-engine/` | FastAPI entry, PDF extraction, equipment selection and catalogs, savings and pricing modules |
| `scripts/`, `.github/workflows/`, `docs/`, `public/` | Checks, refresh jobs, runbooks, and static assets |
| `../zerogrid-client-portal/src/`, `../zerogrid-installer-portal/{app,lib,components}/` | Separate portals. Read their own project instructions before edits |

## 5. How to run everything

**CRM.** Use Node 24 and Bun 1.4.4. Copy `.env.example` to an ignored local env file. Run `bun install --frozen-lockfile` and `bun run dev` from the root. Default dev origin is `http://localhost:8080`. Use `bun run test`, `bun run typecheck`, `bun run lint`, `bun run check:security`, and `bun run build`. The build runs `scripts/check-public-assets.mjs` through the postbuild script. Follow [staging browser checks](docs/staging-browser-checks.md) for a disposable workspace and signed-in checks.

**CRM deployment.** `vercel.json` uses the frozen Bun lockfile and declares authenticated refresh crons. `vite.config.ts` selects the Nitro Vercel preset by default. Configure environment per deployment and redeploy after changing build-time frontend variables. Apply required additive SQL to the intended Supabase project before enabling dependent features. Some migration prefixes repeat. Track the full filename and involved objects.

**Python service.** From `services/proposal-engine/`, create a Python 3.12 virtual environment, install `python -m pip install -r requirements.txt`, and run `python -m uvicorn app:app --host 127.0.0.1 --port 8090`. For tests, install `pytest` and `httpx` in the virtual environment and run `python -m pytest test_drafts.py`. Set the engine URL and matching secret on the CRM server, and the secret in the Python process. Deploy the included Dockerfile as a separate service with an HTTPS origin reachable by the CRM. No specific live host was verified.

**Portals.** In the Customer Portal, use `bun install --frozen-lockfile`, `bun run dev` (3012), and `bun run test`, `bun run typecheck`, `bun run build`. In the Installer Portal, use `npm ci`, `npm run dev` (Next’s default port 3000), and `npm test`, `npm run typecheck`, `npm run build`. Deploy separately with server-side access to the same Supabase project. Register the correct portal URLs on the CRM server.

| Scope | Environment variable names |
| --- | --- |
| CRM browser | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` or `VITE_SUPABASE_ANON_KEY`, `VITE_MAPBOX_PUBLIC_TOKEN` |
| CRM server | `APP_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| Proposal and portal integration | `PROPOSAL_ENGINE_URL`, `PROPOSAL_ENGINE_SECRET`, `CUSTOMER_PORTAL_URL`, `INSTALLER_PORTAL_URL` |
| Optional Manual J/test settings | `MANUAL_J_DRIVE_AUTOMATION_ENABLED`, `MANUAL_J_GOOGLE_DRIVE_ROOT_ID`, `MANUAL_J_GOOGLE_SERVICE_ACCOUNT_JSON`, `MANUAL_J_TEST_ORG_ID`, `MANUAL_J_TEST_LEAD_ID`, `MANUAL_J_TEST_DRIVE_FIXTURE`, `INSTALLATION_TEST_LEAD_ID` |
| Refresh and Resources | `CRON_SECRET`, `PARCEL_PILOT_TOWN_IDS`, `PARCEL_SNAPSHOT_TOWNS`, `PARCEL_SNAPSHOT_CACHE_DIR`, `CRM_RESOURCES_TOKEN`, `CRM_RESOURCES_WEBSITE_URL`, `CRM_RESOURCES_WORKSPACE_SLUG` |
| Portal servers | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`. Installer only: optional `INSTALLER_PORTAL_MODE` for explicit demo mode |

## 6. API contract

The CRM UI calls exported Start functions, so use the function and its validator as the contract. Never hardcode generated Start RPC URLs. Common input is `orgId`, plus the relevant entity ID or filters. The table covers main UI entry points. Read the linked file’s validators and return types for field-level changes.

| UI caller | Server contract and data boundary |
| --- | --- |
| Workspace, Dashboard | `getSessionSummary`, `getDashboard` in `orgs.functions.ts`. Calendar operations in `dashboard-calendar.functions.ts`. Responses include workspace access or scoped aggregates and work items |
| Property Explorer | `queryParcels`, `getSavedAssessmentParcel`, `getParcelAssessorRecord`, `listPropertyProspects`, `savePropertyProspect` in `parcels.functions.ts`. Search uses a validated query mode. Save uses `objectId` and `expectedKey`, resolves the server-side feature and returns a prospect |
| Map, My households, assignments | `getPropertyAssignments`, `getTownMapMatches`, `getTownHouseholdStatuses`, `listAssignedMapProperties`, `listSalesHouseholds` in `household-sales.functions.ts`; canvassing (`getFieldSummary`, `claimDoor`, `recordDoor`, `syncPendingDoor`) in `canvassing.functions.ts`; territories (`listTerritories`, `manageTerritory`) in `territories.functions.ts`; opt-in live locations (`updateLiveSalesLocation`, `listLiveSalesLocations`) in `live-location.functions.ts`. `assignSalesHouseholds` takes owner(s) and lead IDs or parcel selections with `objectId`, `key`, and optional `unit`. Admin/stage/scope rules are enforced server-side. `updateHouseholdOutreach` takes lead ID, status, note, and follow-up date when required |
| Leads, inquiries, CSV | `listLeads`, `getLead`, `qualifyWebsiteLead`, `getLeadConversionPreview`, `updateLead`, `logLeadActivity`, `addLeadNote`, `previewCsvImport`, `importLeads`, `exportLeads` in `leads.functions.ts`. Household conversion sends `household: true`, a workflow, and contact fields when needed. It qualifies the same record. CSV export honors list filters including installation stage |
| Installation | `getWorkflowSettings`, `updateWorkflowSettings`, `updateLeadInstallationStage`, `getLeadWorkflowDetails` in `workflow.functions.ts`. Stage fields and rules live in `installation-stage-fields.ts` and `workflow.server.ts`. Demo reset and Manual J Drive checks are separately gated |
| Proposals and engineering drafts | `listProposals`, `getProposal`, `saveProposal`, `getProposalCatalog` in `proposals.functions.ts`. `listEngineProposalDrafts` returns drafts, `engineReady`, and `storageReady`. `runEngineProposal` accepts multipart `orgId`, `leadId`, `file`, `action`, and generation JSON when generating. It returns the inspected report or generated draft and save status |
| Users, Customers | `listMembers`, `listAssignableMembers`, `inviteMember`, `resendInvite`, `removeMember` in `team.functions.ts`. `listPortalAccounts`, `listCustomerPortalStatuses`, `createPortalAccount`, `getPortalLoginUrl`, `generatePortalPassword`, `revokePortalAccess` in `portal-accounts.functions.ts`. Portal access uses account IDs and customer lead IDs, with grant checks server-side |
| Tasks, Chat, Support | `listMyTasks`, `createTask`, `setTaskDone`, `updateTask`, `deleteTask` in `tasks.functions.ts`. `loadChatWorkspace`, `listChatMessages`, `sendChatMessage`, `editChatMessage`, `deleteChatMessage`, `createChatRoom`, `addChatRoomMembers` in `chat.functions.ts`. `readSupport` and `writeSupport` in `support.functions.ts` |

**Explicit HTTP endpoints**

- CRM `POST /api/public/v1/leads` and `OPTIONS`, in `src/routes/api/public/v1/leads.ts`. External website intake uses `x-api-key`, optional `x-idempotency-key` or `idempotency-key`, and JSON validated by `publicLeadSchema`. Success is 201 for creation or 200 for duplicate/replay. The write uses `save_website_inquiry`; request limits and validation errors have distinct HTTP statuses.
- CRM `GET /api/internal/household-refresh`, `GET /api/internal/parcel-fuel-refresh`, and `GET /api/internal/monthly-household-refresh/:slot` are cron endpoints. They require the `CRON_SECRET` bearer. UI does not call them.
- CRM `POST/GET/DELETE /api/mcp` is a stateless Streamable HTTP MCP endpoint for Claude custom connectors, protected by OAuth 2.1 PKCE (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/api/oauth/register`, `/api/oauth/authorize`, `/api/oauth/token`, and `/auth/mcp-consent`). Actions run under the signed-in user's Supabase bearer token with RLS and org membership checks (no `SUPABASE_SERVICE_ROLE_KEY`, no delete tools). Supports `list_workspaces`, `search_contacts`, `list_task_assignees`, `list_tasks`, `add_task`, and `update_task`. Set `MCP_OAUTH_SECRET` in production (falls back to `CRON_SECRET` if unset).
- Python `POST /draft` in `services/proposal-engine/app.py` accepts the engine bearer and JSON `action`, base64 `pdf`, and `inspected_sha256` plus `intake` for generation. CRM accepts PDFs up to 4 MB and verifies response schema, reviewed PDF hash, and selected option. `inspect` returns a load report. `generate` returns an engineering draft.
- Customer Portal `POST /api/auth` signs in, `DELETE /api/auth` clears the session, and `GET /api/portal` loads granted projects via a server-read session cookie. Installer Portal uses Next server actions for sign-in/out and checks its session and linked account through `lib/portal-auth.ts`.

## 7. Decisions and reasoning

- **Snapshot-first over hardcoded parcels or immediate PostGIS.** Start with Lowell, preserve the live fallback, and measure before committing to a new geospatial database. Keep parcel identity independent of mutable source ObjectIDs. Assignment resolves saved exact assessments first when available.
- **Outlined parcel outcomes over dots alone.** Status colors now tint the parcel polygon in both renderers. Keep dots for town zoom and use mixed status for buildings with different unit outcomes. Fuel view keeps its own palette.
- **Sales follow-up first.** Show the salesperson’s assignments by default in Explorer, prioritize due follow-ups, and keep actions available for records without geometry. `Interested` unlocks household conversion with an email or phone and a selected workflow. No new estimate needed while generation is paused.
- **Fixed workflow with stage-specific forms.** Settings editing focuses on colors and target durations. Keep the horizontal stepper with a full-stage preview. Manual J, field work, permits, and partner handoffs generally remain manual pending reliable integrations. Use stage-specific fields and validate transitions on the server.
- **Python stays Python.** Keep PDF processing, engineering catalogs, and optimization in the service. Keep customer pricing pending. The 45% gross-margin target and the Abode ceiling are separate pricing rules in `saving_engine/pricing.py`.
- **Shared identity with explicit grants.** Portal account status and per-customer project grants are stored in Supabase. Use controlled temporary credentials and a copyable login URL. Current portal code does not use `PORTAL_ACCESS_GRANTS` as its grant source.

## 8. Conventions and things to avoid

- Follow [AGENTS.md](AGENTS.md). Keep CSV parsing pure in `lead-import.ts`, and preserve the same-org case-insensitive email or phone duplicate rule through `lead-dedupe.ts` and database RPCs.
- Add membership and record checks before privileged reads/writes. Keep service keys, proposal costs, the engine secret, and Google credentials server-side. Use named variables in docs and fixture data for tests.
- Before dependent UI changes, check schema rollout behavior and RLS. Ship new SQL additively and report what needs applying. Keep numeric migrations with duplicate prefixes distinct by filename.
- Use stable query keys and scope invalidation to affected data when possible. Keep useful cached records visible during refetch, and label incomplete data distinctly from empty results.
- Keep outreach outcomes in activity metadata with happened-at time and preserve `created_at` as the recording timestamp. Resolve actor profiles by server-side user lookup.
- Use shared components, count labels, and semantic colors. Keep CRM theme scoped to `WorkspaceShell`. Maintain touch targets and keyboard behavior. Do not invent chart trends from aggregate counts.

## 9. Current status

| Area | Status in checkout |
| --- | --- |
| CRM 3.2.1 mobile UI | Compact icon navigation, full task dates, tighter dashboard metrics and task rows, icon-only map legend, and shared map/household status colours. Lead and household cards align names with truncated addresses, place secondary actions at the top and status/actions below, and use Convert / Log contact labels. Notes sit beside primary actions; desktop rows reserve the notes slot. Lead pipeline outer padding is removed. Includes mobile hold-selection, draggable form sheets, compact stage labels and archived-lead deletion support with scope checks. No database migration is included |
| Field sales | Canvassing uses private in-session positioning, self-claims, visit logging and organization-wide Do Not Knock. Production checks confirmed canvassing and territory support from `0061_canvassing.sql` and `0062_sales_territories.sql`. Mapbox territories use one complete saved town catalog and at most 100 residential assessments per drawing. Creation excludes blocked, linked and unit-choice properties. Handoffs recheck the exact untouched roster. Town density uses geolocated direct assignments and territory density uses the original roster, with Sales restricted to their own records. Local embedded PostgreSQL checks covered exclusions, role scope, reruns, visits and stale handoffs. December 14 Sales preview verified Lowell map rendering, town coverage reads, claim and visit forms without submission, GPS unavailable handling, and compass hit targets at 360, 390 and 1440 pixels. A separate Mapbox browser fixture verified simulated movement and out-of-bounds handling. Live browser tests in disposable workspaces verified Lowell satellite and streets basemaps, drawing and saving a two-household territory, overlap warnings, Do Not Knock exclusions, and handoff of one untouched household while the converted household kept its owner. The receiving Sales rep saw the territory at mobile width. Physical GPS remains open. |
| Sales locations | During canvassing, Sales can explicitly share GPS or simulated steps with workspace Admin and Super Admin users. The map polls every three seconds and labels simulations TEST. Migration `0064_live_sales_locations.sql` stores one latest point per rep and removes expired shares on the next workspace access after 45 seconds. Live tests with disposable accounts and simulated movement verified opt-in, Admin and Super Admin visibility, Sales and cross-workspace denial, stop, expiry and cleanup. |
| Walking routes | Mapbox Directions supplies walking steps. One-way Optimization fixes both endpoints. The starting point is GPS or the first selected door. The final door remains fixed while Mapbox orders intermediate stops. Live Lowell sample requests on December 15 returned HTTP 200 for both APIs. The app parsed eight walking steps and reordered two intermediate stops. Requests can count toward Mapbox usage. |
| Offline canvassing (December 15) | Migration `0063_offline_visits.sql` was verified on production Supabase on December 15. The online flow remains available without 0063. Sales can log one pending visit per loaded assignment. IndexedDB retains the note, outcome, capture time, return date and identifiers per workspace and user on this browser until confirmation or deliberate discard. No GPS or credentials are queued. A pending Do Not Knock applies locally until server confirmation. Claims and lifting blocks require connectivity. The signed-in workspace retries on open, focus, reconnection and every 30 seconds with pending visits. Conflicts stay in Property Explorer for review. No offline map downloads or closed-browser sync. |
| Phase 5 verification | December 15 integration test used the React queue, simulated browser storage and connectivity, direct server handlers, and authenticated disposable Admin and Sales sessions on production Supabase. A lost response replay created one visit and one follow-up task with the original capture time. Reassignment, newer activity and a block went to review. Confirmed Sales could not lift restrictions, Admin could, and both workspaces and all six accounts were removed. Remove disposable memberships before deleting the organization to avoid the audit trigger constraint. Local PostgreSQL checks covered overnight counts. Offline capture and reconnect on a physical phone remain open. |
| Property Explorer and sales | Households is available in Sales, with Households before Property Explorer; Incoming inquiries navigation and legacy entry links resolve to Households. Household and archive headings use saved assessment owner data; detail dialogs load the same assessment supplements as the map. Archive uses an optional reason, archived date, restore and permanent-delete selection. Outreach uses one save flow, optional activity logging, and an Interested-to-sales handoff. Sales Saved count/list is scoped before pagination, using escaped JSON parcel-key filters. Mobile map has collapsible search with compact autocomplete, bottom-sheet forms, floating assignment arrows, and a small translucent basemap toggle. Live browser checks verified whole-building assignment, claiming two distinct units from the map during canvassing, Next/Previous assignment navigation, Saved count and list scoping by owner, and archive/restore with ownership retained. Sales marked Interested and converted to Qualified without an estimate. Direct address search did not surface the unassigned multifamily unit during the earlier test. Map selection during canvassing reached the claim form. No SQL migration is required for the Log contact fix. |
| Log contact timestamp | When no contact time is supplied, the server omits `occurred_at` so PostgreSQL uses its statement time. Explicit contact timestamps still go through the existing validation and are preserved. This fixes the browser error caused by an app-generated timestamp ahead of the database clock. A live Sales retest saved an in-person visit, marked the household Interested, and converted it without an estimate. The database contained one visit with the PostgreSQL-generated time. The fix passed 744 tests across 118 files, type checking, and the authentication inventory. The disposable workspace, records, and three accounts were removed. |
| Dashboard calendar and Sales Performance | Admin-base roles can view team work and performance. Sales sees assigned workflows and personal outreach and training results. The server scopes report rows before loading profiles or training details, and the client cache includes account and role. Live calendar verification showed both disposable tasks to Admin and only the assigned task to Sales East. |
| Task assignment and privacy | Sales can assign tasks they create to any active teammate. In the CRM and MCP, Sales can edit task details only on tasks they created and can complete or reopen tasks they created or were assigned. Sales can permanently delete only tasks they created in the CRM. Admin-base roles retain team access. Dashboard workload counts remain assignee-based. Production disposable workspace tests verified `0060_sales_task_assignment.sql`. Sales creators could edit and delete delegated tasks. Assignees could complete and reopen them. Direct API edits and deletes by the assignee were blocked. |
| Retired roles | Manager and Viewer are removed from the application. Migration `0058_retire_manager_and_viewer_roles.sql` removes legacy definitions, assignments, and SQL grants, and revokes outstanding invitations for those roles. Members keep their existing base role. The migration passed local SQL verification and remains pending in Supabase |
| Leads and installation | Implemented shared list/export filters, shared CSV row validation, scoped note refresh, stage-specific workflow handling and won-after-signing behavior. Main files: `leads.functions.ts`, `workflow.functions.ts`, `workflow.server.ts`, `leads/$leadId.tsx`. Real Drive automation is optional and rollout remains unverified |
| Proposals | Standard builder exists. Saved agreements render and print only after the proposal and settings load for the current workspace and proposal ID. Python engineering drafts were locally exercised. Live draft persistence and ductless verification remain open |
| Customers and Users | Portal controls and mobile list layouts exist in `customers.tsx`, `team.tsx`, and `portal-accounts.tsx`. Customer Portal can read granted projects. Installer authentication exists, and live installer job assignments are missing |
| Remote MCP & OAuth | Implemented stateless Streamable HTTP MCP (`/api/mcp`) and OAuth 2.1 PKCE (`/auth/mcp-consent`, `/api/oauth/*`, `/.well-known/*`) with `list_workspaces`, `search_contacts`, `list_task_assignees`, `list_tasks`, `add_task`, and `update_task` (no deletes, no service-role key). Supports task assignment by Admins/Super Admins and creator-scoped assignment/edits by Sales. Live Claude Custom Connector flow on `https://app.zerogridhomes.com/api/mcp` remains to be verified |
| Verification | The December 15 verification passed 744 tests (118 files), type checking, authentication inventory (174 server functions, 3 documented public authentication entry points), and the production build with financial and credential checks (144 public JavaScript assets). Embedded PostgreSQL verified territory exclusions, ownership, stale handoffs and offline visit replay. IndexedDB simulation verified recovery and account isolation. The browser harness (`scripts/check-mobile-layouts.mjs`) exercises street preview cancellation and retry, narrow and wide layouts, Explorer filtering, legacy inquiries redirect, New lead validation, and keyboard focus using synthetic data. Closing the Explorer panel defers focus back to its toolbar control via `requestAnimationFrame` after the panel closes. |

## 10. Next tasks and dependencies

1. **P1 · Smoke-test the Log contact fix on the `dev` preview.** Confirm the preview runs the timestamp-fix revision. In a disposable workspace, smoke-test logging a current visit and converting the household. The fix needs no database migration.
2. **P1 · Run one Massachusetts field session before merging to `master`.** Use a Sales phone and a separate Admin device. Check real GPS Follow, a walking route, opt-in location sharing and stop. With assigned doors loaded, disconnect, log a visit, reconnect and confirm one original-time entry. Verify Do Not Knock from the second device after syncing. Keep browser data while the queue is pending.
3. **P2 · Finish mobile acceptance.** On a phone, check the device keyboard, form-sheet dragging, hold-selection and any layout problems found during the field session. Archive and restore already passed in the browser. Permanent deletion was outside that round.
4. **P1 · Verify live Claude Custom Connector (`/api/mcp`).** Ensure `MCP_OAUTH_SECRET` is set in Vercel, connect `https://app.zerogridhomes.com/api/mcp` or the preview URL in Claude Settings, sign in via `/auth/mcp-consent`, and test contact search, assignee lookup, and task create/update.
5. **P1 · Verify portal access end to end.** Confirm migration `0056_portal_access.sql` in the shared project, correct portal URLs, temporary password activation, and revoke behavior. Installer job display requires a scoped job contract before replacing demo data.
6. **P2 · Validate engineering drafts in the target runtime.** Set up the Python service and `0053_engine_proposal_drafts.sql`, then test signed-in inspect/generate/save and ductless optimizer behavior. Keep live customer amounts gated on approved pricing inputs.
7. **P2 · Resume Manual J Drive automation after client setup.** Confirm folder ownership, file naming, shared test folder scope, and matching behavior before enabling real completion.

Field sales analytics (Phase 6) remains on hold.

## 11. Known bugs and gotchas

- A working app shell does not establish that parcel services work. MassGIS may time out while cached parcels render. `resolveHouseholdAssignmentParcels` uses unique stored assessments when available and reports assessment verification failure if fallback fails.
- Mapbox is optional at runtime. Missing build-time token or map initialization/auth failure can show the OpenFreeMap fallback. Verify which bundle and target environment are actually running.
- Missing migrations can present unavailable or disabled UI. Key examples: assignment `0026`, parcel assignment fix `0028`, street/team assignment `0030` and admin-owner eligibility `0052`, engineering drafts `0053`, portal access `0056`.
- The engine checks a 4 MB PDF limit, proposal stage, and PDF hash. Missing engine configuration disables the UI. The integration audit records a Windows native OR-Tools issue for ductless verification.

## 12. Frontend and backend mismatches

| Mismatch | Current evidence |
| --- | --- |
| Installer access vs. live jobs | CRM can create and revoke installer accounts. Installer `app/page.tsx` explicitly reports that CRM job assignments are unavailable after successful sign-in |
| Engineering draft vs. customer proposal | Python returns an internal report/draft. The builder’s normal proposal path remains separate. Draft output does not supply final customer pricing, rebates, financing, or savings |
| Setup docs vs. project runtime | README lists older acceptable Node versions for scripts. CRM manifest and deployment target Node 24.x. The CRM’s account tables are the current portal grant contract |

## 13. Open questions

- Which deployment and Supabase project should act as staging, and which migrations, versions, and snapshots are already live there?
- What verified assessment does 619 Gorham St resolve to in the target environment, and which disposable sales account should verify the unit flow?
- How should Scheduling’s installer selection map to portal account identity and concrete job visibility?
- What Drive folder and naming rules will the client maintain, and who owns production OAuth/service-account setup?
- Which approved data and acceptance checks must be present before turning estimates or customer pricing back on?

## Sources read and limits

- **This conversation:** decisions and verification reports for Property Explorer, sales outreach, Leads, workflows, portal accounts, and proposal drafts.
- **Saved Codex sessions:** accessible under `~/.codex/sessions`. Identified matching work by recorded cwd and opening user messages. Streamed bounded user/assistant excerpts from the parallel CRM UI chat beginning December 3 at 14:41:46 and its December 4 continuation at 12:45:41. Also sampled matching November 24 and 27 and December 2 CRM sessions for rollout, parcel, and portal context. No whole session files were loaded. No JSONL files were found in `~/.codex/archived_sessions`.
- **Code:** inspected CRM UI, authenticated and API routes, Start/Supabase middleware, domain libraries, relevant SQL migrations, scripts/config, and the Python service. Inspected the sibling Customer Portal’s auth/project reader and the Installer Portal’s sign-in and job placeholder. Read existing runbooks and product context as background.
- **Outside this review:** live deployment data, authenticated browser sessions, and actual migration state. The original client guide, external Manual S delivery, and attached PDFs were not reread for this document. Use the integrated source and proposal audit for current implementation details.
