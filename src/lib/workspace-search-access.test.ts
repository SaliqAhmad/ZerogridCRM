import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { getUserRoleAndPermissions } from "./roles.server";

function workspace(member: unknown, org: unknown) {
  const row = (data: unknown) => ({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
  });
  const membership = row(member);
  const organization = row(org);
  const client = {
    from: vi.fn((table) => (table === "organizations" ? organization : membership)),
  };
  vi.mocked(getSupabaseAdmin).mockReturnValue(client as unknown as SupabaseClient);
  return { client: client as unknown as SupabaseClient, organization };
}

it("rejects pending invitations before resolving permissions for workspace search and notifications", async () => {
  const { client } = workspace({ role: "admin", joined_at: null }, { theme: {} });
  await expect(getUserRoleAndPermissions(client, "org", "user", true)).rejects.toThrow();
});

it("requires an active organization and avoids falling back to default permissions", async () => {
  const { client, organization } = workspace({ role: "sales", joined_at: "2026-11-01" }, null);
  await expect(getUserRoleAndPermissions(client, "org", "user", true)).rejects.toThrow(
    "active workspace",
  );
  expect(organization.eq).toHaveBeenCalledWith("status", "active");
});
