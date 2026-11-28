import assert from "node:assert/strict";
import { mkdtemp, readFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import {
  collectTownSnapshot,
  readStatewideParcelIndex,
  refreshTown,
  stageStatewideSnapshots,
  townsForImport,
} from "./refresh-town-parcels.mjs";

test("the statewide job covers every Massachusetts municipality exactly once", () => {
  assert.deepEqual(
    townsForImport(),
    Array.from({ length: 351 }, (_, index) => index + 1),
  );
  assert.deepEqual(townsForImport("347,56,347"), [347, 56]);
  assert.throws(() => townsForImport("347,"), /town IDs/);
});

const revision = 1795800000000;
const rawFeature = (id) => ({
  type: "Feature",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [-71.16, 42.49],
        [-71.15, 42.49],
        [-71.15, 42.5],
        [-71.16, 42.49],
      ],
    ],
  },
  properties: {
    OBJECTID: id,
    TOWN_ID: 347,
    FY: 2026,
    LOC_ID: "loc",
    PROP_ID: String(id),
    OWNER1: "Excluded",
  },
});

function massGis({ ids = [3, 1, 2], partial = false, changed = false } = {}) {
  let checked = false;
  return async (_url, options) => {
    if (!options.body) {
      const dataLastEditDate = changed && checked ? revision + 1 : revision;
      checked = true;
      return Response.json({ editingInfo: { dataLastEditDate } });
    }
    assert.equal(options.body.get("where"), "TOWN_ID=347");
    if (options.body.get("returnIdsOnly")) return Response.json({ objectIds: ids });
    const requested = options.body.get("objectIds").split(",").map(Number);
    return Response.json({
      type: "FeatureCollection",
      features: (partial ? requested.slice(1) : requested).toReversed().map(rawFeature),
    });
  };
}

test("the statewide index groups parcel IDs and rejects a transfer with missing rows", async () => {
  const fetchIndex = (count) => async (url) => {
    const { pathname, searchParams } = new URL(url);
    if (!pathname.endsWith("/query"))
      return Response.json({ editingInfo: { dataLastEditDate: revision } });
    if (searchParams.has("returnCountOnly")) return Response.json({ count });
    if (searchParams.get("orderByFields") === "OBJECTID DESC")
      return Response.json({ features: [{ attributes: { OBJECTID: 20_002 } }] });
    const pairs =
      searchParams.get("where") === "OBJECTID BETWEEN 1 AND 20000"
        ? [
            [1, 347],
            [2, 56],
          ]
        : [
            [20_001, 347],
            [20_002, 352],
          ];
    return Response.json({
      features: pairs.map(([OBJECTID, TOWN_ID]) => ({ attributes: { OBJECTID, TOWN_ID } })),
    });
  };
  const index = await readStatewideParcelIndex(revision, [347, 56], fetchIndex(4));
  assert.deepEqual(
    [...index],
    [
      [347, [1, 20_001]],
      [56, [2]],
    ],
  );
  await assert.rejects(
    readStatewideParcelIndex(revision, [347], fetchIndex(5)),
    /complete statewide/,
  );
});

test("statewide range downloads group town rows into the existing snapshot format", async () => {
  const directory = await mkdtemp(join(tmpdir(), "parcel-range-test-"));
  const neighboring = rawFeature(2);
  neighboring.properties.TOWN_ID = 56;
  const requests = [];
  const fetchRange =
    (lastFeature, split = false) =>
    async (url) => {
      const { searchParams } = new URL(url);
      if (searchParams.get("f") === "geojson") {
        const where = searchParams.get("where");
        requests.push(where);
        if (where === "OBJECTID BETWEEN 1 AND 2")
          return Response.json({ features: [rawFeature(1), neighboring] });
        if (where === "OBJECTID BETWEEN 3 AND 3") return Response.json({ features: lastFeature });
        assert.equal(where, "OBJECTID BETWEEN 1 AND 3");
        return split
          ? Response.json({ exceededTransferLimit: true })
          : Response.json({ features: [rawFeature(1), neighboring, ...lastFeature] });
      }
      return Response.json({ editingInfo: { dataLastEditDate: revision } });
    };
  const index = new Map([
    [347, [1, 3]],
    [56, [2]],
  ]);
  try {
    const snapshots = await stageStatewideSnapshots(
      index,
      revision,
      directory,
      fetchRange([rawFeature(3)], true),
    );
    assert.deepEqual(requests, [
      "OBJECTID BETWEEN 1 AND 3",
      "OBJECTID BETWEEN 1 AND 2",
      "OBJECTID BETWEEN 3 AND 3",
    ]);
    const town = snapshots.get(347);
    const original = await collectTownSnapshot(347, revision, massGis({ ids: [1, 3] }));
    assert.equal(town.version, original.version);
    assert.deepEqual(await readFile(town.chunks[0]), original.chunks[0]);
    assert.equal(snapshots.get(56).recordCount, 1);
    await assert.rejects(
      stageStatewideSnapshots(index, revision, directory, fetchRange([])),
      /incomplete geometry/,
    );
  } finally {
    await unlink(join(directory, "347-0.json.gz"));
    await unlink(join(directory, "56-0.json.gz"));
    await rmdir(directory);
  }
});

function fakeStore({ failUpload = false, previous = null } = {}) {
  const operations = [];
  const admin = {
    from() {
      const chain = {
        eq: () => chain,
        select: () => chain,
        maybeSingle: async () => ({ data: previous, error: null }),
        insert: (data) => {
          operations.push(["publish", data]);
          return { select: async () => ({ data: [{ town_id: data.town_id }], error: null }) };
        },
      };
      return chain;
    },
    storage: {
      from() {
        return {
          async upload(path) {
            operations.push(["upload", path]);
            return { error: failUpload ? new Error("storage unavailable") : null };
          },
        };
      },
    },
  };
  return { admin, operations };
}

test("batches a complete snapshot and keeps its content hash stable across source ordering", async () => {
  const ids = Array.from({ length: 504 }, (_, index) => index + 1);
  const a = await collectTownSnapshot(347, revision, massGis({ ids }));
  const b = await collectTownSnapshot(347, revision, massGis({ ids: ids.toReversed() }));
  assert.equal(a.version, b.version);
  assert.equal(a.recordCount, 504);
  assert.equal(a.fiscalYearMin, 2026);
  assert.equal(a.chunks.length, 2);
  const first = JSON.parse(gunzipSync(a.chunks[0]));
  assert.equal(first.features.length, 500);
  assert.equal(first.features[0].properties.OBJECTID, 1);
  assert.equal(Object.hasOwn(first.features[0].properties, "OWNER1"), false);
});

test("rejects incomplete batches and upstream changes during a refresh", async () => {
  await assert.rejects(
    collectTownSnapshot(347, revision, massGis({ partial: true })),
    /incomplete/,
  );
  await assert.rejects(refreshTown(null, 347, massGis({ changed: true })), /changed during import/);
});

test("publishes only after every snapshot file is stored", async () => {
  const okay = fakeStore();
  await refreshTown(okay.admin, 347, massGis());
  assert.deepEqual(
    okay.operations.map(([operation]) => operation),
    ["upload", "upload", "publish"],
  );
  assert.match(okay.operations[1][1], /^overview\/v1\/347\//);
  assert.equal(okay.operations[2][1].record_count, 3);

  const existing = fakeStore({
    failUpload: true,
    previous: { version: "previous", source_revision: revision - 1, checked_at: "earlier" },
  });
  await assert.rejects(
    refreshTown(existing.admin, 347, massGis()),
    /previous town map is still active/,
  );
  assert.deepEqual(
    existing.operations.map(([operation]) => operation),
    ["upload"],
  );
});
