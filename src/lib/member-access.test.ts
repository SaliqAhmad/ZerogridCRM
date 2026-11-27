import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { memberPermissions, removeOrgMemberAccess } from "./roles.server";
import { DEFAULT_ROLES } from "./permissions";

it("actually deletes role and proposal overrides while preserving unrelated organization data", async () => {
  const theme = {
    member_roles: { removed: "viewer", kept: "manager" },
    proposal_access: { removed: true, kept: false },
    admin_proposal_access: { removed: false, kept: false },
    proposals: { proposal: { number: "ZG-1" } },
    workflow_config: { stages: [] },
    primary: "#ffffff",
  };
  const update = vi.fn();
  const eq = vi.fn();
  const select = vi.fn();
  const query = {
    select,
    eq,
    update,
    single: vi.fn().mockResolvedValue({ data: { theme }, error: null }),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: "org" }, error: null }),
  };
  for (const method of [update, eq, select]) method.mockReturnValue(query);
  const admin = { from: vi.fn().mockReturnValue(query) } as unknown as SupabaseClient;
  await removeOrgMemberAccess(admin, "org", "removed");
  expect(update).toHaveBeenCalledWith({
    theme: {
      ...theme,
      member_roles: { kept: "manager" },
      proposal_access: { kept: false },
      admin_proposal_access: { kept: false },
    },
  });
  expect(eq).toHaveBeenCalledWith("id", "org");
  expect(theme.member_roles).toHaveProperty("removed"); // Input was not mutated.
});

it("keeps Super Admin Proposal Tool access and honors only dedicated overrides for regular Admins", () => {
  const admin = DEFAULT_ROLES[0];
  const superAdmin = DEFAULT_ROLES.find((role) => role.id === "super_admin")!;
  const config = {
    custom_roles: DEFAULT_ROLES,
    member_roles: {},
    proposal_access: { legacy: false },
    admin_proposal_access: { restricted: false },
  };
  expect(memberPermissions(config, admin, "legacy")).toContain("proposals.create");
  expect(memberPermissions(config, admin, "restricted")).not.toContain("proposals.create");
  expect(memberPermissions(config, superAdmin, "restricted")).toContain("proposals.create");
});

it("reserves key management for the protected Dev grant, including with legacy role settings", () => {
  const config = { custom_roles: DEFAULT_ROLES, member_roles: {} };
  for (const role of DEFAULT_ROLES) {
    expect(
      memberPermissions(
        config,
        { ...role, permissions: [...role.permissions, "api_keys.manage"] },
        "user",
      ),
    ).not.toContain("api_keys.manage");
  }
  const superAdmin = DEFAULT_ROLES.find((role) => role.id === "super_admin")!;
  expect(memberPermissions(config, superAdmin, "user", true)).toContain("api_keys.manage");
});
