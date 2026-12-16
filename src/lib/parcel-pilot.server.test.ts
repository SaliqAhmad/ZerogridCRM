import { outlineTiles } from "./parcel-vector";
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import {
  PARCEL_POINT_CELL_DENSITY,
  parcelPilotCells,
  parcelPilotPath,
} from "./parcel-town-snapshot";

const download = vi.hoisted(() => vi.fn());
const latestSnapshot = vi.hoisted(() =>
  vi.fn(async () => ({
    data: { published_at: "2026-11-20", version: "a".repeat(64) },
    error: null,
  })),
);
vi.mock("@/integrations/supabase/client.server", () => ({
  getSupabaseAdmin: () => ({
    storage: { from: () => ({ download }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: latestSnapshot }) }) }),
  }),
}));

import { queryParcelPilot, suggestParcelPilot } from "./parcel-pilot.server";

const version = "f".repeat(64);
const bounds: [number, number, number, number] = [-71.151, 42.481, -71.149, 42.483];
const cells = parcelPilotCells(bounds);
const geometry = {
  type: "Polygon",
  coordinates: [
    [
      [-71.151, 42.481],
      [-71.149, 42.481],
      [-71.149, 42.483],
      [-71.151, 42.483],
      [-71.151, 42.481],
    ],
  ],
};
const raw = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry,
      properties: {
        TOWN_ID: 347,
        OBJECTID: 1,
        LOC_ID: "A",
        PROP_ID: "1",
        SITE_ADDR: "12 MAIN STREET",
        YEAR_BUILT: 1972,
        OWNER1: "Recorded owner",
      },
    },
    {
      type: "Feature",
      geometry,
      properties: {
        TOWN_ID: 347,
        OBJECTID: 2,
        LOC_ID: "A",
        PROP_ID: "2",
        SITE_ADDR: "12 MAIN STREET UNIT 2",
      },
    },
  ],
};

describe("monthly property pilot", () => {
  it("loads one fine-grained Lowell point cell and retains every assessment on the parcel", async () => {
    download.mockClear();
    const [cell] = parcelPilotCells([-71.15, 42.482, -71.15, 42.482], PARCEL_POINT_CELL_DENSITY);
    const manifestPath = parcelPilotPath(160);
    const pointPath = parcelPilotPath(160, version, `point-${cell}-0`);
    download.mockImplementation(async (path: string) => {
      if (path === manifestPath)
        return {
          data: new Blob([
            JSON.stringify({
              version,
              cells: {},
              pointCells: { [cell!]: 1 },
              publishedAt: "2026-11-21",
              recordCount: 2,
            }),
          ]),
        };
      if (path === pointPath)
        return { data: new Blob([Uint8Array.from(gzipSync(JSON.stringify(raw)))]) };
      throw new Error("Unexpected lookup path");
    });
    const result = await queryParcelPilot(160, {
      mode: "point",
      longitude: -71.15,
      latitude: 42.482,
    });
    expect(result?.collection.features.map(({ properties }) => properties.objectId)).toEqual([
      1, 2,
    ]);
    expect(download.mock.calls.map(([path]) => path)).toEqual([manifestPath, pointPath]);
  });

  it("loads display cells only for a viewport and fetches complete assessments for fuel filtering", async () => {
    download.mockClear();
    const [displayCell] = parcelPilotCells(bounds, 400);
    download.mockImplementation(async (path: string) => {
      if (path === parcelPilotPath(35))
        return {
          data: new Blob([
            JSON.stringify({
              version,
              cells: { [cells[0]!]: 1 },
              displayCells: [displayCell],
              publishedAt: "2026-11-21",
              recordCount: 2,
            }),
          ]),
        };
      const payload = path.includes("/display-")
        ? [{ ...raw, features: raw.features.slice(0, 1) }]
        : raw;
      return { data: new Blob([Uint8Array.from(gzipSync(JSON.stringify(payload)))]) };
    });
    const query = { mode: "viewport", bounds, category: "all" } as const;
    expect(await queryParcelPilot(35, query, false, "e".repeat(64))).toBeNull();
    expect(download.mock.calls.map(([path]) => path)).toEqual([parcelPilotPath(35)]);
    expect((await queryParcelPilot(35, query, false, version))?.collection.features).toHaveLength(
      1,
    );
    expect(download.mock.calls.map(([path]) => path)).toEqual([
      parcelPilotPath(35),
      parcelPilotPath(35, version, `display-${displayCell}`),
    ]);
    expect((await queryParcelPilot(35, query, true))?.collection.features).toHaveLength(2);
  });

  it("only skips confirmed cells of the current version and retains both condo assessments", async () => {
    download.mockImplementation(async (path: string) => {
      if (path === parcelPilotPath(35))
        return {
          data: new Blob([
            JSON.stringify({ version, cells: { [cells[0]!]: 1 }, publishedAt: "2026-11-21" }),
          ]),
        };
      return { data: new Blob([Uint8Array.from(gzipSync(JSON.stringify(raw)))]) };
    });
    const query = { mode: "viewport", bounds, category: "all" } as const;
    const hit = await queryParcelPilot(35, query, true, undefined, {
      knownVersion: version,
      cached: [0, 1, 2, 3],
    });
    expect(hit?.collection.features).toHaveLength(0);
    expect(hit?.snapshotVersion).toBe(version);
    const updated = await queryParcelPilot(35, query, true, undefined, {
      knownVersion: "0".repeat(64),
      cached: [0, 1, 2, 3],
    });
    expect(updated?.collection.features).toHaveLength(2);
  });

  it("reuses stored viewport parcels for search and point details without duplicating assessments", async () => {
    const count = Object.fromEntries(cells.map((key) => [key, 1]));
    download.mockImplementation(async (path: string) => {
      if (path === parcelPilotPath(347))
        return {
          data: new Blob([
            JSON.stringify({ version, cells: count, publishedAt: "2026-11-21", recordCount: 2 }),
          ]),
        };
      const payload =
        path === parcelPilotPath(347, version, "search")
          ? [
              ["12 MAIN STREET", "MAIN STREET", cells[0], 1],
              ["12 MAIN STREET UNIT 2", "MAIN STREET", cells[0], 2],
            ]
          : raw;
      return { data: new Blob([Uint8Array.from(gzipSync(JSON.stringify(payload)))]) };
    });
    const viewport = await queryParcelPilot(347, { mode: "viewport", bounds, category: "all" });
    expect(viewport?.collection.features.map((row) => row.properties.objectId)).toEqual([1, 2]);
    expect(download.mock.calls).toHaveLength(1 + cells.length);
    const address = await queryParcelPilot(347, {
      mode: "search",
      field: "address",
      category: "all",
      term: "12 Main St, Woburn",
      town: "Woburn",
    });
    expect(address?.scope?.kind).toBe("address");
    expect(address?.collection.features).toHaveLength(2);
    expect(address?.collection.features[0]?.properties).toMatchObject({
      yearBuilt: 1972,
      owner: "Recorded owner",
    });
    expect(await suggestParcelPilot("Woburn", "Main")).toMatchObject([
      { text: "MAIN STREET, Woburn, MA" },
    ]);
    expect(await suggestParcelPilot("Chelmsford", "Main")).toBeNull();
    expect(
      (await queryParcelPilot(347, { mode: "point", longitude: -71.15, latitude: 42.482 }))
        ?.collection.features,
    ).toHaveLength(2);
    expect(download.mock.calls).toHaveLength(2 + cells.length);
  });
});

it("rejects a mismatched Boston base even when the pilot has a later timestamp", async () => {
  vi.resetModules();
  const { readParcelPilot } = await import("./parcel-pilot.server");
  download.mockResolvedValueOnce({
    data: new Blob([
      JSON.stringify({
        version,
        baseVersion: "b".repeat(64),
        cells: {},
        publishedAt: "2026-12-15",
      }),
    ]),
  });
  latestSnapshot.mockResolvedValueOnce({
    data: { published_at: "2026-12-01", version: "a".repeat(64) },
    error: null,
  });
  expect(await readParcelPilot(35)).toBeNull();
});

it("reads the Lowell preview from the manifest without downloading separate files", async () => {
  vi.resetModules();
  const { readParcelOutlines } = await import("./parcel-pilot.server");
  const { LOWELL_START_BOUNDS } = await import("./parcel-town-snapshot");
  const tiles = outlineTiles(LOWELL_START_BOUNDS);
  const keys = tiles.map(({ key }) => key);
  download.mockClear();
  download.mockResolvedValueOnce({
    data: new Blob([
      JSON.stringify({
        version,
        cells: {},
        outlineTiles: keys,
        startupOutlines: Object.fromEntries(keys.map((key) => [key, "test"])),
      }),
    ]),
  });
  expect(await readParcelOutlines(160, LOWELL_START_BOUNDS)).toEqual(
    tiles.map(({ x, y }) => ({ x, y, pbf: "test" })),
  );
  expect(download).toHaveBeenCalledTimes(1);
});

it.each(["valid", "missing", "wrong version"])(
  "uses or falls back from a %s startup file",
  async (mode) => {
    vi.resetModules();
    const { queryParcelPilot } = await import("./parcel-pilot.server");
    const { startupCoverage, STARTUP_FILE } = await import("./parcel-town-snapshot");
    const startup = parcelPilotPath(347, version, STARTUP_FILE);
    download.mockClear();
    download.mockImplementation(async (path: string) => {
      if (path === parcelPilotPath(347))
        return {
          data: new Blob([
            JSON.stringify({ version, cells: Object.fromEntries(cells.map((c) => [c, 1])) }),
          ]),
        };
      if (path === startup && mode === "missing") return { error: true };
      const payload =
        path === startup
          ? {
              ...raw,
              town: 347,
              count: 2,
              bounds: startupCoverage(347),
              version: mode === "valid" ? version : "stale",
            }
          : raw;
      return { data: new Blob([Uint8Array.from(gzipSync(JSON.stringify(payload)))]) };
    });
    const result = await queryParcelPilot(
      347,
      { mode: "viewport", bounds, category: "all" },
      true,
      undefined,
      {},
    );
    expect(result?.collection.features.map((f) => f.properties.objectId)).toEqual([1, 2]);
    expect(download.mock.calls.map(([path]) => path)).toContain(startup);
    expect(download).toHaveBeenCalledTimes(mode === "valid" ? 2 : 2 + cells.length);
  },
);
