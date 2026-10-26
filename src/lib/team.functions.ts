import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership, ensureUserInOrg } from "@/lib/org.server";
import { memberInviteSchema } from "@/lib/schemas";
import { getOrgAccessConfig, saveOrgAccessConfig } from "@/lib/roles.server";
import { DEFAULT_ROLES, type PermissionKey, type RoleDefinition } from "@/lib/permissions";

export type Member = {
  id: string;
  user_id: string;
  role: string; // custom or system role id
  role_name: string;
  role_color?: string | undefined;
  permissions?: PermissionKey[] | undefined;
  email: string;
  full_name: string | null;
  joined_at: string | null;
  invited_at: string;
  is_owner: boolean;
  status: "active" | "pending";
  can_generate_proposals?: boolean | undefined;
};

export const listMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orgId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<Member[]> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);

    const [{ data: rows, error: memberErr }, { data: org }, config] = await Promise.all([
      supabase
        .from("organization_members")
        .select("id, user_id, role, joined_at, invited_at, invited_email")
        .eq("org_id", data.orgId)
        .order("created_at", { ascending: true }),
      supabase.from("organizations").select("owner_id").eq("id", data.orgId).maybeSingle(),
      getOrgAccessConfig(supabase, data.orgId),
    ]);

    if (memberErr) {
      console.error("Failed to load organization members:", memberErr);
      throw new Error(`Could not load members: ${memberErr.message}`);
    }

    const memberList = rows ?? [];
    const userIds = [...new Set(memberList.map((m) => m["user_id"] as string))];

    const { data: profileRows } =
      userIds.length > 0
        ? await supabase.from("profiles").select("id, full_name, email").in("id", userIds)
        : { data: [] };

    const profileMap = new Map<string, { full_name: string | null; email: string }>();
    for (const p of profileRows ?? []) {
      profileMap.set(p.id, { full_name: p.full_name, email: p.email });
    }

    const ownerId = (org?.["owner_id"] as string | null) ?? null;

    return memberList.map((row) => {
      const memberUserId = row["user_id"] as string;
      const p = profileMap.get(memberUserId);

      const assignedRoleId = config.member_roles[memberUserId] || (row["role"] as string);
      const roleDef: RoleDefinition =
        config.custom_roles.find((r) => r.id === assignedRoleId) ||
        DEFAULT_ROLES.find((r) => r.id === row["role"]) ||
        DEFAULT_ROLES[0]!;

      const joinedAt = (row["joined_at"] as string | null) ?? null;
      const userProposalOverride = config.proposal_access?.[memberUserId];
      const canGenerateProposals =
        userProposalOverride !== undefined
          ? userProposalOverride
          : roleDef.permissions.includes("proposals.create");

      return {
        id: row["id"] as string,
        user_id: memberUserId,
        role: roleDef.id,
        role_name: roleDef.name,
        role_color: roleDef.color,
        permissions: roleDef.permissions,
        email: p?.email ?? (row["invited_email"] as string | null) ?? "",
        full_name: p?.full_name ?? null,
        joined_at: joinedAt,
        invited_at: row["invited_at"] as string,
        is_owner: memberUserId === ownerId,
        status: joinedAt ? "active" : "pending",
        can_generate_proposals: canGenerateProposals,
      };
    });
  });

export const inviteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ orgId: z.string().uuid(), member: memberInviteSchema, origin: z.string().url() })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "team.invite");

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await ensureUserInOrg({
      admin: getSupabaseAdmin(),
      email: data.member.email,
      fullName: data.member.full_name,
      orgId: data.orgId,
      roleId: data.member.role,
      redirectTo: `${data.origin}/auth/accept-invite`,
    });

    return result;
  });

/** Re-sends the invite email to a member who has not joined yet, returning direct invite link */
export const resendInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        memberUserId: z.string().uuid(),
        origin: z.string().url(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "team.invite");

    const { data: member } = await supabase
      .from("organization_members")
      .select("joined_at, invited_email")
      .eq("org_id", data.orgId)
      .eq("user_id", data.memberUserId)
      .maybeSingle();

    if (!member) throw new Error("Member not found");
    if (member["joined_at"]) throw new Error("This person has already joined");
    const email = member["invited_email"] as string | null;
    if (!email) throw new Error("No invite email on file");

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const redirectTo = `${data.origin}/auth/accept-invite`;

    let emailSent = false;
    let emailMessage = "";

    // 1. Trigger email sending
    const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
    if (!inviteError) {
      emailSent = true;
      emailMessage = "Invitation email sent.";
    } else {
      // If already registered/pending in auth.users, send password setup link email
      const { error: resetError } = await admin.auth.resetPasswordForEmail(email, { redirectTo });
      if (!resetError) {
        emailSent = true;
        emailMessage = "Invitation email resent via activation link.";
      } else {
        emailMessage = resetError.message;
      }
    }

    // 2. Generate direct action link
    const { data: linkData } = await admin.auth.admin.generateLink({
      type: "invite",
      email,
      options: { redirectTo },
    });

    let inviteLink = linkData?.properties?.action_link;
    if (!inviteLink) {
      const { data: resetData } = await admin.auth.admin.generateLink({
        type: "recovery",
        email,
        options: { redirectTo },
      });
      inviteLink = resetData?.properties?.action_link;
    }

    return { ok: true, inviteLink, emailSent, emailMessage };
  });

/** Revokes a pending invitation */
export const revokeInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        memberUserId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "team.invite");

    const { error } = await supabase
      .from("organization_members")
      .delete()
      .eq("org_id", data.orgId)
      .eq("user_id", data.memberUserId)
      .is("joined_at", null);

    if (error) throw new Error("Could not revoke the invitation");

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const config = await getOrgAccessConfig(admin, data.orgId);
    if (config.member_roles[data.memberUserId]) {
      const nextMemberRoles = { ...config.member_roles };
      delete nextMemberRoles[data.memberUserId];
      await saveOrgAccessConfig(admin, data.orgId, { member_roles: nextMemberRoles });
    }

    return { ok: true };
  });

export const updateMemberRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        memberUserId: z.string().uuid(),
        role: z.string().trim().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "team.manage_roles");

    const config = await getOrgAccessConfig(supabase, data.orgId);
    const targetRole = config.custom_roles.find((r) => r.id === data.role);
    if (!targetRole) throw new Error("Role definition not found");

    const isTargetAdmin = targetRole.id === "admin" || targetRole.baseRole === "admin";

    if (!isTargetAdmin) {
      // Check that at least one admin remains in this organization
      const { data: members } = await supabase
        .from("organization_members")
        .select("user_id, role")
        .eq("org_id", data.orgId);

      const adminUserIds = (members ?? []).filter((m) => {
        const assigned = config.member_roles[m.user_id] || m.role;
        return assigned === "admin";
      });

      if (adminUserIds.length <= 1 && adminUserIds.some((a) => a.user_id === data.memberUserId)) {
        throw new Error("An organization must keep at least one admin");
      }
    }

    const { data: org } = await supabase
      .from("organizations")
      .select("owner_id")
      .eq("id", data.orgId)
      .maybeSingle();

    if ((org?.["owner_id"] as string | null) === data.memberUserId && !isTargetAdmin) {
      throw new Error("The organization owner must stay an admin");
    }

    // Update DB base role column
    const { error } = await supabase
      .from("organization_members")
      .update({ role: targetRole.baseRole })
      .eq("org_id", data.orgId)
      .eq("user_id", data.memberUserId);

    if (error) throw new Error(`Could not update the member role: ${error.message}`);

    // Update custom role mapping
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    await saveOrgAccessConfig(admin, data.orgId, {
      member_roles: { [data.memberUserId]: targetRole.id },
    });

    return { ok: true };
  });

export const removeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ orgId: z.string().uuid(), memberUserId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "team.manage_roles");

    const { data: org } = await supabase
      .from("organizations")
      .select("owner_id")
      .eq("id", data.orgId)
      .maybeSingle();

    if ((org?.["owner_id"] as string | null) === data.memberUserId) {
      throw new Error("You cannot remove the organization owner");
    }

    const { error } = await supabase
      .from("organization_members")
      .delete()
      .eq("org_id", data.orgId)
      .eq("user_id", data.memberUserId);

    if (error) throw new Error("Could not remove the member");

    // Clean up custom role mapping
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const config = await getOrgAccessConfig(admin, data.orgId);
    if (config.member_roles[data.memberUserId]) {
      const nextMemberRoles = { ...config.member_roles };
      delete nextMemberRoles[data.memberUserId];
      await saveOrgAccessConfig(admin, data.orgId, { member_roles: nextMemberRoles });
    }

    // Their leads in this org become unassigned.
    await supabase
      .from("leads")
      .update({ assigned_to: null })
      .eq("org_id", data.orgId)
      .eq("assigned_to", data.memberUserId);

    return { ok: true };
  });

/**
 * Called when an invited user accepts their invitation and sets their password.
 * Marks organization_members.joined_at = now() and updates their profile.
 */
export const completeInviteAcceptance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        fullName: z.string().trim().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();

    const now = new Date().toISOString();

    // 1. Mark all pending memberships for this user as joined
    const { error: memberError } = await admin
      .from("organization_members")
      .update({ joined_at: now })
      .eq("user_id", userId)
      .is("joined_at", null);

    if (memberError) {
      console.error("Error updating joined_at:", memberError);
    }

    // 2. Update full name in profile if provided
    if (data.fullName) {
      await admin.from("profiles").update({ full_name: data.fullName }).eq("id", userId);
    }

    return { ok: true };
  });
