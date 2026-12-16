import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrgRole } from "./schemas";
import { type PermissionKey, type RoleDefinition } from "./permissions";
import { getUserRoleAndTheme } from "./roles.server";

export type OrgContext = {
  orgId: string;
  role: OrgRole;
  customRoleId: string;
  roleDef: RoleDefinition;
  permissions: PermissionKey[];
  userId: string;
};

const RANK: Record<OrgRole, number> = { sales: 1, admin: 2 };

/**
 * Single place where org scoping and authorization are resolved server-side.
 * Supports legacy minRole ("admin" | "sales") as well as granular PermissionKeys.
 */
export async function requireOrgMembership(
  supabase: SupabaseClient,
  userId: string,
  orgId: string,
  requiredAuth?: OrgRole | PermissionKey,
): Promise<OrgContext> {
  return (await requireOrgMembershipWithTheme(supabase, userId, orgId, requiredAuth)).access;
}

/** Returns the server-side settings already read while checking active membership. */
export async function requireOrgMembershipWithTheme(
  supabase: SupabaseClient,
  userId: string,
  orgId: string,
  requiredAuth?: OrgRole | PermissionKey,
): Promise<{
  access: OrgContext;
  theme: Record<string, unknown>;
  memberRole: string;
}> {
  if (!orgId) throw new Error("No organization selected");

  const {
    access: { roleId, roleDef, permissions, baseRole },
    theme,
    memberRole,
  } = await getUserRoleAndTheme(supabase, orgId, userId, true);

  if (requiredAuth) {
    if (requiredAuth === "admin") {
      if (baseRole !== "admin" && roleId !== "admin") {
        throw new Error("Administrator access required");
      }
    } else if (requiredAuth === "sales") {
      if (RANK[baseRole] < RANK["sales"]) {
        throw new Error("You do not have permission to do this");
      }
    } else {
      // It's a granular PermissionKey
      const allowed = permissions.includes(requiredAuth as PermissionKey);
      if (!allowed) {
        throw new Error(`Missing required permission: ${requiredAuth}`);
      }
    }
  }

  return {
    access: {
      orgId,
      role: baseRole,
      customRoleId: roleId,
      roleDef,
      permissions,
      userId,
    },
    theme: theme ?? {},
    memberRole,
  };
}

export async function requirePlatformAdmin(
  supabase: SupabaseClient,
  userId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("platform_admins")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) throw new Error("Platform admin access required");
}
