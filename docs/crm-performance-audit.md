# ZeroGrid CRM performance audit

## Executive summary

The local audit reproduced three startup defects from the current code. A Realtime subscription acknowledgement caused a duplicate session fetch. A failed membership read could produce the successful-looking message “No workspace assigned.” A stalled membership read could leave the workspace loader waiting indefinitely.

The fixes reduce a logged-in dashboard startup from **8 to 7 CRM requests** and **52 to 42 Supabase HTTP calls** in the single-workspace Chrome fixture. A stalled startup now presents Retry and Sign out after the 12-second client read deadline. Server responses include timing headers for measuring the Vercel-to-Supabase hop on staging.

The live demo incident, exact console error, database region, quota enforcement, and source of the reported log volume remain unverified. The local evidence supports fixing these defects. It does not establish that 131% log ingestion caused the live slowdown or that a plan upgrade is necessary.

## Architecture and startup

| Layer | Current implementation |
| --- | --- |
| Client | React 19.2, TanStack Router 1.170.41, TanStack Query 5.101, Tailwind 4.2, Radix, Recharts. Vite 8.2 builds route chunks. Mapbox and MapLibre are feature-specific. |
| Server | TanStack Start 1.168.60 on Nitro 3.0 beta and Node 24. `src/start.ts` registers CSRF protection and client bearer attachment. `src/server.ts` wraps the Node entry and exposes OAuth discovery. APIs under `src/routes/api` cover public lead intake, internal scheduled jobs, and MCP OAuth and tools. |
| Auth and tenant | Supabase JS 2.112. Browser singleton persists the session and refreshes tokens. Each protected server function validates its bearer through GoTrue and creates an RLS-bound client. Joined membership, role configuration and authoritative Super Admin grants resolve separately. Admin client usage is restricted to authorized server paths. |
| Data | PostgreSQL with RLS. Organizations own memberships, leads, workflows, tasks, notes, activities, invitations and chat. Tasks can link to leads and have multiple assignees. Employee profiles reference Auth users. Parcel and assessor catalogs use Storage with versioned paths. Workspace JSON also contains workflow state, role overrides and commercial settings. |
| Integrations | MassGIS, municipal assessor sources, Mapbox/OpenFreeMap, optional Google Drive, a FastAPI/Python proposal engine, and separate Customer and Installer Portals. |
| Config | `vite.config.ts` uses the Vercel preset. `vercel.json` installs with the frozen Bun lockfile and declares cron schedules. `.env.example` documents the browser Supabase URL/public key, matching server project, canonical origin, server-only credentials, and optional integration settings. The generated Vercel function configuration specified Node 24 and streaming. It contained no region or duration override. |

1. Vercel returns the document shell and asset references. CSS, entry JavaScript and route chunks precede React hydration. The shell also links Google Fonts. Protected routes use `ssr: false`, so their data loads in the browser.
2. The root and protected route check the persisted Supabase session. An expired token may require a network refresh. The protected guard gates the workspace mount. Its cached session is only a navigation aid. The server verifies identity independently.
3. `WorkspaceShell` loads the session summary. The server validates Auth, then starts memberships, profile and platform-admin reads in parallel. For each returned membership, authorized settings and Super Admin grants resolve. Active workspace selection is required before the outlet and its queries render.
4. The default dashboard starts its operations query and Calendar independently. The shell also starts inbox count, task badges, notification feed, support unread, and one profile Realtime subscription. Dashboard operations wait for parallel leads, tasks, theme and timeline reads, then resolve actor names. Calendar reads tasks and workflow configuration before looking up matching leads and assignees.
5. Today and Overview mount their extra queries when selected. Overview still waits for the operations response before mounting its Sales Performance component. The default Calendar already renders independently from operations. No route loader duplicates the dashboard query.

## Findings and changes

| Severity | Status and evidence | Affected code and trigger | Result |
| --- | --- | --- | --- |
| P0 | **Confirmed.** A silent upstream kept the workspace spinner visible beyond 23 seconds. The old root redirect also had no rejection handler. | `src/routes/index.tsx:24` root redirect, `src/routes/_authenticated/route.tsx:8` guard, `src/components/app/workspace.tsx:86` session query, `src/routes/_authenticated/dashboard.tsx:163` operations query. | Bounded navigation and startup reads with cancellation. Operations rejects a missing or invalid payload. Calendar and My Tasks use the same bounded read and their existing retry UI. |
| P0 | **Confirmed.** A failed membership query triggered an identical read, then returned the empty-workspace state even when both queries errored. | `src/lib/orgs.functions.ts:64`, `getSessionSummary`; upstream membership errors. | Membership failures now reach the retry screen. A verified empty result still shows “No workspace assigned.” |
| P1 | **Confirmed.** A successful first Realtime subscribe invalidated `session-summary` even with no profile update. One duplicate persisted for each fresh dashboard fixture run before the fix. | `src/components/app/workspace.tsx:133`, profile subscription; `src/lib/profile.ts:17`, profile query list. | First acknowledgement leaves existing reads alone. Actual profile updates and reconnect reconciliation still invalidate affected data. |
| P1 | **Confirmed.** Startup repeated the membership lookup and downloaded the same workspace theme twice per membership, including on its 30-second poll. | `src/lib/orgs.functions.ts:64` and `src/lib/roles.server.ts:56`, `loadSessionMembership` at line 216. | Reuse the authenticated membership row and read theme once for branding and access resolution. Existing role checks and authoritative Super Admin grants remain. One-workspace session summary performs 1 Auth and 5 data calls, previously 1 Auth and 7 data calls. |
| P1 | **Confirmed mechanism.** A failed summary read attempted token refresh regardless of cause and could repeat through TanStack Query. On failure, the browser still received HTTP 200 in the fixture because Start serializes application errors. | `src/components/app/workspace.tsx:86`, `src/integrations/supabase/auth-middleware.ts:25` and installed TanStack Start response serializer. | Refresh once on an explicit unauthorized response only. Auth infrastructure failures go to recovery. Removed automatic retries for startup panels and the membership read. No mutation retry was added. |
| P1 | **Confirmed from code.** Switching organizations invalidated all active queries, including the old workspace. Auth changes also invalidated unrelated datasets. | `src/components/app/workspace.tsx:276`, `src/routes/__root.tsx:107`, `src/lib/auth-session-events.ts:3`. | Remove the prior tenant’s keyed queries and let the new organization mount scoped reads. Clear the cache on sign-out and account change. Profile updates invalidate profile consumers. Defer route invalidation outside the SDK callback. |
| P2 | **Confirmed from query shape.** The Unread filter counted the same set twice. | `src/lib/workspace-notifications.functions.ts:65`, `listWorkspaceNotifications` with `unreadOnly=true`. | Reuse the filtered page’s exact total as the unread count. The default feed still provides an independent unread count. |
| P1 | **Confirmed request volume, live cost unverified.** A visible idle dashboard maintains session, task count, notification and support polls. Each poll can involve Auth and multiple Supabase requests. | `src/components/app/workspace.tsx:111`, `workspace.tsx:236`, `workspace-notifications.tsx:67`, `support-chat.tsx:37`. | Removed startup amplification. The four intervals remain at 30 seconds for permissions, task assignments and notifications. Consolidate badge reads only after measuring each feed and supported legacy schema. |
| P1 | **Confirmed route-specific volume.** Open Chat can poll one page of messages every five seconds and load workspace and private-channel membership every 30 seconds. Older message pages disable automatic multi-page refetch. | `src/components/app/chat.tsx:115`, line 145 and line 757. | Measure Chat sessions separately from Dashboard. If they dominate, test a head-only poll or RLS-scoped Realtime invalidation before changing freshness. |
| P2 | **Confirmed query growth, live wall time unverified.** Dashboard tasks paginate in 200-row batches. Dashboard leads use one unpaged select and may hit the PostgREST row cap. Priority sorting walks all eligible Leads in 500-row batches. Legacy won leads without a copied estimate can trigger one estimate RPC per visible row. | `src/lib/orgs.functions.ts:247`, `getDashboard`; `src/lib/leads.functions.ts:208` and line 247, `listLeads`. | Track as scale and completeness issues. An RLS-preserving aggregate and a batched estimate fallback need staging parity and row-count evidence. Existing ranking and totals were preserved. |
| P2 | **Confirmed on synthetic SQL only.** A 20,000-task fixture produced `Seq Scan → Sort → Limit` for a Sales dashboard-style query under RLS even with the assignee GIN index installed. | `db/migrations/0015_task_assignees.sql:5`, `db/migrations/0059_personal_sales_tasks.sql:5`, `src/lib/orgs.functions.ts:247`. | Collect representative plans as authenticated Sales and Admin. The local result supports checking role predicates and planner selectivity. It does not establish a missing index or justify weakening RLS. |
| P2 | **Confirmed source pattern, live frequency unverified.** Some user-triggered mutations invalidate all active queries. CSV preview and import run shared duplicate validation sequentially per eligible row. | `src/routes/_authenticated/inbox.tsx:514`, `src/components/app/leads-ui.tsx:244`, `src/lib/leads.functions.ts:1206`, line 1238 and line 1300. | Next pass should map mutation-to-query dependencies and test bounded batches against CSV ordering, duplicate handling and concurrency. Dedupe rules were preserved. |
| P2 | **Confirmed build size, live cold-start contribution unverified.** The baseline Vercel function directory was 15.53 MB uncompressed. The largest individual JS assets were Mapbox feature code at 1.88 MB, a street map asset at 0.93 MB, and the main index asset at 0.57 MB. | `vite.config.ts`, generated Vercel output. Map assets are separate chunks. | Confirm the downloaded assets from a dashboard HAR before splitting code or changing dependencies. No branding, map or chart feature was removed. |
| P2 | **Confirmed dependency chain.** The default dashboard eagerly imported the larger Households component module for a report used only on Overview. | `src/routes/_authenticated/dashboard.tsx`, `DashboardPage` and the Sales Performance import. | Load the report module on demand and show the existing skeleton style while it loads. Keep the default Calendar independent from operations. |
| P3 | **Confirmed source configuration, attribution unverified.** Vercel has 13 monthly slots over days 1–27, plus daily and weekly jobs. PostgreSQL support retention is scheduled every five minutes. GitHub also has a parcel refresh workflow. | `vercel.json:4`; `src/lib/weekly-household-refresh.server.ts:17`; `.github/workflows/refresh-town-parcels.yml:3`; `db/migrations/0033_private_support_chat.sql:109`. | Correlate volume with job windows and deployment environment. The schedule file alone does not prove whether jobs ran. |

### Cache and integration review

- `src/router.tsx:7` defaults to a 60-second stale window, ten-minute garbage collection and no focus refetch. Ordinary Query mount/reconnect semantics still apply, and polling runs independently of stale time. Critical startup reads use a bounded attempt and explicit Retry. Per-query keys and invalidation prefixes are retained. The inbox badge already reuses one query key between the shell and Leads. The audit did not find an unconditional startup invalidation loop.
- Property Explorer uses longer lifetimes for reference data than for CRM assignments. Its municipality options are cached for a day, viewport parcel reads for five minutes, and immutable snapshot chunks by version. Search and resident data stay separate from workspace-scoped assignment filters. Preserve range and pagination behavior before considering virtualization. Measure real map interactions, downloaded chunks and side-panel renders separately from dashboard boot. `src/components/app/property-explorer/startup.ts:32`, `src/components/app/use-parcel-blocks.ts:81`, `src/components/app/property-explorer.tsx:857`.
- Explicit dependencies already budget MassGIS calls and give the proposal-engine call 45 seconds. The new startup limits do not apply to edits, proposal generation or scheduled jobs. Other module-specific retry, offline and loading behavior still needs route-level failure testing. `src/lib/parcels.server.ts:136`, `src/lib/proposal-engine.functions.ts:77`.

## Measurements and verification

Baseline commit `303e564`. The harness runs the production-mode Vercel bundle locally, with synthetic Auth/PostgREST and a Realtime handshake. Chromium starts in a fresh context for each scenario. External URLs are blocked. The default synthetic Supabase adds 60 ms per request. Elapsed dashboard values below are navigation to visible Dashboard heading, so they measure entry into the shell and exclude completion of every dashboard section.

| Scenario | Before | After |
| --- | ---: | ---: |
| Logged-in dashboard heading, one paired sample | 1,300 ms | 1,229 ms |
| Startup CRM server-function calls | 8 | 7 |
| Duplicate server-function calls in normal startup | 1 | 0 |
| Supabase HTTP calls, including Auth | 52 | 42 |
| Auth user validations during startup | 8 | 7 |
| Membership failure | “No workspace assigned,” 4 membership queries | “Unable to load workspace,” 1 membership query |
| Stalled membership backend | Spinner remained after 23 s | Recovery screen in 12.37–12.81 s |
| Warm Tasks → Dashboard navigation | No baseline | Dashboard heading in 156 ms. One server call began in the measurement window |
| Slower backend at 200 ms per hop | No baseline | Heading in 1,748 ms. CRM requests took 870–981 ms |
| Fresh unauthenticated visit | No baseline | Redirect to sign-in and 0 protected calls |
| Expired token with valid refresh | No baseline | One token refresh, then Dashboard |
| Dashboard lead query failed while other reads worked | No baseline | Retry UI in 1,497 ms despite HTTP 200 |
| Membership outage followed by explicit Retry | No baseline | Dashboard heading 998 ms after clicking Retry when the backend recovered |
| Idle dashboard | No baseline | 7 startup calls and 4 expected poll calls over the next 32 seconds |
| Throttled browser, before and after only the lazy import | 9,887 ms to heading and 1,340,423 decoded JS bytes | 9,315 ms and 1,206,872 decoded JS bytes |

One timing pair cannot establish percentiles or Vercel cold-start improvements. The normal after run recorded 312–417 ms browser resource times for CRM calls. `Server-Timing` showed 307–396 ms app time and 78–95 ms for Auth in that run. The Supabase spans summed to 334–576 ms because independent requests ran concurrently. A 200 ms upstream hop put common requests above the 500 ms target. At 150 ms and 200 kB/s on the browser side, the lazy import removed 133,551 decoded JS bytes from default startup, about 10%. The 9.3-second shell in that run still exceeds the target. Staging should measure real compression, caching, resource waterfalls and p50/p95.

The authenticated PostgreSQL reproduction installed the checked-in task migrations, seeded 20,000 synthetic tasks with 1% assigned to the tested Sales account, ran `ANALYZE`, and used `EXPLAIN (ANALYZE, BUFFERS)` on the task lookup with org, open status, date cutoff and assignee predicates. The local PGlite engine took approximately 1.74 s for that scan and sort, returning 200 rows. PostgreSQL version, hardware, cache, distribution and JWT context influence the plan. This is a scale test, not a production latency estimate.

The full Vitest baseline passed 630 tests in 101 files. The expanded suite passed 634 tests in 103 files. Startup deadline tests cover success, a permanently pending dependency, and navigation cancellation. Timing tests exercise concurrent request isolation. Existing role/migration fixtures verify Sales, Admin and Super Admin scope and task history privacy. The Vercel bundle and public-asset boundary checks were run with the project’s existing tooling.

The full live matrix remains open for real credentials, simultaneous tenant users, hosted reconnect/tab switching, production quota limits, the supplied console error, and production-scale data. The fixture tests model browser behavior and controlled failures. They are separate from authenticated staging and live client data.

## Timing and logging

`src/lib/server-timing.server.ts` records request-scoped `app`, `auth`, and `supabase` spans in a `Server-Timing` header for Start server functions, with call counts only. There are no timing log writes, identifiers, credentials, SQL text or payloads in the header. `app` measures delivery of response headers inside the application entry. It can include lazy server entry initialization but excludes platform scheduling and network delivery. `supabase` includes outbound HTTP time to headers and is a sum over calls. PostgreSQL execution time requires database statistics.

Chromium Resource Timing and the fixture capture initial navigation, duplicate endpoint counts and individual fetch durations. Browser DevTools shows `Server-Timing` alongside the network waterfall. A failed request may produce HTTP 200 with a serialized error, so check the rendered result and captured error as well as status. Browser load and paint traces remain the source for client render bottlenecks. There is no always-on browser telemetry collector or automatic export of HAR data.

The reported 1.308 GB ingestion total can contain logs from Auth, PostgREST/API gateways, Postgres, Storage and Realtime. Vercel console logs are a different destination unless a log drain forwards them. The four 30-second dashboard polls correspond to approximately 480 CRM requests per visible dashboard hour, before other activity. Each can generate several upstream service events. Sixteen monthly users is not a request count. Cron, developer environments pointing at the same Supabase project, and retry amplification can add activity. Neither this estimate nor the local reduction establishes the percentage of log bytes due to the CRM.

### Evidence needed from Supabase

1. **Organization → Usage.** Record the billing period, project breakdown, daily log ingestion and any enforcement warning. Pair usage with an incident timestamp in UTC. The billing usage bar gives volume. Check project status, service health and explicit quota, throttling or suspension notices for enforcement. [Log ingestion](https://supabase.com/docs/guides/platform/manage-your-usage/log-ingestion) · [Billing](https://supabase.com/docs/guides/platform/billing-on-supabase)
2. **Project → Logs Explorer.** For a narrow incident window and one quiet comparison window, report counts by source, endpoint category, status and minute. Check API Gateway, Auth, Postgres, Storage and Realtime. Compare the 30-second cadence and cron timestamps. Export aggregates or redacted excerpts. A few representative rows can help estimate bytes per event without spending the remaining log-query quota on large exports.
3. **Project → Observability/Reports and Database → Query Performance** where available. Capture CPU, disk I/O, connections, wait events, and top statements by total time, calls and mean time. Check current region in the project’s settings or infrastructure view. In SQL Editor, check `pg_stat_statements` availability and its statistics reset before comparing windows. [Query statistics](https://supabase.com/docs/guides/database/extensions/pg_stat_statements)

   ```sql
   select queryid, calls, round(total_exec_time::numeric, 1) as total_ms,
          round(mean_exec_time::numeric, 2) as mean_ms, rows,
          shared_blks_read, temp_blks_written
   from extensions.pg_stat_statements
   order by total_exec_time desc
   limit 20;
   ```

   Use the actual extension schema if deployed elsewhere. Capture statement plans on staging using the affected user role and data distribution. SQL Editor’s owner role may bypass RLS. Use read-only `SELECT` plans with a session or transaction statement timeout. Do not run `EXPLAIN ANALYZE` on writes. Inspect `pg_stat_activity` wait summaries and Postgres logging settings before tuning. Keep security, error and audit logs enabled.

### Evidence needed from Vercel and Chromium

1. **Vercel project → Deployment → Functions or Runtime Logs/Observability.** For the incident’s deployment and time window, capture runtime region, invocation duration, cold-start indication if available, memory limit/peak, and timeout/error counts. Use the function’s runtime region. An edge request ID alone can describe a different hop.
2. **Project Settings → Functions and Environment Variables.** Compare the actual function region to the Supabase project region. Compare browser and server Supabase project references separately for Preview and Production. Share matching/mismatching project refs and region names only. Set a closer function region only after measuring the current runtime path and a Preview comparison. [Vercel function regions](https://vercel.com/docs/functions/configuring-functions/region)
3. **Chrome DevTools → Network and Console.** Record a redacted HAR of a fresh and warm Dashboard load and the exact console error plus stack. Keep the status, path, waterfall, response type, and `Server-Timing` fields. Remove Authorization, cookies, account identifiers, search terms, URLs containing signed tokens, and customer response bodies. Record the deployment ID, browser network profile and UTC time. Capture a Performance trace separately if main-thread work dominates.

## Database and infrastructure recommendations

- This audit ships no schema migration, index, region change, pooling change or plan change. Confirm rollout of existing role/task migrations 0058 and 0059 separately. The CRM uses Supabase HTTP clients and does not open a dedicated PostgreSQL connection per Vercel invocation. Pooler saturation still needs service metrics.
- For dashboard scale, measure oldest-task backlog and the PostgREST row limit first. Compare a bounded scoped aggregate for counts and top five leads against the existing helpers and roles. Preserve customer and financial access boundaries. For priority ranking and estimate fallback, measure requested rows and repetitions first, then propose targeted SQL for review.
- Measure reads on the notification view and candidate indexes using actual sort orders, visible tenant sizes and row distributions. Check `pg_stat_statements`, `EXPLAIN` and index usage before adding an index. The task GIN, task org/assignee/status/date, lead org/status and org/created indexes already exist in repository migrations.
- Compare same-region and current-region previews using the same fixture size, auth level and request waterfall. Check cron overlap and duplicate job executions before changing schedules or runtime budgets. Avoid broad function-timeout increases to mask individual slow dependencies.
- An upgrade is **not established as necessary** for these issues. Reassess only if production telemetry shows actual quota enforcement or sustained resource limits after eliminating waste.

## Rollout and rollback

1. Build and deploy to an approved Preview or staging target using the disposable Supabase project. Keep Production untouched. Verify project refs, auth redirect origins and expected migrations.
2. Run fresh, warm, expired-session, logout, organization-switch, offline/reconnect and role tests against staging. Include concurrent Admin and Sales sessions from different organizations and a large fixture. Check that all previously available tasks, leads, reports and notifications remain available to their authorized roles.
3. Capture at least three repeat cold/warm samples and one slow-network sample. Track dashboard shell time, time to Calendar/operations, API p50/p95, duplicate requests, timers while idle, and request counts by Auth/Data category. Compare actual Supabase log rates over aligned windows after rollout.
4. Obtain production approval and promote the verified build. Observe initial errors, latencies and unauthorized responses by role. Set rollback triggers based on the staging baseline, especially tenant access mismatches, expired-session loops, or failure to show recovery UI.
5. If needed, roll back by promoting the prior verified Vercel deployment or reverting the application commit and redeploying through the usual pipeline. This audit introduces no schema/data rollback step. Preserve incident evidence and avoid rerunning writes as part of validation.

## Reproduce locally

Use the optional `playwright-core` runner documented in [staging browser checks](staging-browser-checks.md) plus installed Chrome. In a dedicated terminal at the repository root, build with the synthetic Supabase environment:

```powershell
$env:VITE_SUPABASE_URL = 'http://127.0.0.1:4188'
$env:VITE_SUPABASE_PUBLISHABLE_KEY = 'fixture-publishable'
$env:NITRO_PRESET = 'vercel'
bun run build
$env:CRM_FIXTURE_ASSERT = '1'
node scripts/check-crm-performance.mjs normal warm fresh expired fail dashboard-fail hang recovery idle overview
```

Use `CRM_FIXTURE_HOP_MS=200` for slower Supabase or `CRM_FIXTURE_BROWSER_LATENCY_MS=150` for a shaped browser connection. Compare with the same settings on the baseline. Omit `CRM_FIXTURE_ASSERT` on the baseline when recording known failures. Fixture output is synthetic and the loopback build is for local testing. Clear those terminal overrides and build normally before any deployment.
