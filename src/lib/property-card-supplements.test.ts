import { expect, it, vi } from "vitest";
import { readCardSupplement, saveCardSupplement } from "./property-card-supplements";

it("keeps verified card data when a refresh omits it or an older import arrives", async () => {
  const files = new Map<string, Blob>();
  const bucket = {
    download: vi.fn(async (path: string) => ({
      data: files.get(path) ?? null,
      error: files.has(path) ? null : { message: "Object not found" },
    })),
    upload: vi.fn(async (path: string, body: Buffer) => {
      files.set(path, new Blob([new Uint8Array(body)]));
      return { error: null };
    }),
  };
  await saveCardSupplement(bucket, "heating", 347, {
    unitA: { value: "Hot Water", checkedAt: "2026-11-24T00:00:00Z" },
    unitB: { value: "Steam", checkedAt: "2026-11-24T00:00:00Z" },
  });
  expect(
    await saveCardSupplement(bucket, "heating", 347, {
      unitA: { value: null, checkedAt: "2026-11-25T00:00:00Z" },
      unitB: { value: "Electric", checkedAt: "2026-11-23T00:00:00Z" },
    }),
  ).toBe(0);
  expect(await readCardSupplement(bucket, "heating", 347)).toMatchObject({
    unitA: { value: "Hot Water" },
    unitB: { value: "Steam" },
  });
  expect(bucket.upload).toHaveBeenCalledOnce();
});
