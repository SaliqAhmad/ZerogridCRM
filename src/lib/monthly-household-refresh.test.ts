import { expect, it, vi } from "vitest";
import vercel from "../../vercel.json";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { publishPropertyCatalog } from "../../scripts/refresh-property-catalogs.mjs";
import { refreshTown } from "../../scripts/refresh-town-parcels.mjs";
import {
  monthlyHouseholdTown,
  monthlyRefreshDays,
  monthlySlotsPerDay,
} from "./monthly-household-refresh.server";
import { priorityTowns, refreshHouseholdParcels } from "./weekly-household-refresh.server";

vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("../../scripts/refresh-property-catalogs.mjs", () => ({
  publishPropertyCatalog: vi.fn(),
}));
vi.mock("../../scripts/refresh-town-parcels.mjs", () => ({ refreshTown: vi.fn() }));

it("registers a monthly slot for every non-priority town exactly once", () => {
  const schedules = vercel.crons.filter(({ path }) =>
    path.startsWith("/api/internal/monthly-household-refresh/"),
  );
  expect(schedules).toHaveLength(monthlySlotsPerDay);
  const monthly = [];
  for (let day = 1; day <= monthlyRefreshDays; day++) {
    for (let slot = 0; slot < monthlySlotsPerDay; slot++) {
      expect(schedules[slot]).toEqual({
        path: `/api/internal/monthly-household-refresh/${slot}`,
        schedule: `37 ${slot + 4} 1-${monthlyRefreshDays} * *`,
      });
      const town = monthlyHouseholdTown(day, slot);
      if (town !== undefined) monthly.push(town);
    }
  }
  expect(monthly).toHaveLength(347);
  expect([...monthly, ...priorityTowns.map(({ id }) => id)].sort((a, b) => a - b)).toEqual(
    Array.from({ length: 351 }, (_, index) => index + 1),
  );
  expect(monthlyHouseholdTown(monthlyRefreshDays + 1, 0)).toBeUndefined();
});

it.each([
  { stagedVersion: "new", activeVersion: "new", catalogCalls: 1 },
  { stagedVersion: null, activeVersion: "current", catalogCalls: 1 },
  { stagedVersion: "new", activeVersion: "concurrent", catalogCalls: 2 },
])(
  "verifies the active catalog ($stagedVersion staged, $activeVersion active)",
  async ({ stagedVersion, activeVersion, catalogCalls }) => {
    const manifest = { town_id: 160, version: activeVersion, chunk_count: 1, record_count: 24 };
    const stagedChunks = [Buffer.from("chunk")];
    const bucket = {} as Parameters<typeof publishPropertyCatalog>[0];
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn(async () => ({ data: manifest, error: null })),
    };
    const admin = { storage: { from: vi.fn(() => bucket) }, from: vi.fn(() => query) };
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      admin as unknown as ReturnType<typeof getSupabaseAdmin>,
    );
    const publish = vi.mocked(publishPropertyCatalog);
    publish.mockClear().mockResolvedValue("already indexed");
    vi.mocked(refreshTown).mockImplementation(
      async (_admin, _town, _fetch, _revision, _snapshot, publish) => {
        if (!stagedVersion) return "unchanged";
        if (!publish) throw new Error("Expected the parcel publication callback");
        await publish(bucket, { ...manifest, version: stagedVersion }, stagedChunks);
        return "published 24 parcels";
      },
    );

    await expect(refreshHouseholdParcels(160, 1)).resolves.toMatchObject({ recordCount: 24 });
    expect(query.single).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledTimes(catalogCalls);
    if (stagedVersion) {
      expect(publish).toHaveBeenNthCalledWith(
        1,
        bucket,
        { ...manifest, version: stagedVersion },
        stagedChunks,
      );
    }
    if (stagedVersion !== activeVersion) {
      expect(publish).toHaveBeenLastCalledWith(bucket, manifest);
    }
  },
);
