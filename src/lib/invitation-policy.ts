import type { PermissionKey, RoleDefinition } from "./permissions";

export type InvitationActor = { role: "admin" | "sales"; permissions: PermissionKey[] };

export function canInviteRole(actor: InvitationActor, role: RoleDefinition): boolean {
  if (!actor.permissions.includes("team.invite")) return false;
  // Promote an existing joined account through the protected member-role action.
  if (role.id === "super_admin") return false;
  if (role.id === "admin" || role.baseRole === "admin") {
    return actor.role === "admin" && actor.permissions.includes("team.manage_roles");
  }
  return role.permissions.every((permission) => actor.permissions.includes(permission));
}

export function requireInvitableRole(
  actor: InvitationActor,
  roles: RoleDefinition[],
  roleId: string,
): RoleDefinition {
  const role = roles.find((candidate) => candidate.id === roleId);
  if (!role) throw new Error("Role definition not found");
  if (!canInviteRole(actor, role)) throw new Error("You cannot invite a member with this role");
  return role;
}
