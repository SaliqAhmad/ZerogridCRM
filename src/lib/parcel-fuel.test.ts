import { expect, it } from "vitest";
import { assessorFuel, combineParcelFuels } from "./parcel-fuel";
import { assessorTown } from "./assessor";

const reported = (...fuels: string[]) =>
  assessorFuel({
    status: "found",
    record: {
      url: "https://gis.vgsi.com/LowellMA/Parcel.aspx?pid=1",
      retrievedAt: "2026-11-16",
      heating: fuels.map((fuel, index) => ({ building: String(index), fuel, type: "Test" })),
      sections: [],
      media: [],
    },
  });

it("keeps gas and propane distinct and avoids inferring electricity from equipment labels", () => {
  expect(reported("Gas")).toBe("gas");
  expect(reported("LP Gas")).toBe("propane");
  expect(reported("Kerosene")).toBe("oil");
  expect(reported("Electricity")).toBe("electricity");
  expect(reported("Heat Pump")).toBe("unknown");
});
it("does not assign a unit or mixed building a single fuel from incomplete coverage", () => {
  expect(reported("Gas", "")).toBe("unknown");
  expect(reported("Gas", "Oil")).toBe("mixed");
  expect(combineParcelFuels(["gas", "unknown"])).toBe("unknown");
  expect(assessorFuel({ status: "ambiguous" })).toBe("unknown");
});
it("uses verified municipality IDs to choose an allowlisted Vision path", () => {
  expect(assessorTown(79)?.url).toBe("https://gis.vgsi.com/dracutma/");
  expect(assessorTown(211)?.name).toBe("North Attleborough");
  expect(assessorTown(-1)).toBeUndefined();
});
