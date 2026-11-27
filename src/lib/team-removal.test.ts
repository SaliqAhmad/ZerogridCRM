import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import {
  removeOrganizationMember,
  revokeOrganizationInvitation,
  previewMemberRemoval,
  transferAndRemoveMember,
} from "./team-removal.server";
import { removeOrgMemberAccess } from "./roles.server";

vi.mock("./roles.server", () => ({ removeOrgMemberAccess: vi.fn() }));

type Result = { data?: unknown; error: { code?: string; message?: string } | null };
function fixture() {
  const overrides: Record<string, Result> = {};
  const queries: ReturnType<typeof builder>[] = [];
  function result(table: string, operation: string, single: boolean): Result {
    const override = overrides[`${table}:${operation}:${single ? "single" : "many"}`];
    if (override) return override;
    if (table === "organizations") return { data: { owner_id: "owner" }, error: null };
    if (table === "organization_members" && operation === "read")
      return {
        data: single
          ? { id: "membership", joined_at: null, invited_email: "invited@example.com" }
          : [],
        error: null,
      };
    if (table === "organization_invitations" && operation === "read")
      return {
        data: {
          id: "invitation",
          email: "invited@example.com",
          accepted_at: null,
          revoked_at: null,
        },
        error: null,
      };
    return { data: single ? { id: "removed" } : [], error: null };
  }
  function builder(table: string) {
    let operation = "read";
    const query = {
      table,
      select: vi.fn(),
      eq: vi.fn(),
      is: vi.fn(),
      in: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      maybeSingle: vi.fn(() => Promise.resolve(result(table, operation, true))),
      then: (resolve: (value: Result) => unknown) =>
        Promise.resolve(result(table, operation, false)).then(resolve),
      operation: () => operation,
    };
    for (const method of [query.select, query.eq, query.is, query.in])
      method.mockReturnValue(query);
    query.update.mockImplementation(() => {
      operation = "update";
      return query;
    });
    query.delete.mockImplementation(() => {
      operation = "delete";
      return query;
    });
    return query;
  }
  const getUserById = vi
    .fn()
    .mockResolvedValue({ data: { user: { email: "current@example.com" } }, error: null });
  const deleteUser = vi.fn(() => {
    throw new Error("Never delete global Auth accounts from Teams");
  });
  const client = {
    rpc: vi
      .fn()
      .mockResolvedValue({ data: { leadsTransferred: 2, tasksTransferred: 3 }, error: null }),
    from: vi.fn((table: string) => {
      const query = builder(table);
      queries.push(query);
      return query;
    }),
    auth: { admin: { getUserById, deleteUser } },
  };
  return {
    admin: client as unknown as SupabaseClient,
    overrides,
    queries,
    getUserById,
    deleteUser,
    rpc: client.rpc,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(removeOrgMemberAccess).mockResolvedValue();
});

it("transfers work and removes membership with one database operation", async () => {
  const f = fixture();
  await transferAndRemoveMember(f.admin, "org", "actor", "member", "a".repeat(32), "replacement");
  expect(f.rpc).toHaveBeenCalledExactlyOnceWith("remove_workspace_member", {
    p_org: "org",
    p_actor: "actor",
    p_target: "member",
    p_replacement: "replacement",
    p_revision: "a".repeat(32),
  });
  expect(f.queries).toHaveLength(0);
  expect(f.deleteUser).not.toHaveBeenCalled();
});

it("fails closed while the atomic migration is missing", async () => {
  const f = fixture();
  f.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
  await expect(
    transferAndRemoveMember(f.admin, "org", "actor", "member", "a".repeat(32)),
  ).rejects.toThrow(/migration 0043/);
  expect(f.queries).toHaveLength(0);
});

it("asks for another review when assignments changed", async () => {
  const f = fixture();
  f.rpc.mockResolvedValue({
    data: null,
    error: { code: "40001", message: "Assignments changed. Refresh the removal preview." },
  });
  await expect(
    transferAndRemoveMember(f.admin, "org", "actor", "member", "a".repeat(32), "replacement"),
  ).rejects.toThrow(/Assignments changed/);
  expect(f.queries).toHaveLength(0);
});

it("rejects a malformed preview instead of enabling removal", async () => {
  const f = fixture();
  f.rpc.mockResolvedValue({ data: {}, error: null });
  await expect(previewMemberRemoval(f.admin, "org", "actor", "member")).rejects.toThrow(/preview/);
});

it("removes the verified membership and outstanding links in this workspace, preserving the Auth account", async () => {
  const f = fixture();
  await removeOrganizationMember(f.admin, "org", "member");
  const deletion = f.queries.find(
    (query) => query.table === "organization_members" && query.operation() === "delete",
  )!;
  expect(deletion.eq).toHaveBeenCalledWith("org_id", "org");
  expect(deletion.eq).toHaveBeenCalledWith("user_id", "member");
  expect(deletion.eq).toHaveBeenCalledWith("id", "membership");
  expect(deletion.select).toHaveBeenCalledWith("id");
  const invitationUpdate = f.queries.find((query) => query.table === "organization_invitations")!;
  expect(invitationUpdate.eq).toHaveBeenCalledWith("org_id", "org");
  expect(invitationUpdate.in).toHaveBeenCalledWith("email", [
    "current@example.com",
    "invited@example.com",
  ]);
  expect(invitationUpdate.is).toHaveBeenCalledWith("accepted_at", null);
  for (const table of ["leads", "lead_tasks"]) {
    const query = f.queries.find((query) => query.table === table)!;
    expect(query.update).toHaveBeenCalledWith({ assigned_to: null });
    expect(query.eq).toHaveBeenCalledWith("org_id", "org");
    expect(query.eq).toHaveBeenCalledWith("assigned_to", "member");
  }
  expect(removeOrgMemberAccess).toHaveBeenCalledWith(f.admin, "org", "member");
  expect(f.deleteUser).not.toHaveBeenCalled();
});

it("rejects zero-row deletes rather than reporting success", async () => {
  const f = fixture();
  f.overrides["organization_members:delete:single"] = { data: null, error: null };
  await expect(removeOrganizationMember(f.admin, "org", "member")).rejects.toThrow(/not removed/);
  expect(removeOrgMemberAccess).not.toHaveBeenCalled();
});

it.each([
  { data: null, error: { message: "owner lookup failed" } },
  { data: { owner_id: "member" }, error: null },
])(
  "fails closed when ownership cannot be verified or the target owns the workspace",
  async (outcome) => {
    const f = fixture();
    f.overrides["organizations:read:single"] = outcome;
    await expect(removeOrganizationMember(f.admin, "org", "member")).rejects.toThrow();
    expect(f.getUserById).not.toHaveBeenCalled();
    expect(f.queries.some((query) => query.operation() !== "read")).toBe(false);
  },
);

it("pending-only revocation cannot delete an active membership", async () => {
  const f = fixture();
  f.overrides["organization_members:read:single"] = {
    data: { id: "membership", joined_at: "2026-10-30", invited_email: "invited@example.com" },
    error: null,
  };
  await expect(removeOrganizationMember(f.admin, "org", "member", true)).rejects.toThrow(
    /already joined/,
  );
  expect(f.getUserById).not.toHaveBeenCalled();
});

it("rechecks pending status at deletion to protect a concurrently accepted invitation", async () => {
  const f = fixture();
  await removeOrganizationMember(f.admin, "org", "member", true);
  const deletion = f.queries.find((query) => query.operation() === "delete")!;
  expect(deletion.is).toHaveBeenCalledWith("joined_at", null);
});

it("supports legacy databases without optional invitation/task tables", async () => {
  const f = fixture();
  f.overrides["organization_invitations:update:many"] = { error: { code: "42P01" } };
  f.overrides["lead_tasks:update:many"] = { error: { code: "PGRST205" } };
  await expect(removeOrganizationMember(f.admin, "org", "member")).resolves.toBeUndefined();
});

it("stops on assignment failures instead of silently deleting membership", async () => {
  const f = fixture();
  f.overrides["leads:update:many"] = { error: { message: "write failed" } };
  await expect(removeOrganizationMember(f.admin, "org", "member")).rejects.toThrow(/unassign/);
  expect(f.queries.some((query) => query.operation() === "delete")).toBe(false);
});

it("reports a partial cleanup failure truthfully after successful membership deletion", async () => {
  const f = fixture();
  vi.mocked(removeOrgMemberAccess).mockRejectedValue(new Error("write failed"));
  await expect(removeOrganizationMember(f.admin, "org", "member")).rejects.toThrow(
    /Member removed, but/,
  );
});

it("revokes an invitation by scoped ID and excludes active memberships from legacy cleanup", async () => {
  const f = fixture();
  await revokeOrganizationInvitation(f.admin, "org", "invitation");
  const updates = f.queries.find(
    (query) => query.table === "organization_invitations" && query.operation() === "update",
  )!;
  expect(updates.eq).toHaveBeenCalledWith("id", "invitation");
  expect(updates.eq).toHaveBeenCalledWith("org_id", "org");
  expect(updates.is).toHaveBeenCalledWith("accepted_at", null);
  const legacy = f.queries.find((query) => query.table === "organization_members")!;
  expect(legacy.is).toHaveBeenCalledWith("joined_at", null);
  expect(legacy.eq).toHaveBeenCalledWith("invited_email", "invited@example.com");
});

it("allows retrying cleanup for an already revoked invitation", async () => {
  const f = fixture();
  f.overrides["organization_invitations:read:single"] = {
    data: {
      id: "invitation",
      email: "invited@example.com",
      accepted_at: null,
      revoked_at: "2026-10-30",
    },
    error: null,
  };
  await expect(revokeOrganizationInvitation(f.admin, "org", "invitation")).resolves.toBeUndefined();
  expect(f.queries.some((query) => query.operation() === "update")).toBe(false);
});

it("removes the hidden legacy pending membership so it cannot reappear after revoking its manual link", async () => {
  const f = fixture();
  f.overrides["organization_members:read:many"] = { data: [{ user_id: "member" }], error: null };
  await revokeOrganizationInvitation(f.admin, "org", "invitation");
  const deletion = f.queries.find(
    (query) => query.table === "organization_members" && query.operation() === "delete",
  )!;
  expect(deletion.eq).toHaveBeenCalledWith("org_id", "org");
  expect(deletion.eq).toHaveBeenCalledWith("user_id", "member");
  expect(deletion.is).toHaveBeenCalledWith("joined_at", null);
  expect(removeOrgMemberAccess).toHaveBeenCalledWith(f.admin, "org", "member");
});

it("cannot revoke a consumed invitation instead of removing an active member", async () => {
  const f = fixture();
  f.overrides["organization_invitations:read:single"] = {
    data: { id: "invitation", accepted_at: "2026-10-30" },
    error: null,
  };
  await expect(revokeOrganizationInvitation(f.admin, "org", "invitation")).rejects.toThrow(
    /already been accepted/,
  );
});
