# Manual invitations and application domains

## Setup required now (no SMTP)

1. Set server-side `APP_URL` in your hosting environment to the current deployed
   origin, including `https://`, with no path/query/fragment. Redeploy after changing
   environment values. Use `http://localhost:8080` locally (or the actual dev port).
   Production mode requires HTTPS and rejects loopback domains. There is no automatic
   fallback to a request origin, hosting hostname, or localhost.
2. In your own Supabase **SQL Editor**, run
   [`0008_manual_team_invitations.sql`](../db/migrations/0008_manual_team_invitations.sql).
   It adds a private invitation table and a service-only acceptance function; it does
   not delete existing memberships or Auth users. The existing `organizations.theme`
   migration must already be applied. Until migration 0008 is applied, existing
   member lists continue working and creating an invitation displays an unavailable
   message explaining which migration to run. No unsafe auth-link fallback is used.
3. Deploy the updated code. Test with a new account and an existing test account.

Keep your existing server `SUPABASE_URL`, public key and `SUPABASE_SERVICE_ROLE_KEY`.
The browser and server Supabase configuration must point to the same project.
Never put the service-role key in a `VITE_` variable. No `VITE_APP_URL` is needed.

SMTP, email templates and Supabase auth callback allowlists are **not required for
the new manual invitation flow**: these links open your app directly and no email
is sent. Password recovery still requires working email delivery; manual invitations
must not be used to reset existing accounts' passwords.

## Manual workflow

1. In Teams, select **Invite Team Member**, enter the intended person's email/name,
   choose a permitted role, and select **Create Invite Link**.
2. Copy the link and send it privately to that person through your existing channel.
   Links expire after seven days and can be accepted once. The raw link is shown
   only when created; the database stores a SHA-256 hash, not the token.
3. The recipient opens it. New users choose and confirm their own password, then
   sign in. Existing users select **I have an account** and sign in with their existing
   password, or accept using an already signed-in matching account.
4. The invitation is bound to that email and organization. Membership, role assignment
   and token consumption happen in one database transaction. No membership or Auth
   user is created merely by generating or inspecting a new manual invitation.
5. Use **New link** for an outstanding invitation to replace a lost/expired link;
   the previous manual link stops working. Use **Revoke** to invalidate it.
   To change a pending invitation's role, revoke it and create a new one.

Manual delivery is the trust check for new accounts. An authorized administrator
must verify the recipient and send the link privately. For a genuinely new account,
the server creates an email-confirmed Supabase account only after a valid invitation
is submitted with a chosen password. This intentionally bypasses email confirmation
for this admin-controlled flow; it does not prove mailbox ownership through email.
Anyone who receives that unused link could create the invited **new** account, so
do not post it publicly. Existing accounts are protected independently: accepting
requires authenticating as that account, and the server never changes an existing
password or returns a Supabase login/recovery/session credential to the inviter.

The token is placed in the URL fragment (`#invite=...`) so ordinary HTTP access logs
and Referer headers do not receive it. The acceptance page submits it in POST bodies.
Do not configure request-body logging for invitation/password endpoints. Link scanners
do not consume invitations just by opening the page.

Inviter permissions are checked on generation, replacement and acceptance. Unknown
roles are rejected; inviters cannot grant permissions they lack. Administrative
roles require an administrative inviter with `team.manage_roles`. Revoked inviter
access blocks outstanding links from that inviter until an authorized admin replaces
the link. An inactive organization cannot accept an invitation.

### Legacy invitations

Existing memberships and old email callbacks remain supported. The broader audit's
legacy pending-membership/RLS rules are unchanged. A legacy pending membership can
be issued a new manual link through **New link**, but it does not reset its existing
Auth account's password. An account that was already created by the old email-invite
flow must use its existing password or the provider's account-recovery process.
Do not delete/recreate an existing account just to bypass authentication.

Previously exposed Supabase authentication links are not revoked by this deployment
or by rotating a new manual link. Review prior access and use provider-supported
account/session recovery procedures if exposure is suspected. Manual link replacement
only invalidates the prior token for that same manual invitation record.

If account creation succeeds but transactional membership acceptance fails (for
example, the invitation was revoked concurrently), the new account has no new
organization membership. Its owner can sign in with the password they chose and
retry with a valid link. No existing account is overwritten on concurrent signup.

## Removing members and revoking invitations

An Auth user record can exist before first sign-in in Supabase's older email-invite
flow. That is a pending identity, not proof of login or accepted membership. The new
manual flow stores the invitation separately; it creates a genuinely new Auth account
when the recipient submits their chosen password, before their first normal sign-in.

**Remove** removes membership in the selected workspace and revokes outstanding
manual invitations for that account in the same workspace. **Revoke** cancels a
pending invitation and removes any matching legacy pending membership, while leaving
active memberships alone. Both actions retain the global Auth account and other
workspaces. Existing Auth rows from old invitations are not automatically deleted.

Removal verifies affected rows and reports persistence failures instead of treating
a zero-row delete as success. Lead/task assignments and per-member role/proposal
overrides are cleaned up. These operations use a service-role client only after the
server checks the caller's organization permission. Teams uses an in-app confirmation
dialog and refreshes the list even if a later cleanup step fails. Multi-step cleanup
is not transactional; errors identify partial completion and the refreshed list shows
the resulting state. No additional SQL migration is needed for these removal fixes;
legacy databases without optional invitation/task tables are supported.

## Email setup later

When enabling password recovery and email delivery, open Supabase **Authentication →
URL Configuration**:

- Set **Site URL** to the canonical deployed application origin.
- Add exact callback URLs for `${APP_URL}/auth/reset-password` and, for legacy/email
  invitations, `${APP_URL}/auth/accept-invite`. Substitute the actual origin; Supabase
  does not interpolate environment variable names in its dashboard.
- Add actual localhost callbacks only in the appropriate development project.
- Prefer separate staging/production projects and exact production redirect URLs.

Under **Email Templates**, preserve a verification link such as
`{{ .ConfirmationURL }}` in **Invite user** and **Reset password**. A bare Site URL
or RedirectTo is not a verification credential. Configure custom SMTP and appropriate
delivery limits for production. Adding SMTP alone will not start sending new manual
invitations; adding automated delivery of the scoped manual links is a future change.

References: [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls),
[Email templates](https://supabase.com/docs/guides/auth/auth-email-templates),
[Admin account creation](https://supabase.com/docs/reference/javascript/auth-admin-createuser).

## Moving to the permanent domain

1. Connect the permanent domain in hosting; verify DNS and HTTPS.
2. Change Production `APP_URL` to the new origin and redeploy. New manual links now
   use that domain without a source change. No database change is needed.
3. Keep the old app domain working until outstanding seven-day manual links expire,
   or replace them through **New link** and share the replacements. If redirecting
   old manual links, preserve the fragment and test an actual invitation.
4. If email callbacks are enabled, add the new callbacks to Supabase before cutover,
   update its Site URL, and retain old callbacks for the outstanding email-link lifetime.
5. Browser sessions are origin-specific; users may need to sign in again on the new
   domain. OAuth providers, if added later, need a separate callback/origin review.

## Verification

Run `npm test`, `npm run typecheck`, and `npm run build` (or Bun equivalents).
Unit tests mock Auth/database clients and do not send email. Apply the migration to
your test Supabase project before performing these integration checks:

- Generate and use a link for a new test email without SMTP configured.
- Invite an existing test account; verify it requires its existing password and
  that none of its other organizations/profile/password changes.
- Try a wrong signed-in account; confirm acceptance is rejected.
- Reuse an accepted link and try expired/revoked/replaced links; confirm rejection.
- Accept the same link concurrently; only one transaction may succeed.
- Verify no membership exists before acceptance and custom roles are assigned after.
- Try a crafted Manager-to-Admin invitation; confirm rejection.
- Verify table/RPC access is denied to `anon` and `authenticated` database roles.
- Confirm member listing degrades gracefully before applying migration 0008.

The additive SQL and hosted Auth integration must be verified against your Supabase
project; mocked unit tests do not execute PostgreSQL's transaction/locking behavior.
