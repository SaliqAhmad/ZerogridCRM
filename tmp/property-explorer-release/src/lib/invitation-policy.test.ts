import { describe, expect, it } from "vitest";
import { DEFAULT_ROLES, type RoleDefinition } from "./permissions";
import { canInviteRole, requireInvitableRole } from "./invitation-policy";

const admin = DEFAULT_ROLES.find((role) => role.id === "admin")!;
const manager = DEFAULT_ROLES.find((role) => role.id === "manager")!;
const actor = { role: manager.baseRole, permissions: manager.permissions };

describe("invitation role authorization", () => {
  it("allows managers to invite roles within their own permissions", () => {
    expect(requireInvitableRole(actor, DEFAULT_ROLES, "sales").id).toBe("sales");
    expect(requireInvitableRole(actor, DEFAULT_ROLES, "viewer").id).toBe("viewer");
  });
  it("blocks manager-to-admin escalation and unknown roles", () => {
    expect(() => requireInvitableRole(actor, DEFAULT_ROLES, "admin")).toThrow(/cannot invite/);
    expect(() => requireInvitableRole(actor, DEFAULT_ROLES, "invented")).toThrow(/not found/);
  });
  it("blocks custom roles with additional privileges, including an admin base role", () => {
    const custom: RoleDefinition = { ...manager, id: "custom", permissions: ["api_keys.manage"] };
    expect(canInviteRole(actor, custom)).toBe(false);
    expect(canInviteRole(actor, { ...custom, baseRole: "admin", permissions: [] })).toBe(false);
    expect(canInviteRole({ role: "sales", permissions: admin.permissions }, admin)).toBe(false);
  });
  it("requires invitation authority even when the target is read-only", () => {
    expect(canInviteRole({ role: "sales", permissions: ["leads.view"] }, DEFAULT_ROLES[3]!)).toBe(
      false,
    );
  });
  it("preserves privileged invitations for authorized admins", () => {
    expect(canInviteRole({ role: "admin", permissions: admin.permissions }, admin)).toBe(true);
  });
});
