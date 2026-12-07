import { rolePermissions, type PermissionKey, type RoleDefinition } from "./permissions";

export const ROLE_TEST_COOKIE = "crm_test_role";
export type RoleTesting = {
  actualRoleId: string;
  selectedRoleId: string | null;
  roles: { id: string; name: string }[];
};

export function roleTestingEnabled(nodeEnv: string | undefined, supabaseUrl: string | undefined) {
  return nodeEnv === "development" && supabaseUrl === "https://avumegvzummyfhzpkklk.supabase.co";
}

type Access = {
  roleId: string;
  roleDef: RoleDefinition;
  permissions: PermissionKey[];
  baseRole: "admin" | "sales";
  roleTesting?: RoleTesting;
};

export function applyTestRole(
  access: Access,
  roles: RoleDefinition[],
  orgId: string,
  userId: string,
  cookie: string | undefined,
  enabled: boolean,
): Access {
  if (!enabled || access.baseRole !== "admin") return access;
  // A test selection can only reduce the signed-in administrator's permissions.
  const allowed = roles.filter((role) =>
    rolePermissions(role).every((permission) => access.permissions.includes(permission)),
  );
  let selected: RoleDefinition | undefined;
  try {
    const request = JSON.parse(decodeURIComponent(cookie ?? ""));
    if (request.orgId === orgId && request.userId === userId)
      selected = allowed.find((role) => role.id === request.roleId);
  } catch {
    /* No valid test selection. */
  }
  const roleTesting: RoleTesting = {
    actualRoleId: access.roleId,
    selectedRoleId: selected?.id ?? null,
    roles: allowed.map(({ id, name }) => ({ id, name })),
  };
  if (!selected || selected.id === access.roleId) return { ...access, roleTesting };
  const permissions = rolePermissions(selected);
  return {
    roleId: selected.id,
    roleDef: { ...selected, permissions },
    baseRole: selected.baseRole,
    permissions,
    roleTesting,
  };
}
