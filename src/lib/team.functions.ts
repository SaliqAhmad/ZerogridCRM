import { crmUuid } from "@/lib/validation";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import {
  createOrganizationInvitation,
  listManualInvitations,
  rotateManualInvitation,
} from "@/lib/invitations.server";
import { requireInvitableRole } from "@/lib/invitation-policy";
import {
  removeOrganizationMember,
  revokeOrganizationInvitation,
  previewMemberRemoval,
  transferAndRemoveMember,
} from "@/lib/team-removal.server";
import { memberInviteSchema } from "@/lib/schemas";
import {
  getOrgAccessConfig,
  getUserRoleAndPermissions,
  memberPermissions,
  saveOrgAccessConfig,
} from "@/lib/roles.server";
import {
  DEFAULT_ROLES,
  WORKSPACE_DEVELOPER_ROLE_NAME,
  type PermissionKey,
  type RoleDefinition,
} from "@/lib/permissions";
import { workspaceCoowners } from "@/lib/coownership.server";
import { isWorkspaceDev } from "@/lib/super-admin.server";

export type Member = {
  invitation_id?: string;
  id: string;
  user_id: string;
  role: string; // custom or system role id
  base_role?: RoleDefinition["baseRole"];
  role_name: string;
  role_color?: string | undefined;
  permissions?: PermissionKey[] | undefined;
  email: string;
  full_name: string | null;
  avatar_path?: string | null;
  joined_at: string | null;
  invited_at: string;
  is_owner: boolean;
  is_dev?: boolean;
  status: "active" | "pending";
  can_generate_proposals?: boolean | undefined;
};

export type AssignableMember = Pick<
  Member,
  | "user_id"
  | "full_name"
  | "email"
  | "avatar_path"
  | "role"
  | "base_role"
  | "permissions"
  | "status"
  | "joined_at"
>;

/** Active identities for assignment controls, without invitation or access-management details. */
export const listAssignableMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<AssignableMember[]> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    const { data: rows, error } = await supabase
      .from("organization_members")
      .select("user_id,role,joined_at")
      .eq("org_id", data.orgId)
      .not("joined_at", "is", null);
    if (error) throw new Error("Could not load available assignees.");
    if (!rows?.length) return [];
    const [config, profiles] = await Promise.all([
      getOrgAccessConfig(supabase, data.orgId),
      supabase
        .from("profiles")
        .select("id,full_name,email,avatar_url")
        .in(
          "id",
          rows.map((row) => row.user_id),
        ),
    ]);
    if (profiles.error) throw new Error("Could not load available assignees.");
    const byId = new Map((profiles.data ?? []).map((profile) => [profile.id, profile]));
    return rows.map((row) => {
      const profile = byId.get(row.user_id);
      const role =
        config.custom_roles.find(
          (role) => role.id === (config.member_roles[row.user_id] ?? row.role),
        ) ?? DEFAULT_ROLES.find((role) => role.id === row.role)!;
      return {
        user_id: row.user_id,
        full_name: profile?.full_name ?? null,
        email: profile?.email ?? "",
        avatar_path: profile?.avatar_url ?? null,
        role: role.id,
        base_role: role.baseRole,
        permissions: memberPermissions(
          config,
          role,
          row.user_id,
          isWorkspaceDev(data.orgId, row.user_id, role.id),
        ),
        status: "active" as const,
        joined_at: row.joined_at,
      };
    });
  });

export const listMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<Member[]> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "team.view");

    const [{ data: rows, error: memberErr }, { data: org }, config, ownership] = await Promise.all([
      supabase
        .from("organization_members")
        .select("id, user_id, role, joined_at, invited_at, invited_email")
        .eq("org_id", data.orgId)
        .order("created_at", { ascending: true }),
      supabase.from("organizations").select("owner_id").eq("id", data.orgId).maybeSingle(),
      getOrgAccessConfig(supabase, data.orgId),
      workspaceCoowners(
        (await import("@/integrations/supabase/client.server")).getSupabaseAdmin(),
        data.orgId,
      ),
    ]);

    if (memberErr) {
      console.error("Failed to load organization members:", memberErr);
      throw new Error("We couldn’t load team members. Try again.");
    }

    const memberList = rows ?? [];
    const userIds = [...new Set(memberList.map((m) => m["user_id"] as string))];

    const { data: profileRows } =
      userIds.length > 0
        ? await supabase
            .from("profiles")
            .select("id, full_name, email, avatar_url")
            .in("id", userIds)
        : { data: [] };

    const profileMap = new Map<
      string,
      { full_name: string | null; email: string; avatar_url: string | null }
    >();
    for (const p of profileRows ?? []) {
      profileMap.set(p.id, p);
    }

    const ownerId = (org?.["owner_id"] as string | null) ?? null;

    const members: Member[] = memberList.map((row) => {
      const memberUserId = row["user_id"] as string;
      const p = profileMap.get(memberUserId);

      const assignedRoleId = config.member_roles[memberUserId] || (row["role"] as string);
      const roleDef: RoleDefinition =
        config.custom_roles.find((r) => r.id === assignedRoleId) ||
        DEFAULT_ROLES.find((r) => r.id === row["role"]) ||
        DEFAULT_ROLES[0]!;

      const joinedAt = (row["joined_at"] as string | null) ?? null;
      const isDev = Boolean(joinedAt) && isWorkspaceDev(data.orgId, memberUserId, roleDef.id);
      const permissions = memberPermissions(config, roleDef, memberUserId, isDev);

      return {
        id: row["id"] as string,
        user_id: memberUserId,
        role: roleDef.id,
        base_role: roleDef.baseRole,
        role_name: isDev ? WORKSPACE_DEVELOPER_ROLE_NAME : roleDef.name,
        role_color: isDev
          ? "bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/30"
          : roleDef.color,
        is_dev: isDev,
        permissions,
        email: p?.email ?? (row["invited_email"] as string | null) ?? "",
        full_name: p?.full_name ?? null,
        avatar_path: p?.avatar_url ?? null,
        joined_at: joinedAt,
        invited_at: row["invited_at"] as string,
        is_owner: ownership.available
          ? ownership.userIds.includes(memberUserId)
          : memberUserId === ownerId,
        status: joinedAt ? "active" : "pending",
        can_generate_proposals: permissions.includes("proposals.create"),
      };
    });
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { invitations } = await listManualInvitations(getSupabaseAdmin(), data.orgId);
    for (const invitation of invitations) {
      const role = config.custom_roles.find((r) => r.id === invitation.role_id);
      members.push({
        id: invitation.id,
        invitation_id: invitation.id,
        user_id: "",
        role: invitation.role_id,
        role_name: role?.name ?? invitation.role_id,
        role_color: role?.color,
        email: invitation.email,
        full_name: invitation.full_name,
        joined_at: null,
        invited_at: invitation.created_at,
        is_owner: false,
        status: "pending",
        can_generate_proposals: role?.permissions.includes("proposals.create") ?? false,
      });
    }
    return members.filter(
      (member) =>
        member.invitation_id ||
        member.status === "active" ||
        !invitations.some((invitation) => invitation.email === member.email.toLowerCase()),
    );
  });

export const inviteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), member: memberInviteSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const actor = await requireOrgMembership(supabase, userId, data.orgId, "team.invite");
    const config = await getOrgAccessConfig(supabase, data.orgId);
    const role = requireInvitableRole(actor, config.custom_roles, data.member.role);

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await createOrganizationInvitation({
      admin: getSupabaseAdmin(),
      email: data.member.email,
      fullName: data.member.full_name,
      orgId: data.orgId,
      role,
      invitedBy: userId,
    });

    return result;
  });

/** Generate a fresh manual link; rotating it invalidates the previous link. */
export const resendInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        memberUserId: crmUuid().optional(),
        invitationId: crmUuid().optional(),
      })
      .refine(
        (input) => Boolean(input.memberUserId) !== Boolean(input.invitationId),
        "Select one invitation",
      )
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const actor = await requireOrgMembership(supabase, userId, data.orgId, "team.invite");
    const config = await getOrgAccessConfig(supabase, data.orgId);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    if (data.invitationId) {
      const { data: invitation, error } = await admin
        .from("organization_invitations")
        .select("role_id")
        .eq("org_id", data.orgId)
        .eq("id", data.invitationId)
        .is("accepted_at", null)
        .is("revoked_at", null)
        .maybeSingle();
      if (error || !invitation) throw new Error("Pending invitation not found");
      requireInvitableRole(actor, config.custom_roles, invitation.role_id as string);
      return rotateManualInvitation(admin, data.orgId, data.invitationId, userId);
    }

    const { data: member, error } = await supabase
      .from("organization_members")
      .select("joined_at, invited_email, role")
      .eq("org_id", data.orgId)
      .eq("user_id", data.memberUserId!)
      .maybeSingle();

    if (error) throw new Error("Could not load invitation");
    if (!member) throw new Error("Member not found");
    if (member["joined_at"]) throw new Error("This person has already joined");
    const email = member["invited_email"] as string | null;
    if (!email) throw new Error("No invite email on file");

    const role = requireInvitableRole(
      actor,
      config.custom_roles,
      config.member_roles[data.memberUserId!] || (member["role"] as string),
    );
    return createOrganizationInvitation({
      admin,
      orgId: data.orgId,
      email,
      fullName: email.split("@")[0]!,
      role,
      invitedBy: userId,
    });
  });

/** Revokes a pending invitation */
export const revokeInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        memberUserId: crmUuid().optional(),
        invitationId: crmUuid().optional(),
      })
      .refine(
        (input) => Boolean(input.memberUserId) !== Boolean(input.invitationId),
        "Select one invitation",
      )
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "team.invite");

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    if (data.invitationId) {
      await revokeOrganizationInvitation(admin, data.orgId, data.invitationId);
    } else {
      await removeOrganizationMember(admin, data.orgId, data.memberUserId!, true);
    }
    return { ok: true };
  });

export const updateMemberRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        memberUserId: crmUuid(),
        role: z.string().trim().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const actor = await requireOrgMembership(supabase, userId, data.orgId, "team.manage_roles");
    if (data.memberUserId === userId) throw new Error("You can’t change your own role.");
    const [config, target] = await Promise.all([
      getOrgAccessConfig(supabase, data.orgId, true),
      getUserRoleAndPermissions(supabase, data.orgId, data.memberUserId, true),
    ]);
    if (isWorkspaceDev(data.orgId, data.memberUserId, target.roleId))
      throw new Error(`This ${WORKSPACE_DEVELOPER_ROLE_NAME} role is protected.`);
    if (target.baseRole === "admin" && actor.customRoleId !== "super_admin")
      throw new Error("Only a Super Admin can change an Admin’s role.");
    const ownership = await workspaceCoowners(
      (await import("@/integrations/supabase/client.server")).getSupabaseAdmin(),
      data.orgId,
    );
    if (ownership.userIds.includes(data.memberUserId))
      throw new Error("This Super Admin’s role is protected.");
    const targetRole = config.custom_roles.find((r) => r.id === data.role);
    if (!targetRole) throw new Error("Role definition not found");
    if (targetRole.baseRole === "admin" && actor.customRoleId !== "super_admin")
      throw new Error("Only a Super Admin can assign an administrator role.");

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

    const { data: org, error: orgError } = await supabase
      .from("organizations")
      .select("owner_id")
      .eq("id", data.orgId)
      .maybeSingle();

    if (orgError || !org) throw new Error("Could not verify workspace ownership.");
    if (org.owner_id === data.memberUserId) {
      throw new Error("The workspace owner’s role is protected.");
    }

    // Update DB base role column
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const { error } = await admin.rpc("set_workspace_member_role", {
      p_org_id: data.orgId,
      p_actor: userId,
      p_user_id: data.memberUserId,
      p_role_id: targetRole.id,
    });
    if (error)
      throw new Error(
        error.code === "PGRST202"
          ? "Role changes are temporarily unavailable. Contact your workspace administrator."
          : "We couldn’t update this member’s role. Refresh the list and try again.",
      );

    return { ok: true };
  });

export const getMemberRemovalPreview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), memberUserId: crmUuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "team.manage_roles");
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    return previewMemberRemoval(getSupabaseAdmin(), data.orgId, context.userId, data.memberUserId);
  });

export const removeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        memberUserId: crmUuid(),
        revision: z.string().regex(/^[a-f0-9]{32}$/),
        replacementUserId: crmUuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const actor = await requireOrgMembership(supabase, userId, data.orgId, "team.manage_roles");
    if (data.memberUserId === userId) throw new Error("You can’t remove yourself from Team.");

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const target = await getUserRoleAndPermissions(supabase, data.orgId, data.memberUserId, true);
    if (target.roleId === "super_admin")
      throw new Error(
        "Demote this Super Admin before removing them. Only a Super Admin can do that.",
      );
    if (target.baseRole === "admin" && actor.customRoleId !== "super_admin")
      throw new Error("Only a Super Admin can remove an Admin.");
    await transferAndRemoveMember(
      getSupabaseAdmin(),
      data.orgId,
      userId,
      data.memberUserId,
      data.revision,
      data.replacementUserId,
    );
    return { ok: true };
  });

/**
 * Called when an invited user accepts their invitation and sets their password.
 * Marks organization_members.joined_at = now() and updates their profile.
 */
export const completeInviteAcceptance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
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
