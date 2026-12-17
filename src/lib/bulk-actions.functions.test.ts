import { beforeEach, expect, it, vi } from "vitest";
import { bulkCrmAction, deleteArchivedPreLeads } from "./bulk-actions.functions";
import { requireOrgMembership } from "./org.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (v: unknown) => v;
    const chain = {
      middleware: () => chain,
      validator: (fn: typeof validate) => {
        validate = fn;
        return chain;
      },
      handler: (fn: (a: unknown) => unknown) => (a: { data: unknown; context: unknown }) =>
        fn({ ...a, data: validate(a.data) }),
    };
    return chain;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./record-access.server", () => ({
  crmReadClient: async () =>
    (await import("@/integrations/supabase/client.server")).getSupabaseAdmin(),
}));
const orgId = "11111111-1111-4111-8111-111111111111",
  id = "22222222-2222-4222-8222-222222222222";
const rpc = vi.fn(),
  maybeSingle = vi.fn();
const q = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle };
const updatedInquiries = vi.fn();
const updateInquiries = {
  update: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  in: vi.fn().mockReturnThis(),
  select: updatedInquiries,
};
const audit = { insert: vi.fn().mockResolvedValue({ error: null }) };
const from = vi.fn((): typeof q | typeof updateInquiries | typeof audit => q);
const run = (kind: string, action: string) =>
  (bulkCrmAction as unknown as (a: unknown) => Promise<unknown>)({
    data: { orgId, action, targets: [{ kind, id }] },
    context: { supabase: {}, userId: "actor" },
  });
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireOrgMembership).mockResolvedValue({
    role: "admin",
    customRoleId: "admin",
    permissions: ["leads.delete", "proposals.view", "inbox.qualify", "inbox.view"],
  } as unknown as Awaited<ReturnType<typeof requireOrgMembership>>);
  vi.mocked(getSupabaseAdmin).mockReturnValue({ from, rpc } as unknown as ReturnType<
    typeof getSupabaseAdmin
  >);
  rpc.mockResolvedValue({ error: null });
  maybeSingle.mockResolvedValue({
    data: { revoked_at: null, deleted_at: null, assigned_to: "actor" },
    error: null,
  });
});
it("rejects permanent deletion of an active key and preserves role restrictions", async () => {
  await expect(run("key", "delete")).rejects.toThrow("Dev");
  vi.mocked(requireOrgMembership).mockResolvedValueOnce({
    role: "admin",
    customRoleId: "super_admin",
    permissions: ["api_keys.manage"],
  } as unknown as Awaited<ReturnType<typeof requireOrgMembership>>);
  await expect(run("key", "delete")).rejects.toThrow("revoke");
  expect(rpc).not.toHaveBeenCalled();
  vi.mocked(requireOrgMembership).mockResolvedValueOnce({
    role: "sales",
    customRoleId: "manager",
    permissions: [],
  } as unknown as Awaited<ReturnType<typeof requireOrgMembership>>);
  await expect(run("key", "delete")).rejects.toThrow("Dev");
  expect(rpc).not.toHaveBeenCalled();
});
it("checks record ownership before allowing archive and handles a missing migration explicitly", async () => {
  vi.mocked(requireOrgMembership).mockResolvedValueOnce({
    role: "sales",
    customRoleId: "sales",
    permissions: ["leads.delete"],
  } as unknown as Awaited<ReturnType<typeof requireOrgMembership>>);
  maybeSingle.mockResolvedValueOnce({
    data: { assigned_to: "someone_else", deleted_at: null },
    error: null,
  });
  await expect(run("lead", "archive")).rejects.toThrow("not assigned");
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } });
  await expect(run("lead", "archive")).rejects.toThrow("0027");
});
it("sends archive snapshots to the atomic RPC and never permits permanent lead deletion", async () => {
  await expect(run("lead", "archive")).resolves.toEqual({ count: 1 });
  expect(rpc).toHaveBeenCalledWith(
    "crm_bulk_action",
    expect.objectContaining({
      p_actor: "actor",
      p_items: [{ kind: "lead", id, expected: null, owner: "actor" }],
    }),
  );
  rpc.mockClear();
  await expect(async () => run("lead", "delete")).rejects.toThrow("Permanent deletion");
  expect(rpc).not.toHaveBeenCalled();
});

it("soft-deletes only selected, active pre-leads in the workspace and audits confirmed changes", async () => {
  from.mockReturnValueOnce(updateInquiries).mockReturnValueOnce(audit);
  updatedInquiries.mockResolvedValueOnce({ data: [{ id }], error: null });
  await expect(run("inquiry", "archive")).resolves.toEqual({ count: 1 });
  expect(updateInquiries.update).toHaveBeenCalledWith({ deleted_at: expect.any(String) });
  expect(updateInquiries.eq).toHaveBeenCalledWith("org_id", orgId);
  expect(updateInquiries.eq).toHaveBeenCalledWith("is_prelead", true);
  expect(updateInquiries.is).toHaveBeenCalledWith("deleted_at", null);
  expect(updateInquiries.in).toHaveBeenCalledWith("id", [id]);
  expect(audit.insert).toHaveBeenCalledWith([expect.objectContaining({ target_id: id })]);
  expect(rpc).not.toHaveBeenCalled();
});

it("blocks unauthorized inquiry deletion and excludes stale or reassigned records", async () => {
  const scoped = {
    role: "sales",
    customRoleId: "sales",
    permissions: ["inbox.view"],
  } as unknown as Awaited<ReturnType<typeof requireOrgMembership>>;
  vi.mocked(requireOrgMembership).mockResolvedValueOnce(scoped);
  await expect(run("inquiry", "archive")).rejects.toThrow("Permission");
  expect(from).not.toHaveBeenCalled();

  vi.mocked(requireOrgMembership).mockResolvedValueOnce({
    ...scoped,
    permissions: ["inbox.view", "leads.delete"],
  });
  from.mockReturnValueOnce(updateInquiries);
  updatedInquiries.mockResolvedValueOnce({ data: [], error: null });
  await expect(run("inquiry", "archive")).rejects.toThrow("no longer available");
  expect(updateInquiries.eq).toHaveBeenCalledWith("assigned_to", "actor");
  expect(audit.insert).not.toHaveBeenCalled();
  await expect(async () => run("inquiry", "delete")).rejects.toThrow("separate selection");
});

it("stores the household archive reason with its archive timestamp", async () => {
  from.mockReturnValueOnce(updateInquiries).mockReturnValueOnce(audit);
  updatedInquiries.mockResolvedValueOnce({ data: [{ id }], error: null });
  await (bulkCrmAction as unknown as (a: unknown) => Promise<unknown>)({
    data: {
      orgId,
      action: "archive",
      archiveReason: "Outside Service Territory",
      targets: [{ kind: "inquiry", id }],
    },
    context: { supabase: {}, userId: "actor" },
  });
  expect(updateInquiries.update).toHaveBeenCalledWith({
    deleted_at: expect.any(String),
    lost_reason: "Outside Service Territory",
  });
});

const deleteArchived = (preleads?: boolean) =>
  (deleteArchivedPreLeads as unknown as (args: unknown) => Promise<unknown>)({
    data: { orgId, ids: [id, id], ...(preleads === undefined ? {} : { preleads }) },
    context: { supabase: {}, userId: "actor" },
  });

it.each([false, true, undefined])(
  "deletes only archived records in the requested workspace and lead category (%s)",
  async (preleads) => {
    const deletion = {
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValue({ count: 1, error: null }),
    };
    from.mockReturnValueOnce(deletion as unknown as typeof q);
    await expect(deleteArchived(preleads)).resolves.toEqual({ count: 1 });
    expect(deletion.eq).toHaveBeenCalledWith("org_id", orgId);
    expect(deletion.eq).toHaveBeenCalledWith("is_prelead", preleads ?? true);
    expect(deletion.not).toHaveBeenCalledWith("deleted_at", "is", null);
    expect(deletion.in).toHaveBeenCalledWith("id", [id]);
  },
);

it("rejects permanent archived lead deletion by non-admins before writing", async () => {
  vi.mocked(requireOrgMembership).mockResolvedValueOnce({
    role: "sales",
    permissions: ["leads.delete"],
  } as unknown as Awaited<ReturnType<typeof requireOrgMembership>>);
  await expect(deleteArchived(false)).rejects.toThrow("Administrator access required");
  expect(from).not.toHaveBeenCalled();
});

it("preserves deletion errors instead of reporting success", async () => {
  const deletion = {
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue({ count: null, error: { message: "delete failed" } }),
  };
  from.mockReturnValueOnce(deletion as unknown as typeof q);
  await expect(deleteArchived(false)).rejects.toThrow("Could not permanently delete");
});
