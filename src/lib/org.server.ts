import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrgRole } from "./schemas";
import { type PermissionKey, type RoleDefinition } from "./permissions";
import { getUserRoleAndPermissions } from "./roles.server";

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
  if (!orgId) throw new Error("No organization selected");

  const { roleId, roleDef, permissions, baseRole } = await getUserRoleAndPermissions(
    supabase,
    orgId,
    userId,
    true,
  );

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
    orgId,
    role: baseRole,
    customRoleId: roleId,
    roleDef,
    permissions,
    userId,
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
