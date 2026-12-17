import { describe, expect, it } from "vitest";
import { DEFAULT_ROLES, type RoleDefinition } from "./permissions";
import { canInviteRole, requireInvitableRole } from "./invitation-policy";

const admin = DEFAULT_ROLES.find((role) => role.id === "admin")!;
const teamLead: RoleDefinition = {
  id: "team_lead",
  name: "Team Lead",
  description: "Custom sales lead role",
  isSystem: false,
  baseRole: "sales",
  permissions: [
    "leads.view",
    "leads.create",
    "leads.edit",
    "inbox.view",
    "inbox.qualify",
    "team.view",
    "team.invite",
    "proposals.view",
  ],
};
const readOnlyRole: RoleDefinition = {
  id: "read_only",
  name: "Read Only",
  description: "Read-only custom role",
  isSystem: false,
  baseRole: "sales",
  permissions: ["leads.view"],
};
const rolesWithCustom = [...DEFAULT_ROLES, teamLead, readOnlyRole];
const actor = { role: teamLead.baseRole, permissions: teamLead.permissions };

describe("invitation role authorization", () => {
  it("allows delegating roles within the actor's own permissions", () => {
    expect(requireInvitableRole(actor, rolesWithCustom, "sales").id).toBe("sales");
    expect(requireInvitableRole(actor, rolesWithCustom, "read_only").id).toBe("read_only");
  });
  it("blocks privilege escalation to admin and unknown roles", () => {
    expect(() => requireInvitableRole(actor, rolesWithCustom, "admin")).toThrow(/cannot invite/);
    expect(() => requireInvitableRole(actor, rolesWithCustom, "invented")).toThrow(/not found/);
  });
  it("blocks custom roles with additional privileges, including an admin base role", () => {
    const custom: RoleDefinition = { ...teamLead, id: "custom", permissions: ["api_keys.manage"] };
    expect(canInviteRole(actor, custom)).toBe(false);
    expect(canInviteRole(actor, { ...custom, baseRole: "admin", permissions: [] })).toBe(false);
    expect(canInviteRole({ role: "sales", permissions: admin.permissions }, admin)).toBe(false);
  });
  it("requires invitation authority even when the target is read-only", () => {
    expect(canInviteRole({ role: "sales", permissions: ["leads.view"] }, readOnlyRole)).toBe(false);
  });
  it("preserves privileged invitations for authorized admins", () => {
    expect(canInviteRole({ role: "admin", permissions: admin.permissions }, admin)).toBe(true);
  });
});
