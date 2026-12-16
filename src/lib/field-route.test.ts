import { describe, expect, it } from "vitest";
import {
  remainingRouteCoordinates,
  remainingWalk,
  buildDirectionsUrl,
  buildLocalFallbackRoute,
  buildOptimizationUrl,
  buildRouteCacheKey,
  formatWalkDuration,
  parseDirectionsResponse,
  parseOptimizationResponse,
  selectOptimizationBatch,
  type RouteCandidate,
} from "./field-route";

const lowellGps: [number, number] = [-71.3095, 42.6335];
const stopA: RouteCandidate = {
  record: {
    id: "lead-a",
    address: "10 Cedar St",
    name: "A",
    followupDue: false,
    unit: "single",
    parcelKeys: ["[160,1]"],
    directKey: "[160,1]",
  },
  point: [-71.308, 42.634],
  distance: 135,
};
const stopB: RouteCandidate = {
  record: {
    id: "lead-b",
    address: "20 Cedar St",
    name: "B",
    followupDue: true,
    unit: "unit:2B",
    parcelKeys: ["[160,2]"],
    directKey: "[160,2]",
  },
  point: [-71.307, 42.635],
  distance: 265,
};
const stopC: RouteCandidate = {
  record: {
    id: "lead-c",
    address: "12 Cedar St",
    name: "C",
    followupDue: false,
    unit: null,
    parcelKeys: ["[160,3]"],
    directKey: "[160,3]",
  },
  point: [-71.309, 42.6338],
  distance: 55,
};

describe("field-route", () => {
  it("formats walking durations cleanly", () => {
    expect(formatWalkDuration(20)).toBe("< 1 min");
    expect(formatWalkDuration(180)).toBe("3 min");
    expect(formatWalkDuration(3900)).toBe("1 hr 5 min");
  });

  it("rejects coordinates outside Massachusetts when building Mapbox URLs", () => {
    expect(() => buildDirectionsUrl([77.2, 28.6], stopA.point, "pk.test")).toThrow(
      /Massachusetts/i,
    );
    expect(() => buildOptimizationUrl([lowellGps, [77.2, 28.6]], "pk.test")).toThrow(
      /Massachusetts/i,
    );
  });

  it("builds Mapbox Directions and Optimization URLs with expected options", () => {
    const dirUrl = new URL(buildDirectionsUrl(lowellGps, stopA.point, "pk.token"));
    expect(dirUrl.pathname).toContain("/directions/v5/mapbox/walking/");
    expect(dirUrl.searchParams.get("steps")).toBe("true");
    expect(dirUrl.searchParams.get("geometries")).toBe("geojson");

    const optUrl = new URL(buildOptimizationUrl([lowellGps, stopA.point, stopB.point], "pk.token"));
    expect(optUrl.pathname).toContain("/optimized-trips/v1/mapbox/walking/");
  });

  it.each([
    { mode: "GPS", points: [lowellGps, stopA.point, stopB.point] },
    { mode: "no GPS", points: [stopA.point, stopB.point] },
  ])("fixes both endpoints for one-way optimization with $mode", ({ points }) => {
    const url = new URL(buildOptimizationUrl(points, "pk.token"));
    expect(url.searchParams.get("roundtrip")).toBe("false");
    expect(url.searchParams.get("source")).toBe("first");
    expect(url.searchParams.get("destination")).toBe("last");
  });

  it("parses Mapbox Directions response into turn-by-turn steps and coordinates", () => {
    const route = parseDirectionsResponse(
      {
        code: "Ok",
        routes: [
          {
            distance: 240,
            duration: 185,
            geometry: {
              type: "LineString",
              coordinates: [lowellGps, [-71.309, 42.6338], stopA.point],
            },
            legs: [
              {
                distance: 240,
                duration: 185,
                steps: [
                  {
                    distance: 120,
                    duration: 90,
                    maneuver: { instruction: "Head north on Cedar St" },
                  },
                  {
                    distance: 120,
                    duration: 95,
                    maneuver: { instruction: "Arrive at 10 Cedar St" },
                  },
                ],
              },
            ],
          },
        ],
      },
      lowellGps,
      true,
      stopA,
    );

    expect(route.mode).toBe("directions");
    expect(route.distanceMeters).toBe(240);
    expect(route.durationSeconds).toBe(185);
    expect(route.coordinates).toHaveLength(3);
    expect(route.stops[0]?.label).toBe("10 Cedar St");
    expect(route.steps.map((s) => s.instruction)).toEqual([
      "Head north on Cedar St",
      "Arrive at 10 Cedar St",
    ]);
  });

  it("reorders stops from Mapbox Optimization response using waypoint_index", () => {
    const route = parseOptimizationResponse(
      {
        code: "Ok",
        waypoints: [
          { waypoint_index: 0 },
          { waypoint_index: 2 },
          { waypoint_index: 1 },
          { waypoint_index: 3 },
        ],
        trips: [
          {
            distance: 510,
            duration: 390,
            geometry: {
              type: "LineString",
              coordinates: [lowellGps, stopB.point, stopA.point, stopC.point],
            },
            legs: [
              {
                distance: 260,
                duration: 190,
                steps: [
                  {
                    distance: 260,
                    duration: 190,
                    maneuver: { instruction: "Walk to 20 Cedar St" },
                  },
                ],
              },
              { distance: 150, duration: 120, steps: [] },
              { distance: 100, duration: 80, steps: [] },
            ],
          },
        ],
      },
      lowellGps,
      true,
      [stopA, stopB, stopC],
    );

    expect(route.mode).toBe("optimized");
    expect(route.stops.map((s) => s.recordId)).toEqual(["lead-b", "lead-a", "lead-c"]);
    expect(route.stops[0]?.label).toBe("20 Cedar St #2B");
    expect(route.stops[0]?.distanceMeters).toBe(260);
    expect(route.stops[1]?.distanceMeters).toBe(150);
    expect(route.steps[0]?.instruction).toBe("Walk to 20 Cedar St");
  });

  it("prioritizes due follow-ups and caps optimization batch size", () => {
    const batch = selectOptimizationBatch([stopA, stopB, stopC], 2);
    expect(batch.map((c) => c.record.id)).toEqual(["lead-b", "lead-c"]);
  });

  it("builds a local nearest-neighbor fallback prioritizing due follow-ups", () => {
    const fallback = buildLocalFallbackRoute([stopA, stopB, stopC], lowellGps);
    expect(fallback.mode).toBe("fallback");
    expect(fallback.stops[0]?.recordId).toBe("lead-b");
    expect(fallback.stops).toHaveLength(3);
    expect(fallback.coordinates).toHaveLength(4);
  });

  it("snaps cache keys across minor GPS drift", () => {
    const k1 = buildRouteCacheKey("optimized", [-71.30951, 42.63351], ["a", "b"]);
    const k2 = buildRouteCacheKey("optimized", [-71.30954, 42.63352], ["a", "b"]);
    expect(k1).toBe(k2);
  });
});

it("removes travelled geometry at the current position while preserving upcoming turns", () => {
  const path: [number, number][] = [
    [-71.32, 42.63],
    [-71.319, 42.63],
    [-71.319, 42.631],
  ];
  const remaining = remainingRouteCoordinates(path, [-71.3195, 42.63]);
  expect(remaining[0]![0]).toBeCloseTo(-71.3195);
  expect(remaining.slice(1)).toEqual(path.slice(1));
  expect(path).toHaveLength(3);
  expect(remainingRouteCoordinates(path, [-71.319, 42.6305])[1]).toEqual(path[2]);
  expect(remainingRouteCoordinates(path, [-71, 42])).toBe(path);
  expect(remainingRouteCoordinates(path, null)).toBe(path);
  expect(remainingRouteCoordinates([], [-71, 42])).toEqual([]);
  expect(remainingRouteCoordinates([path[0]!, path[0]!, path[1]!], path[0]!)).toHaveLength(3);
});

it("reduces estimated distance and time with progress without changing the route", () => {
  const route = buildLocalFallbackRoute([stopA], lowellGps);
  const halfway = remainingWalk(route, [-71.30875, 42.63375]);
  expect(halfway.distanceMeters).toBeCloseTo(route.distanceMeters / 2, 1);
  expect(halfway.durationSeconds).toBeCloseTo(route.durationSeconds / 2, 1);
  expect(remainingWalk(route, stopA.point).distanceMeters).toBeCloseTo(0);
  expect(remainingWalk(route, null).distanceMeters).toBe(route.distanceMeters);
  expect(remainingWalk(route, [-71, 42]).durationSeconds).toBe(route.durationSeconds);
});
