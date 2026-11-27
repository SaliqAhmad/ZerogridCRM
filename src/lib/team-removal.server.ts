import type { SupabaseClient } from "@supabase/supabase-js";
import { isInvitationSchemaMissing } from "./invitations.server";
import { removeOrgMemberAccess } from "./roles.server";
import { z } from "zod";

const removalPreviewSchema = z.object({
  leadCount: z.number().int().nonnegative(),
  preleadCount: z.number().int().nonnegative(),
  taskCount: z.number().int().nonnegative(),
  openTaskCount: z.number().int().nonnegative(),
  revision: z.string().regex(/^[a-f0-9]{32}$/),
  leads: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      isPrelead: z.boolean(),
      archived: z.boolean(),
    }),
  ),
  tasks: z.array(
    z.object({ id: z.string().uuid(), title: z.string(), status: z.enum(["open", "done"]) }),
  ),
  replacements: z.array(z.object({ userId: z.string().uuid(), name: z.string() })),
});
export type MemberRemovalPreview = z.infer<typeof removalPreviewSchema>;

function checkRemovalError(error: { code?: string; message?: string } | null) {
  if (!error) return;
  if (isInvitationSchemaMissing(error)) {
    throw new Error("Member removal is unavailable until migration 0043 is applied.");
  }
  if (["42501", "23514", "40001", "P0001"].includes(error.code ?? "") && error.message) {
    throw new Error(error.message);
  }
  throw new Error("Could not confirm member removal. Refresh Team before trying again.");
}

export async function previewMemberRemoval(
  admin: SupabaseClient,
  orgId: string,
  actorId: string,
  targetId: string,
): Promise<MemberRemovalPreview> {
  const { data, error } = await admin.rpc("member_removal_impact", {
    p_org: orgId,
    p_actor: actorId,
    p_target: targetId,
  });
  checkRemovalError(error);
  const parsed = removalPreviewSchema.safeParse(data);
  if (!parsed.success)
    throw new Error("Could not load the member removal preview. Refresh and try again.");
  return parsed.data;
}

export async function transferAndRemoveMember(
  admin: SupabaseClient,
  orgId: string,
  actorId: string,
  targetId: string,
  revision: string,
  replacementId?: string,
): Promise<void> {
  const { error } = await admin.rpc("remove_workspace_member", {
    p_org: orgId,
    p_actor: actorId,
    p_target: targetId,
    p_replacement: replacementId ?? null,
    p_revision: revision,
  });
  checkRemovalError(error);
}

/** Call only after the caller's organization permission has been checked. */
export async function removeOrganizationMember(
  admin: SupabaseClient,
  orgId: string,
  userId: string,
  pendingOnly = false,
): Promise<void> {
  const { data: org, error: orgError } = await admin
    .from("organizations")
    .select("owner_id")
    .eq("id", orgId)
    .maybeSingle();
  if (orgError || !org) throw new Error("Could not verify organization ownership");
  if (org.owner_id === userId) throw new Error("You cannot remove the organization owner");

  const { data: member, error: memberError } = await admin
    .from("organization_members")
    .select("id, joined_at, invited_email")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .maybeSingle();
  if (memberError) throw new Error("Could not load the member");
  if (!member) throw new Error("Member not found. Refresh Teams and try again.");
  if (pendingOnly && member.joined_at)
    throw new Error("This person has already joined. Use Remove instead.");

  const { data: account, error: accountError } = await admin.auth.admin.getUserById(userId);
  if (accountError || !account.user) throw new Error("Could not verify the member account");
  const emails = [
    ...new Set(
      [account.user.email, member.invited_email as string | null]
        .filter((email): email is string => Boolean(email))
        .map((email) => email.trim().toLowerCase()),
    ),
  ];
  if (emails.length) {
    const { error } = await admin
      .from("organization_invitations")
      .update({ revoked_at: new Date().toISOString() })
      .eq("org_id", orgId)
      .in("email", emails)
      .is("accepted_at", null)
      .is("revoked_at", null);
    if (error && !isInvitationSchemaMissing(error))
      throw new Error("Could not revoke outstanding invitation links");
  }

  // Clear assignments while the user is still a member, before revoking access.
  const { error: leadError } = await admin
    .from("leads")
    .update({ assigned_to: null })
    .eq("org_id", orgId)
    .eq("assigned_to", userId);
  if (leadError) throw new Error("Could not unassign the member's leads");
  const { error: taskError } = await admin
    .from("lead_tasks")
    .update({ assigned_to: null })
    .eq("org_id", orgId)
    .eq("assigned_to", userId);
  if (taskError && !isInvitationSchemaMissing(taskError))
    throw new Error("Could not unassign the member's tasks");

  let deletion = admin
    .from("organization_members")
    .delete()
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .eq("id", member.id);
  if (pendingOnly) deletion = deletion.is("joined_at", null);
  const { data: removed, error: deleteError } = await deletion.select("id").maybeSingle();
  if (deleteError?.code === "42501" && deleteError.message.includes("Super Admin"))
    throw new Error(deleteError.message);
  if (deleteError || !removed)
    throw new Error("The member was not removed. Refresh Teams and try again.");
  try {
    await removeOrgMemberAccess(admin, orgId, userId);
  } catch {
    throw new Error(
      "Member removed, but access settings cleanup failed. Reload Teams and check organization settings.",
    );
  }
  // The global Auth account is intentionally preserved, including other workspaces.
}

/** A manual invitation may also have a legacy pending membership behind it. */
export async function revokeOrganizationInvitation(
  admin: SupabaseClient,
  orgId: string,
  id: string,
): Promise<void> {
  const { data: invitation, error } = await admin
    .from("organization_invitations")
    .select("id, email, accepted_at, revoked_at")
    .eq("org_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (error || !invitation)
    throw new Error("Pending invitation not found. Refresh Teams and try again.");
  if (invitation.accepted_at)
    throw new Error("This invitation has already been accepted. Use Remove instead.");
  if (!invitation.revoked_at) {
    const { data: revoked, error: revokeError } = await admin
      .from("organization_invitations")
      .update({ revoked_at: new Date().toISOString() })
      .eq("org_id", orgId)
      .eq("id", id)
      .is("accepted_at", null)
      .select("id")
      .maybeSingle();
    if (revokeError || !revoked)
      throw new Error("Could not revoke invitation. Refresh Teams and try again.");
  }
  const { data: legacyMembers, error: legacyError } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("org_id", orgId)
    .eq("invited_email", invitation.email)
    .is("joined_at", null);
  if (legacyError)
    throw new Error("Link revoked, but pending membership lookup failed. Try again.");
  for (const member of legacyMembers ?? []) {
    await removeOrganizationMember(admin, orgId, member.user_id as string, true);
  }
}
