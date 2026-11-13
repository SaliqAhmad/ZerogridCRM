# Supabase production cutover — November 11, 2026

Production application: `https://zerogrid-crm.vercel.app`.
Active Supabase project: `https://tqpvesfcjtiyrvvuqpqq.supabase.co`.
Previous project: `ecclynxvtsahjunozjxn` (retained; do not delete yet).

## Recovery and reconciliation

- Removed only the replacement project's inspected demo CRM records and demo login,
  with a private pre-cleanup backup and exact-content SQL guards.
- Restored 152 CRM rows, including 18 lead records (including deleted records),
  five profiles, five organization memberships, proposal/settings JSON, activities,
  notes, tasks, invitations, API key records, and audit history.
- Recreated the five original Auth UUIDs with original emails/confirmation states.
  Password hashes, Auth sessions, identity-row IDs, and Auth timestamps were not
  preserved. This was an API-based recovery, not a complete PostgreSQL dump.
- Verified every exported CRM field and storage configuration. The source had no
  storage objects. Migrations through 0010 are installed in the replacement.
- Took fresh snapshots before changing configuration and immediately before
  production promotion. Both comparisons matched; no new source rows or changed
  CRM values needed copying. No destination records were overwritten during cutover.

## Deployment configuration

The existing Vercel project `zerogrid-crm` was updated in Production and Preview:

| Variable | Value source |
| --- | --- |
| `VITE_SUPABASE_URL`, `SUPABASE_URL` | Active project URL above |
| `VITE_SUPABASE_PROJECT_ID` | `tqpvesfcjtiyrvvuqpqq` |
| `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_PUBLISHABLE_KEY` | Replacement project's publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Replacement project's server secret; server only |
| `APP_URL` | `https://zerogrid-crm.vercel.app` |

The ignored local `.env` also points to the replacement, with local `APP_URL` set
to `http://localhost:8080`. Restart an existing development server if it retains
older process-level environment values. The isolated recovery test server used
port 8081 with matching browser and server configuration.

Credential values are intentionally absent from documentation. `.vercelignore`
excludes local environment files and generated output from deployment uploads.
Changing an environment setting requires rebuilding/redeploying; it does not
modify already-built deployments.

Current production deployment in `saliq1`: `dpl_29XyBogwZctWLo6UEGgbzWjFMhrU`.
The hyphenated domain was updated after verifying access to account `saliq-9127`.
Its previous deployment was `dpl_4SQC61oRusDHAx8jaGCgEVhQ7CR2`.
Production and Preview settings now use the replacement project and hyphenated APP_URL.
Live authenticated session/dashboard and callback checks passed. Four private recovery
links were generated with original IDs, names, emails and roles verified unchanged;
recipients must still complete password setup. No recovery emails were sent.
The production build was staged using `--prod --skip-domain` and promoted only
after the build succeeded and reconciliation passed.

## Verification performed

- 210 automated tests passed; TypeScript check passed.
- Administrator completed local password recovery and a fresh password sign-in
  using the replacement project before production promotion.
- Production sign-in, recovery, and CRM page shells return HTTP 200; route chunks
  load successfully. These checks alone do not prove authenticated page behavior.
- Live browser assets contain the replacement URL and publishable key. The inspected
  entry/route modules do not contain the replacement server secret.
- Live server function returns the exact production password-reset callback.
- Anonymous requests to the session function are rejected.
- A temporary replacement-project session successfully called the deployed session
  and dashboard functions, resolved the original account/workspace, and returned
  the expected seven non-deleted lead records. All 18 original lead records remain
  in the database. The temporary verification session was then signed out locally,
  preserving the administrator's other sessions; no password or CRM rows changed.
- This is not a complete manual end-to-end test of every CRM feature or external
  integration. Existing API integrations should use the production app domain;
  any integrations configured directly with the old Supabase project need updating.

## Account recovery and domains

SMTP remains unset. Do not rely on the ordinary “Forgot password?” page for email
delivery. Only the selected administrator's new password was tested; the other
four users need their own private recovery process. Never assign shared passwords
or share account recovery links between users.

Admin-generated recovery links return token fragments, unlike PKCE email requests.
The browser now selects the matching Auth flow only for a complete recovery
fragment on `/auth/reset-password`; other callbacks retain PKCE. Supabase validates
the credentials and removes the consumed fragment. The reset screen verifies the
new password through a fresh password sign-in, then signs out locally and displays
confirmation. Recovery access alone is not treated as proof of password sign-in.

Maintain Supabase's Site URL and exact allowed production callbacks as described in
[`auth-and-domains.md`](auth-and-domains.md). For a later custom domain, update DNS,
Vercel domain settings, `APP_URL`, and Supabase Site URL/redirect allowlists, then
redeploy. Keep browser/server Supabase settings aligned. No source domain change
is required.

## Backups and rollback

Private source/target snapshots, original local configuration, Vercel before/after
configuration, and verification reports are stored outside this repository in the
local `production-cutover-2026-11-11T07-09-09-914Z` recovery folder. They contain
private records or credentials and must not be committed, uploaded, or shared.

Previous production deployment: `dpl_DJFtakQwBXYQP3sDs95xVz2Gbnn6`.
Do not blindly promote the old deployment after new production writes: it points
to the old database. First capture and reconcile replacement-project changes and
review authentication compatibility. The five account passwords in the new project
are independent of credentials in the old project. Keeping the old project intact
provides a recovery source, not automatic ongoing replication.
