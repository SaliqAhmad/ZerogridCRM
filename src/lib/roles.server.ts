import type { SupabaseClient } from "@supabase/supabase-js";
import {
  rolePermissions,
  DEFAULT_ROLES,
  resolveOrgRoles,
  type PermissionKey,
  type RoleDefinition,
} from "@/lib/permissions";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { isWorkspaceDev, workspaceSuperAdmins } from "./super-admin.server";
import { getRequestHeader } from "@tanstack/react-start/server";
import {
  applyTestRole,
  roleTestingEnabled,
  ROLE_TEST_COOKIE,
  type RoleTesting,
} from "./role-testing";

export type OrgAccessConfig = {
  custom_roles: RoleDefinition[];
  member_roles: Record<string, string>; // userId -> roleId
  proposal_access?: Record<string, boolean>; // userId -> allowed to generate proposals
  admin_proposal_access?: Record<string, boolean>;
};

export function memberPermissions(
  config: OrgAccessConfig,
  role: RoleDefinition,
  userId: string,
  isDev = false,
) {
  const permissions = rolePermissions(role);
  if (role.id === "super_admin") {
    if (isDev) permissions.push("api_keys.manage");
    return permissions;
  }
  const override =
    role.baseRole === "admin"
      ? config.admin_proposal_access?.[userId]
      : config.proposal_access?.[userId];
  if (override === false)
    return permissions.filter((permission) => permission !== "proposals.create");
  if (override === true) {
    for (const permission of ["proposals.create", "proposals.view"] as const)
      if (!permissions.includes(permission)) permissions.push(permission);
  }
  return permissions;
}

/**
 * Loads role definitions and member role assignments from the organization settings.
 */
export async function getOrgAccessConfig(
  supabase: SupabaseClient,
  orgId: string,
  requireActive = false,
): Promise<OrgAccessConfig> {
  return (await readOrgAccess(orgId, requireActive)).config;
}

async function readOrgAccess(orgId: string, requireActive: boolean, requireTheme = false) {
  const query = getSupabaseAdmin().from("organizations").select("theme").eq("id", orgId);
  if (requireActive) query.eq("status", "active");
  // These independent reads stay request-scoped. Never cache grants across requests.
  const [{ data: org, error }, grants] = await Promise.all([
    query.maybeSingle(),
    workspaceSuperAdmins(orgId),
  ]);

  if (error || !org) {
    if (requireActive) throw new Error("An active workspace membership is required");
    if (requireTheme) throw new Error("Could not load workspace settings. Try again.");
    return {
      theme: null,
      config: { custom_roles: DEFAULT_ROLES, member_roles: {}, proposal_access: {} },
    };
  }

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const customRolesRaw = (theme["custom_roles"] as RoleDefinition[] | null) ?? null;
  const memberRoles = { ...((theme["member_roles"] as Record<string, string> | null) ?? {}) };
  // Role JSON is descriptive; service-only grants are authoritative.
  for (const [id, role] of Object.entries(memberRoles))
    if (role === "super_admin") memberRoles[id] = "admin";
  for (const id of grants) memberRoles[id] = "super_admin";
  const proposalAccess = (theme["proposal_access"] as Record<string, boolean> | null) ?? {};

  return {
    theme,
    config: {
      custom_roles: resolveOrgRoles(customRolesRaw),
      member_roles: memberRoles,
      proposal_access: proposalAccess,
      admin_proposal_access:
        (theme["admin_proposal_access"] as Record<string, boolean> | null) ?? {},
    },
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
  const adminProposalAccess = {
    ...((theme["admin_proposal_access"] as Record<string, boolean> | null) ?? {}),
  };
  delete adminProposalAccess[userId];
  const { data: saved, error: saveError } = await admin
    .from("organizations")
    .update({
      theme: {
        ...theme,
        member_roles: memberRoles,
        proposal_access: proposalAccess,
        admin_proposal_access: adminProposalAccess,
      },
    })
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
  roleTesting?: RoleTesting;
}> {
  return (await getUserRoleAndTheme(supabase, orgId, userId, requireActive)).access;
}

export async function getUserRoleAndTheme(
  supabase: SupabaseClient,
  orgId: string,
  userId: string,
  requireActive: boolean,
) {
  const [{ data: member }, { config, theme }] = await Promise.all([
    supabase
      .from("organization_members")
      .select("role,joined_at")
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .maybeSingle(),
    readOrgAccess(orgId, requireActive),
  ]);

  if (!member || (requireActive && !member.joined_at)) {
    throw new Error("User is not a member of this organization");
  }

  return {
    access: resolveRequestMemberAccess(config, orgId, userId, member),
    theme,
    memberRole: member.role as string,
  };
}

/** Use only for a membership already read under the signed-in user's RLS. */
export async function loadSessionMembership(
  orgId: string,
  userId: string,
  member: { role: string; joined_at: string | null },
) {
  const { config, theme } = await readOrgAccess(orgId, false, true);
  return { access: resolveRequestMemberAccess(config, orgId, userId, member), theme };
}

function resolveRequestMemberAccess(
  config: OrgAccessConfig,
  orgId: string,
  userId: string,
  member: { role: string; joined_at: string | null },
) {
  const access = resolveMemberAccess(config, orgId, userId, member);
  const enabled = roleTestingEnabled(process.env["NODE_ENV"], process.env["SUPABASE_URL"]);
  const cookie = enabled
    ? getRequestHeader("cookie")
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${ROLE_TEST_COOKIE}=`))
        ?.slice(ROLE_TEST_COOKIE.length + 1)
    : undefined;
  return applyTestRole(access, config.custom_roles, orgId, userId, cookie, enabled);
}

/** Resolves active owners using one membership query and one workspace access configuration. */
export async function getActiveMembersAccess(
  supabase: SupabaseClient,
  orgId: string,
  userIds: string[],
) {
  const [{ data, error }, config] = await Promise.all([
    supabase
      .from("organization_members")
      .select("user_id,role,joined_at")
      .eq("org_id", orgId)
      .in("user_id", userIds)
      .not("joined_at", "is", null),
    getOrgAccessConfig(supabase, orgId, true),
  ]);
  if (error) throw new Error("Could not verify active team members.");

  const members = new Map((data ?? []).map((member) => [member.user_id, member]));
  return userIds.map((id) => {
    const member = members.get(id);
    if (!member?.joined_at) throw new Error("User is not a member of this organization");
    return resolveMemberAccess(config, orgId, id, member);
  });
}

function resolveMemberAccess(
  config: OrgAccessConfig,
  orgId: string,
  userId: string,
  member: { role: string; joined_at: string | null },
) {
  const assignedRoleId = config.member_roles[userId] || member.role;
  const roleDef: RoleDefinition =
    config.custom_roles.find((r) => r.id === assignedRoleId) ||
    DEFAULT_ROLES.find((r) => r.id === member.role) ||
    DEFAULT_ROLES.find((r) => r.id === "sales")!;

  const effectivePermissions = memberPermissions(
    config,
    roleDef,
    userId,
    Boolean(member.joined_at) && isWorkspaceDev(orgId, userId, roleDef.id),
  );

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
