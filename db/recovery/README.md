# Replacement project recovery

## Completed recovery and cutover — November 11, 2026

The replacement project is now used by the production CRM at
`https://zerogrid-crm.vercel.app`. Production, preview, and local Supabase settings
were updated to `tqpvesfcjtiyrvvuqpqq`. See
[`docs/supabase-cutover.md`](../../docs/supabase-cutover.md) for verification,
remaining account recovery, and rollback guidance.

The verified replacement-only demo data/login was removed. All 152 exported CRM
rows were restored and compared field by field; all five original Auth UUIDs,
emails, and confirmation states were preserved. Migrations through 0010 are
installed. The final pre-promotion reconciliation found no additional source
records or changed CRM fields to copy. The old project was left intact.

Passwords and Auth sessions were not migrated. The selected administrator completed
password recovery and a fresh password sign-in before cutover. The other users
still need their own recovery. SMTP remains unconfigured; ordinary email reset
delivery has not been verified. Private backups and recovery links are outside Git.

## Original installation procedure (historical; do not rerun on this project)

Destination: `https://tqpvesfcjtiyrvvuqpqq.supabase.co`.
Source: `ecclynxvtsahjunozjxn` (leave unchanged).

1. Open the **replacement** project's SQL Editor. Confirm its dashboard project reference is `tqpvesfcjtiyrvvuqpqq`.
2. Create a query and paste all of `01_schema_new_project.sql`. Run it as the database owner. It installs the 11 repository migrations, including 0009 and 0010, in a single transaction, without demo seeds. The script refuses an existing CRM schema or Auth users; do not bypass these guards. It cannot independently prove the remote project URL, so checking the dashboard reference is still essential.
3. A successful run returns eight feature table names with `installed = true`. Stop on an error and share only the error message; do not continue or rerun unrelated setup scripts.
4. In the local ignored `.env.recovery.local`, put the new project's server-side secret or legacy `service_role` key in `RECOVERY_TARGET_SERVICE_ROLE_KEY`. Never paste the key into chat, a SQL query, or a VITE variable. Do not change the live `.env` or Vercel yet. Leave `RECOVERY_ALLOW_PASSWORD_RESET=false` until the Auth recovery plan is explicitly confirmed.
5. Tell the coding assistant when the schema has succeeded and the private key is configured. It can then perform read-only destination checks before restoring original Auth IDs and preparing the next import stage.

The private CRM restore SQL was generated beside the existing local API recovery snapshot, outside this repository. It contains private records and must not be committed or shared publicly. It requires the five original Auth IDs/emails to exist, refuses a populated CRM destination, temporarily disables only replacement public-table user triggers inside one transaction, preserves every exported column and verifies values/counts before commit. Foreign keys and RLS remain enabled. Auto-created profiles are updated with their original recovered values. The snapshot is not a transactionally consistent PostgreSQL dump; obtain a final source export and reconcile before production cutover.

The API snapshot does not include password hashes, sessions, MFA secrets, unexposed schemas, or platform configuration. The recovered users report email-only providers and no factors, but that does not establish completeness of managed Auth internals. Full password-preserving migration requires a real Auth SQL backup. Original user UUIDs were preserved through the approved separate account recreation and password recovery process described above.

`schema-sources.json` records migration hashes and the bundle hash for review. The package was checked for transaction wrappers, included migrations, seed exclusion and recovery guards. The destination schema was subsequently verified and caught up through 0010. The source database was not modified by the recovery or cutover.
