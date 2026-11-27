import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { removeOrgMemberAccess } from "./roles.server";

it("actually deletes role and proposal overrides while preserving unrelated organization data", async () => {
  const theme = {
    member_roles: { removed: "viewer", kept: "manager" },
    proposal_access: { removed: true, kept: false },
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
    theme: { ...theme, member_roles: { kept: "manager" }, proposal_access: { kept: false } },
  });
  expect(eq).toHaveBeenCalledWith("id", "org");
  expect(theme.member_roles).toHaveProperty("removed"); // Input was not mutated.
});
