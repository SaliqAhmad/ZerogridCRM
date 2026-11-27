import { expect, it } from "vitest";
import {
  assessorFuel,
  assessorHeatingType,
  combineParcelFuels,
  matchesParcelFuel,
  parcelFuelLabel,
  type ParcelFuel,
} from "./parcel-fuel";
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

it("uses the same unknown fuel label across property views", () => {
  expect(parcelFuelLabel(undefined)).toBe("Fuel unknown");
  expect(parcelFuelLabel("unknown")).toBe("Fuel unknown");
  expect(parcelFuelLabel(undefined, { pending: true })).toBe("Checking fuel…");
  expect(parcelFuelLabel(undefined, { unavailable: true })).toBe("Fuel unavailable");
  expect(parcelFuelLabel("gas", { pending: true })).toBe("Gas");
  expect(reported("Coal or Wood")).toBe("other");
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

it("filters assessments independently when units share a parcel footprint", () => {
  const gas = new Set<ParcelFuel>(["gas"]);
  expect(matchesParcelFuel(gas, "gas", "unknown")).toBe(true);
  expect(matchesParcelFuel(gas, "oil", "mixed")).toBe(false);
  expect(matchesParcelFuel(gas, "unknown", "mixed")).toBe(false);
  const mixed = new Set<ParcelFuel>(["mixed"]);
  expect(matchesParcelFuel(mixed, "oil", "mixed")).toBe(true);
  expect(matchesParcelFuel(mixed, "unknown", "mixed")).toBe(false);
});

it("labels recognized heating equipment and keeps distinct systems separate", () => {
  const types = (...heatingTypes: string[]) =>
    assessorHeatingType({
      status: "found",
      record: {
        url: "",
        retrievedAt: "",
        sections: [],
        media: [],
        heating: heatingTypes.map((type) => ({ building: "", fuel: "", type })),
      },
    });
  expect(types("Forced Air-Duc", "Forced Air-Ducts")).toBe("Ducted forced air");
  expect(types("Hot Water", "Steam")).toBe("Multiple systems");
  expect(types("Unknown", "")).toBeNull();
});
