import { expect, it, vi } from "vitest";
import { readTownMapOverview } from "./parcel-town-snapshot.server";

const { download } = vi.hoisted(() => ({
  download: vi.fn(async () => ({ data: null, error: { statusCode: 404 } })),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: async () => ({
        data: { version: "snapshot", chunk_count: 361, record_count: 180000 },
        error: null,
      }),
    }),
    storage: { from: () => ({ download }) },
  }),
}));

it("never fans a missing neighboring overview out into full snapshot reads", async () => {
  await expect(readTownMapOverview(35, true)).resolves.toBeNull();
  expect(download).toHaveBeenCalledTimes(1);
  expect(download).toHaveBeenCalledWith("overview/v1/35/snapshot.json.gz");
  // Explicit town selection still has its existing fallback.
  await expect(readTownMapOverview(35)).rejects.toThrow("incomplete");
  expect(download).toHaveBeenCalledWith("35/snapshot/0.json.gz");
});
