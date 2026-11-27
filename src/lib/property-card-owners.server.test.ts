import { afterEach, expect, it, vi } from "vitest";
import { readTownPropertyOwners } from "./property-card-owners.server";

afterEach(() => vi.unstubAllGlobals());

it("reads only owner attributes and joins individual assessments to the snapshot", async () => {
  const town = 347;
  const key = (unit: string) => JSON.stringify([town, "shared plot", unit]);
  const row = (id: number, unit: string, owner: string | null) => ({
    attributes: {
      OBJECTID: id,
      TOWN_ID: town,
      LOC_ID: "shared plot",
      PROP_ID: unit,
      OWNER1: owner,
    },
  });
  const fetch = vi.fn().mockResolvedValueOnce(
    Response.json({
      features: [
        row(1, "A", "Unit A owner"),
        row(2, "B", "Unit B owner"),
        row(3, "C", null),
        row(4, "D", "Other owner"),
      ],
    }),
  );
  vi.stubGlobal("fetch", fetch);
  const result = await readTownPropertyOwners(
    town,
    new Map(["A", "B", "C"].map((unit, index) => [index + 1, key(unit)])),
  );
  expect(result[key("A")]?.value).toBe("Unit A owner");
  expect(result[key("B")]?.value).toBe("Unit B owner");
  expect(result[key("C")]?.value).toBeNull();
  expect(result[key("D")]).toBeUndefined();
  const params = new URL(fetch.mock.calls[0]![0]).searchParams;
  expect(params.get("returnGeometry")).toBe("false");
  expect(params.get("objectIds")).toBe("1,2,3");
});
