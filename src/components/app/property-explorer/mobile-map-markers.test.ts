import { describe, expect, it } from "vitest";
import type { TownMapMarkers } from "@/lib/town-map-overview";
import {
  compactMobileOverview,
  groupStreetMapPoints,
  resolveMobileTap,
} from "./mobile-map-markers";

const marker = (
  footprint: string,
  longitude: number,
  count: number,
): TownMapMarkers["features"][number] => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [longitude, 42.65] },
  properties: { footprint, count, fill: "#719f85", outline: "#173d2b" },
});
const overview = (...features: TownMapMarkers["features"]): TownMapMarkers => ({
  type: "FeatureCollection",
  features,
});
const candidate = (id: string, distance: number, direct = false) => ({
  target: id,
  id,
  distance,
  direct,
});

describe("mobile overview", () => {
  it("merges nearby badges without losing counts or changing the incoming data", () => {
    const input = overview(
      marker("west", -71.301, 1200),
      marker("near", -71.3, 14),
      marker("east", -71.27, 45),
    );
    const result = compactMobileOverview(input, 12);
    expect(result.features.map((m) => m.properties.count)).toEqual([1214, 45]);
    expect(result.features[0]?.properties.shortCount).toBe("1.2K");
    expect(result.features[0]?.properties.footprint).toBe("mobile-cluster:west");
    expect(input.features[0]?.properties.count).toBe(1200);
    expect(compactMobileOverview(overview(...input.features.slice().reverse()), 12)).toEqual(
      result,
    );
    expect(compactMobileOverview(input, 16).features).toHaveLength(3);
  });

  it("makes a neighborhood cluster retain the map's regional zoom behavior", () => {
    const input = overview(marker("grid:1", -71.3, 25), marker("grid:2", -71.299, 20));
    const [group] = compactMobileOverview(input, 12).features;
    expect(group?.properties).toMatchObject({ footprint: "grid:mobile-cluster:grid:1", count: 45 });
  });

  it("doesn't double-count a duplicate footprint", () => {
    const input = overview(marker("point", -71.3, 5), marker("point", -71.3, 5));
    expect(compactMobileOverview(input, 12).features.map((m) => m.properties.count)).toEqual([5]);
  });
});

describe("mobile household taps", () => {
  it("ignores draw order and picks the closest direct pin", () => {
    expect(
      resolveMobileTap([candidate("neighbor", 10, true), candidate("hit", 2, true)], {
        target: "parcel",
        id: "parcel",
      }),
    ).toEqual({ target: "hit" });
  });

  it("picks the parcel under a tap near the edge of a neighbor's pin", () => {
    expect(
      resolveMobileTap([candidate("neighbor", 8, true)], { target: "parcel", id: "parcel" }),
    ).toEqual({ target: "parcel" });
  });

  it("allows an isolated nearby pin and deduplicates rendered copies", () => {
    expect(resolveMobileTap([candidate("point", 11), candidate("point", 11, true)])).toEqual({
      target: "point",
    });
  });

  it("doesn't guess between equidistant neighbors or pick a distant marker", () => {
    expect(resolveMobileTap([candidate("a", 8, true), candidate("b", 9, true)])).toEqual({
      ambiguous: true,
      choices: ["a", "b"],
    });
    expect(resolveMobileTap([candidate("a", 18)])).toEqual({});
  });
});

describe("street-level phone spacing", () => {
  const point = (footprint: string, x: number, y = 0) => ({ footprint, x, y });
  it("groups neighbors across cell edges but leaves a clear target alone", () => {
    const points = [point("far", 110), point("east", 45), point("west", 40), point("east", 45)];
    expect(groupStreetMapPoints(points).map((m) => m.map((p) => p.footprint))).toEqual([
      ["west", "east"],
    ]);
  });
  it("keeps groups local rather than chaining an entire street", () => {
    expect(
      groupStreetMapPoints([point("a", 0), point("b", 30), point("c", 60), point("d", 90)]).map(
        (m) => m.length,
      ),
    ).toEqual([2, 2]);
    expect(groupStreetMapPoints([point("a", 0), point("b", 44)])).toEqual([]);
  });
});
