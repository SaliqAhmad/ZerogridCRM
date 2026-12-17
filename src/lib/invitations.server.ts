import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAppUrl } from "./app-url.server";
import type { RoleDefinition } from "./permissions";
import { getOrgAccessConfig } from "./roles.server";
import { requireOrgMembership } from "./org.server";
import { requireInvitableRole } from "./invitation-policy";

export type ManualInvitation = {
  id: string;
  org_id: string;
  email: string;
  full_name: string;
  role_id: string;
  invited_by: string;
  expires_at: string;
  created_at: string;
};
const COLUMNS = "id, org_id, email, full_name, role_id, invited_by, expires_at, created_at";
const MIGRATION_MESSAGE =
  "Manual invitations are unavailable. Run db/migrations/0008_manual_team_invitations.sql in Supabase SQL Editor.";
export const invitationTokenPattern = /^[a-f0-9]{64}$/;
export const hashInvitationToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export const isInvitationSchemaMissing = (error: { code?: string } | null) =>
  error?.code === "42P01" || error?.code === "PGRST205" || error?.code === "PGRST202";

export type InvitationDelivery = {
  unavailable: boolean;
  inviteLink: string | null;
  expiresAt: string | null;
  emailSent: false;
  emailMessage: string;
};

function delivery(token: string, expiresAt: string): InvitationDelivery {
  const url = new URL(getAppUrl("/auth/accept-invite"));
  // Fragments are not sent to the web server or in HTTP Referer headers.
  url.hash = new URLSearchParams({ invite: token }).toString();
  return {
    unavailable: false,
    inviteLink: url.href,
    expiresAt,
    emailSent: false,
    emailMessage:
      "Copy this invitation link and send it privately to the invited person. No email was sent.",
  };
}

export async function listManualInvitations(admin: SupabaseClient, orgId: string) {
  const { data, error } = await admin
    .from("organization_invitations")
    .select(COLUMNS)
    .eq("org_id", orgId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  if (isInvitationSchemaMissing(error))
    return { invitations: [] as ManualInvitation[], unavailable: true };
  if (error) throw new Error("Could not load pending invitations");
  return { invitations: (data ?? []) as ManualInvitation[], unavailable: false };
}

export async function createOrganizationInvitation(params: {
  admin: SupabaseClient;
  email: string;
  fullName: string;
  orgId: string;
  role: RoleDefinition;
  invitedBy: string;
}): Promise<InvitationDelivery> {
  getAppUrl("/auth/accept-invite");
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
  const { error } = await params.admin.from("organization_invitations").insert({
    org_id: params.orgId,
    email: params.email.trim().toLowerCase(),
    full_name: params.fullName,
    role_id: params.role.id,
    invited_by: params.invitedBy,
    token_hash: hashInvitationToken(token),
    expires_at: expiresAt,
  });
  if (isInvitationSchemaMissing(error))
    return {
      unavailable: true,
      inviteLink: null,
      expiresAt: null,
      emailSent: false,
      emailMessage: MIGRATION_MESSAGE,
    };
  if (error?.code === "23505")
    throw new Error("A pending invitation already exists. Use New link to replace it.");
  if (error) throw new Error("Could not create invitation");
  return delivery(token, expiresAt);
}

export async function getManualInvitation(
  admin: SupabaseClient,
  token: string,
): Promise<ManualInvitation> {
  if (!invitationTokenPattern.test(token)) throw new Error("Invitation is invalid or expired");
  const { data, error } = await admin
    .from("organization_invitations")
    .select(COLUMNS)
    .eq("token_hash", hashInvitationToken(token))
    .is("accepted_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (isInvitationSchemaMissing(error)) throw new Error(MIGRATION_MESSAGE);
  if (error || !data) throw new Error("Invitation is invalid, expired, or already used");
  return data as ManualInvitation;
}

export async function rotateManualInvitation(
  admin: SupabaseClient,
  orgId: string,
  id: string,
  invitedBy: string,
): Promise<InvitationDelivery> {
  getAppUrl("/auth/accept-invite");
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
  const { data, error } = await admin
    .from("organization_invitations")
    .update({
      token_hash: hashInvitationToken(token),
      expires_at: expiresAt,
      invited_by: invitedBy,
    })
    .eq("id", id)
    .eq("org_id", orgId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (isInvitationSchemaMissing(error)) throw new Error(MIGRATION_MESSAGE);
  if (error || !data) throw new Error("Invitation is no longer pending");
  return delivery(token, expiresAt);
}

export async function validateInvitationAuthority(
  admin: SupabaseClient,
  invitation: ManualInvitation,
) {
  const actor = await requireOrgMembership(
    admin,
    invitation.invited_by,
    invitation.org_id,
    "team.invite",
  );
  const config = await getOrgAccessConfig(admin, invitation.org_id);
  return requireInvitableRole(actor, config.custom_roles, invitation.role_id);
}

export async function acceptManualInvitation(admin: SupabaseClient, token: string, userId: string) {
  const invitation = await getManualInvitation(admin, token);
  const role = await validateInvitationAuthority(admin, invitation);
  const { data, error } = await admin.rpc("accept_organization_invitation", {
    _token_hash: hashInvitationToken(token),
    _user_id: userId,
    _role_id: role.id,
    _base_role: role.baseRole,
  });
  if (isInvitationSchemaMissing(error)) throw new Error(MIGRATION_MESSAGE);
  if (error || !data)
    throw new Error(
      "Could not accept invitation. Sign in with the invited email and check that the link is still valid.",
    );
  return { orgId: data as string };
}

/** Create only: never change an existing password or generate a login/session link. */
export async function registerManualInvitee(
  admin: SupabaseClient,
  token: string,
  password: string,
) {
  const invitation = await getManualInvitation(admin, token);
  await validateInvitationAuthority(admin, invitation);
  const { data, error } = await admin.auth.admin.createUser({
    email: invitation.email,
    password,
    email_confirm: true,
    user_metadata: { full_name: invitation.full_name },
  });
  if (error?.code === "email_exists" || error?.code === "user_already_exists") {
    return { email: invitation.email, outcome: "existing_account" as const };
  }
  if (error?.code === "weak_password") {
    throw new Error(
      "Choose a stronger password that meets this workspace’s password requirements.",
    );
  }
  if (error?.status === 429) {
    throw new Error("Too many attempts. Wait a minute before trying again.");
  }
  if (error || !data.user) {
    console.error("[zerogrid] invitation account creation failed", {
      code: error?.code,
      status: error?.status,
    });
    throw new Error("Account creation is temporarily unavailable. Please try again later.");
  }
  // A failed acceptance leaves no new membership. The person can sign in and retry.
  try {
    await acceptManualInvitation(admin, token, data.user.id);
  } catch {
    // Auth creation and SQL acceptance are separate operations. Keep the account
    // so its owner can authenticate and retry without attempting another signup.
    return { email: invitation.email, outcome: "acceptance_pending" as const };
  }
  return { email: invitation.email };
}
