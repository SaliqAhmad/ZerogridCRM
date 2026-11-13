import type { SupabaseClient } from "@supabase/supabase-js";
import {
  rolePermissions,
  DEFAULT_ROLES,
  resolveOrgRoles,
  type PermissionKey,
  type RoleDefinition,
} from "@/lib/permissions";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { workspaceSuperAdmins } from "./super-admin.server";

export type OrgAccessConfig = {
  custom_roles: RoleDefinition[];
  member_roles: Record<string, string>; // userId -> roleId
  proposal_access?: Record<string, boolean>; // userId -> allowed to generate proposals
};

/**
 * Loads role definitions and member role assignments from the organization settings.
 */
export async function getOrgAccessConfig(
  supabase: SupabaseClient,
  orgId: string,
  requireActive = false,
): Promise<OrgAccessConfig> {
  const query = getSupabaseAdmin().from("organizations").select("theme").eq("id", orgId);
  if (requireActive) query.eq("status", "active");
  const { data: org, error } = await query.maybeSingle();

  if (error || !org) {
    if (requireActive) throw new Error("An active workspace membership is required");
    return {
      custom_roles: DEFAULT_ROLES,
      member_roles: {},
      proposal_access: {},
    };
  }

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const customRolesRaw = (theme["custom_roles"] as RoleDefinition[] | null) ?? null;
  const memberRoles = { ...((theme["member_roles"] as Record<string, string> | null) ?? {}) };
  // Role JSON is descriptive; service-only grants are authoritative.
  for (const [id, role] of Object.entries(memberRoles))
    if (role === "super_admin") memberRoles[id] = "admin";
  for (const id of await workspaceSuperAdmins(orgId)) memberRoles[id] = "super_admin";
  const proposalAccess = (theme["proposal_access"] as Record<string, boolean> | null) ?? {};

  return {
    custom_roles: resolveOrgRoles(customRolesRaw),
    member_roles: memberRoles,
    proposal_access: proposalAccess,
  };
}

/**
 * Persists role definitions and/or member assignments to the organization settings.
 */
export async function saveOrgAccessConfig(
  admin: SupabaseClient,
  orgId: string,
  update: Partial<OrgAccessConfig>,
): Promise<OrgAccessConfig> {
  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();

  if (error || !org) throw new Error("Organization not found");

  const currentTheme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const nextTheme = {
    ...currentTheme,
    ...(update.custom_roles !== undefined ? { custom_roles: update.custom_roles } : {}),
    ...(update.member_roles !== undefined
      ? {
          member_roles: {
            ...((currentTheme["member_roles"] as Record<string, string> | null) ?? {}),
            ...update.member_roles,
          },
        }
      : {}),
    ...(update.proposal_access !== undefined
      ? {
          proposal_access: {
            ...((currentTheme["proposal_access"] as Record<string, boolean> | null) ?? {}),
            ...update.proposal_access,
          },
        }
      : {}),
  };

  const { error: updateError } = await admin
    .from("organizations")
    .update({ theme: nextTheme })
    .eq("id", orgId);

  if (updateError) {
    throw new Error(`Failed to save role configuration: ${updateError.message}`);
  }

  return {
    custom_roles: resolveOrgRoles(nextTheme["custom_roles"] as RoleDefinition[]),
    member_roles: (nextTheme["member_roles"] as Record<string, string>) ?? {},
    proposal_access: (nextTheme["proposal_access"] as Record<string, boolean>) ?? {},
  };
}

/** Delete assignments explicitly; saveOrgAccessConfig intentionally merges maps. */
export async function removeOrgMemberAccess(
  admin: SupabaseClient,
  orgId: string,
  userId: string,
): Promise<void> {
  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();
  if (error || !org) throw new Error("Could not load member access settings");
  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const memberRoles = { ...((theme["member_roles"] as Record<string, string> | null) ?? {}) };
  const proposalAccess = {
    ...((theme["proposal_access"] as Record<string, boolean> | null) ?? {}),
  };
  delete memberRoles[userId];
  delete proposalAccess[userId];
  const { data: saved, error: saveError } = await admin
    .from("organizations")
    .update({ theme: { ...theme, member_roles: memberRoles, proposal_access: proposalAccess } })
    .eq("id", orgId)
    .select("id")
    .maybeSingle();
  if (saveError || !saved) throw new Error("Could not clear member access settings");
}

/**
 * Returns the effective role definition and permission keys for a user in an org.
 */
export async function getUserRoleAndPermissions(
  supabase: SupabaseClient,
  orgId: string,
  userId: string,
  requireActive = false,
): Promise<{
  roleId: string;
  roleDef: RoleDefinition;
  permissions: PermissionKey[];
  baseRole: "admin" | "sales";
}> {
  const [{ data: member }, config] = await Promise.all([
    supabase
      .from("organization_members")
      .select("role,joined_at")
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .maybeSingle(),
    getOrgAccessConfig(supabase, orgId, requireActive),
  ]);

  if (!member || (requireActive && !member.joined_at)) {
    throw new Error("User is not a member of this organization");
  }

  const assignedRoleId = config.member_roles[userId] || (member["role"] as string);
  const roleDef: RoleDefinition =
    config.custom_roles.find((r) => r.id === assignedRoleId) ||
    DEFAULT_ROLES.find((r) => r.id === member["role"]) ||
    DEFAULT_ROLES.find((r) => r.id === "viewer")!;

  const explicitProposalAccess = config.proposal_access?.[userId];
  let effectivePermissions = rolePermissions(roleDef);

  if (
    roleDef.id === "admin" ||
    roleDef.baseRole === "admin" ||
    (member["role"] as string) === "admin"
  ) {
    // Administrative permissions still exclude Super Admin financial privileges.
    effectivePermissions = rolePermissions(roleDef);
  } else if (explicitProposalAccess === true) {
    if (!effectivePermissions.includes("proposals.create")) {
      effectivePermissions.push("proposals.create");
    }
    if (!effectivePermissions.includes("proposals.view")) {
      effectivePermissions.push("proposals.view");
    }
  } else if (explicitProposalAccess === false) {
    effectivePermissions = effectivePermissions.filter((p) => p !== "proposals.create");
  }

  return {
    roleId: roleDef.id,
    roleDef: {
      ...roleDef,
      permissions: effectivePermissions,
    },
    permissions: effectivePermissions,
    baseRole: roleDef.baseRole,
  };
}
