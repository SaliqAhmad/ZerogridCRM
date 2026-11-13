import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import {
  defaultProposalSettings,
  getOrgProposalCatalog,
  getOrgProposalSettings,
} from "./proposals.server";

function client(data: unknown, error: unknown = null) {
  const q = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error }),
  };
  return { from: vi.fn(() => q) } as unknown as SupabaseClient;
}
it("fails closed for estimate pricing instead of silently using fallback prices on a database failure", async () => {
  const db = client(null, { message: "offline" });
  await expect(getOrgProposalSettings(db, "org", true)).rejects.toThrow(
    "current organization pricing",
  );
  await expect(getOrgProposalCatalog(db, "org", true)).rejects.toThrow(
    "current organization pricing",
  );
});
it("preserves the existing proposal fallback behavior for callers that do not request strict reads", async () => {
  expect(await getOrgProposalSettings(client(null), "org")).toEqual(defaultProposalSettings());
  expect((await getOrgProposalCatalog(client(null), "org")).equipment.length).toBeGreaterThan(0);
});
it("uses organization-specific margins, labor, equipment overrides and add-ons for estimate pricing", async () => {
  const db = client({
    theme: {
      proposal_settings: {
        marginPct: 30,
        laborRate: 150,
        costOverrides: { custom: 123 },
        addons: [
          { id: "custom-addon", name: "Custom add-on", unit: "ea", cost: 10, laborHours: 1 },
        ],
      },
      custom_equipment: [
        {
          id: "custom",
          brand: "Test",
          category: "Custom",
          model: "Unit",
          description: "Custom model",
          btu: null,
          list: 0,
          cost: 100,
        },
      ],
    },
  });
  const settings = await getOrgProposalSettings(db, "org", true);
  const catalog = await getOrgProposalCatalog(db, "org", true);
  expect(settings.marginPct).toBe(30);
  expect(settings.laborRate).toBe(150);
  expect(catalog.costOverrides["custom"]).toBe(123);
  expect(catalog.addons[0]?.id).toBe("custom-addon");
  expect(catalog.equipment.some((e) => e.id === "custom")).toBe(true);
});
