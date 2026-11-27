import { beforeEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  crmReadClient,
  requireLeadRecord,
  requireEstimateRecord,
  permittedQuotes,
  requireParcelAssignment,
} from "./record-access.server";
import { requireOrgMembership } from "./org.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
const q = {
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  in: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
};
const rpc = vi.fn(),
  from = vi.fn(() => q);
const client = { from, rpc } as unknown as SupabaseClient;
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireOrgMembership).mockResolvedValue({
    role: "sales",
    customRoleId: "sales",
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  rpc.mockResolvedValue({ data: true, error: null });
  q.maybeSingle.mockResolvedValue({ data: null, error: null });
  vi.mocked(getSupabaseAdmin).mockReturnValue({ admin: true } as unknown as SupabaseClient);
});
it("uses RLS-bound reads for Sales and fails closed before the migration is installed", async () => {
  expect(await crmReadClient(client, "sales", "org")).toBe(client);
  expect(getSupabaseAdmin).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } });
  await expect(crmReadClient(client, "sales", "org")).rejects.toThrow("migration 0026");
});
it("permits broad reads for Admin and Manager without granting Sales a service client", async () => {
  for (const access of [
    { role: "admin", customRoleId: "super_admin" },
    { role: "admin", customRoleId: "admin" },
    { role: "sales", customRoleId: "manager" },
  ]) {
    vi.mocked(requireOrgMembership).mockResolvedValueOnce(
      access as Awaited<ReturnType<typeof requireOrgMembership>>,
    );
    expect(await crmReadClient(client, "actor", "org")).not.toBe(client);
  }
  expect(rpc).not.toHaveBeenCalled();
});
it("rejects direct record guesses with both workspace and owner constraints", async () => {
  await expect(requireLeadRecord(client, "sales", "org", "guessed")).rejects.toThrow(
    "not assigned",
  );
  expect(q.eq).toHaveBeenCalledWith("org_id", "org");
  expect(q.eq).toHaveBeenCalledWith("assigned_to", "sales");
  q.maybeSingle.mockResolvedValueOnce({ data: { id: "own" }, error: null });
  await expect(requireLeadRecord(client, "sales", "org", "own")).resolves.toBeUndefined();
  await expect(requireLeadRecord(client, "sales", "org", undefined)).rejects.toThrow("linked");
});
it("checks saved estimate scope before a privileged read or write", async () => {
  await expect(requireEstimateRecord(client, "sales", "org", "household", "other")).rejects.toThrow(
    "not assigned",
  );
  expect(from).toHaveBeenCalledWith("estimate_households");
  expect(getSupabaseAdmin).not.toHaveBeenCalled();
});
it("requires exact parcel/unit assignment for unlinked estimate creation", async () => {
  await expect(requireParcelAssignment(client, "sales", "org", "parcel", "unit:2")).rejects.toThrow(
    "assign this household",
  );
  expect(q.eq).toHaveBeenCalledWith("property_key", "parcel");
  expect(q.eq).toHaveBeenCalledWith("property_unit", "unit:2");
  expect(q.eq).toHaveBeenCalledWith("assigned_to", "sales");
});
it("filters JSON proposals by accessible lead IDs and never exposes standalone records to Sales", async () => {
  const inQuery = vi.fn(async () => ({ data: [{ id: "own" }], error: null }));
  const reader = { from: () => ({ ...q, in: inQuery }) } as unknown as SupabaseClient;
  expect(
    await permittedQuotes(reader, "sales", "org", [{ leadId: "own" }, { leadId: "other" }, {}]),
  ).toEqual([{ leadId: "own" }]);
  expect(inQuery).toHaveBeenCalledWith("id", ["own", "other"]);
});
