import { beforeEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { getActiveMembersAccess, getUserRoleAndPermissions } from "./roles.server";
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));

function database(role: string, grants: string[] = [], error: object | null = null) {
  const q = (data: unknown, issue: object | null = null) => ({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(async () => ({ data, error: issue })),
    then: (resolve: (data: unknown) => unknown) =>
      Promise.resolve({ data, error: issue }).then(resolve),
  });
  const admin = {
    from: (table: string) =>
      table === "organizations"
        ? q({ theme: { member_roles: { user: role } } })
        : q(
            grants.map((user_id) => ({ user_id })),
            error,
          ),
  } as unknown as SupabaseClient;
  vi.mocked(getSupabaseAdmin).mockReturnValue(admin);
  return { from: () => q({ role: "admin", joined_at: "2026-11-01" }) } as unknown as SupabaseClient;
}
beforeEach(() => vi.resetAllMocks());
it("does not grant financial access from forged Super Admin JSON", async () => {
  const result = await getUserRoleAndPermissions(database("super_admin"), "org", "user", true);
  expect(result.roleId).toBe("admin");
  expect(result.permissions).not.toContain("finances.view");
  expect(result.permissions).not.toContain("proposals.manage_catalog");
});
it("grants Super Admin only from the service-only authority table", async () => {
  const result = await getUserRoleAndPermissions(database("sales", ["user"]), "org", "user", true);
  expect(result.roleId).toBe("super_admin");
  expect(result.permissions).toContain("finances.view");
  expect(result.permissions).toContain("proposals.manage_catalog");
});
it("fails closed before migration and on authority lookup errors", async () => {
  const result = await getUserRoleAndPermissions(
    database("super_admin", [], { code: "42P01" }),
    "org",
    "user",
    true,
  );
  expect(result.roleId).toBe("admin");
  await expect(
    getUserRoleAndPermissions(database("admin", [], { code: "network" }), "org", "user", true),
  ).rejects.toThrow("verify Super Admin");
});

it("resolves batch owners from one scoped membership lookup and one role configuration", async () => {
  database("sales", ["user"]);
  const memberships = [
    { user_id: "user", role: "admin", joined_at: "2026-11-01" },
    { user_id: "salesperson", role: "sales", joined_at: "2026-11-01" },
  ];
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    not: vi.fn().mockResolvedValue({ data: memberships, error: null }),
  };
  const from = vi.fn(() => query);
  const client = { from } as unknown as SupabaseClient;

  const owners = await getActiveMembersAccess(client, "org", ["salesperson", "user"]);

  expect(owners.map(({ roleId }) => roleId)).toEqual(["sales", "super_admin"]);
  expect(from).toHaveBeenCalledExactlyOnceWith("organization_members");
  expect(query.eq).toHaveBeenCalledWith("org_id", "org");
  expect(query.in).toHaveBeenCalledWith("user_id", ["salesperson", "user"]);
  expect(query.not).toHaveBeenCalledWith("joined_at", "is", null);
  expect(getSupabaseAdmin).toHaveBeenCalledTimes(2);

  await expect(getActiveMembersAccess(client, "org", ["user", "missing"])).rejects.toThrow(
    "User is not a member of this organization",
  );
});
