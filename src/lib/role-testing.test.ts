import { expect, it } from "vitest";
import { DEFAULT_ROLES, rolePermissions } from "./permissions";
import { applyTestRole, roleTestingEnabled } from "./role-testing";

const admin = DEFAULT_ROLES.find((role) => role.id === "admin")!;
const access = {
  roleId: admin.id,
  roleDef: admin,
  baseRole: admin.baseRole,
  permissions: rolePermissions(admin),
};
const cookie = (roleId: string, orgId = "org", userId = "user") =>
  encodeURIComponent(JSON.stringify({ orgId, userId, roleId }));
const apply = (value: string | undefined, enabled = true) =>
  applyTestRole(access, DEFAULT_ROLES, "org", "user", value, enabled);

it("only enables role testing in development", () => {
  const testUrl = "https://avumegvzummyfhzpkklk.supabase.co";
  const prodUrl = "https://tqpvesfcjtiyrvvuqpqq.supabase.co";
  expect(roleTestingEnabled("development", testUrl)).toBe(true);
  expect(roleTestingEnabled("development", prodUrl)).toBe(true);
  expect(roleTestingEnabled("production", testUrl)).toBe(false);
  expect(roleTestingEnabled("production", prodUrl)).toBe(false);
});

it("uses the selected role's server permissions and retains the reset choices", () => {
  const result = apply(cookie("sales"));
  const sales = DEFAULT_ROLES.find((role) => role.id === "sales")!;
  expect(result.roleId).toBe("sales");
  expect(result.baseRole).toBe("sales");
  expect(result.permissions).toEqual(rolePermissions(sales));
  expect(result.permissions).not.toContain("team.manage_roles");
  expect(result.roleTesting?.actualRoleId).toBe("admin");
  expect(result.roleTesting?.selectedRoleId).toBe("sales");
});

it("rejects role escalation, malformed cookies, and another workspace or user's selection", () => {
  for (const value of [
    cookie("super_admin"),
    cookie("sales", "other"),
    cookie("sales", "org", "other"),
    "%",
    undefined,
  ]) {
    expect(apply(value).roleId).toBe("admin");
    expect(apply(value).roleTesting?.selectedRoleId).toBeNull();
  }
  expect(apply(cookie("sales"), false)).toBe(access);
});

it("does not allow a salesperson to activate the switcher with a cookie", () => {
  const sales = DEFAULT_ROLES.find((role) => role.id === "sales")!;
  const actual = {
    roleId: sales.id,
    roleDef: sales,
    baseRole: sales.baseRole,
    permissions: rolePermissions(sales),
  };
  expect(applyTestRole(actual, DEFAULT_ROLES, "org", "user", cookie("admin"), true)).toBe(actual);
});
