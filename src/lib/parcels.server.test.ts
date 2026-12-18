import { savedParcelOwner, withSavedParcelAssessment } from "./parcel-fuel.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  clearMunicipalityCache,
  fetchAddressSuggestions,
  suggestParcelTowns,
  fetchMunicipalityOverview,
  fetchTownParcelPage,
  fetchParcels,
  fetchParcelsByObjectIds,
  fetchUniqueParcelsByKeys,
  resolveHouseholdAssignmentParcels,
  fetchStreetForParcel,
  fetchStreetForAssignment,
  isProspectSchemaMissing,
  requireParcelAccess,
} from "./parcels.server";

import { resolveStreetScope } from "./parcel-scope.server";
import { normalizeParcelResponse } from "./parcels";
import {
  readStoredAssessmentByKey,
  readStoredStreetAssessments,
} from "./parcel-town-snapshot.server";
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./parcel-fuel.server", () => ({
  savedParcelOwner: vi.fn(),
  withSavedParcelAssessment: vi.fn(),
}));
vi.mock("./super-admin.server", () => ({
  workspaceSuperAdmins: async () => [],
  isWorkspaceDev: () => false,
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequestHeader: () => undefined,
}));
vi.mock("./parcel-town-snapshot.server", () => ({
  readStoredAssessmentByKey: vi.fn(),
  readStoredStreetAssessments: vi.fn().mockResolvedValue(null),
}));
vi.mock("./parcel-scope.server", async (original) => ({
  ...(await original<typeof import("./parcel-scope.server")>()),
  resolveStreetScope: vi.fn(),
}));
beforeEach(() => {
  vi.clearAllMocks();
  clearMunicipalityCache();
  vi.mocked(resolveStreetScope).mockResolvedValue({
    collection: { type: "FeatureCollection", features: [] },
    truncated: false,
    retrievedAt: "today",
    notice: "Street boundary locked",
  });
});
afterEach(() => vi.unstubAllGlobals());

const assignmentParcel = (id: number) => ({
  type: "Feature",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [-71.4, 42.5],
        [-71.3, 42.5],
        [-71.3, 42.6],
        [-71.4, 42.5],
      ],
    ],
  },
  properties: {
    OBJECTID: id,
    TOWN_ID: 347,
    LOC_ID: "lot",
    PROP_ID: String(id),
    UNITS: 2,
    USE_CODE: "104",
  },
});

it("only recovers an exact assessment key when the live match is unique", async () => {
  const parcel = assignmentParcel(26);
  const key = '[347,"lot","26"]';
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ type: "FeatureCollection", features: [parcel] }))
    .mockResolvedValueOnce(
      Response.json({
        type: "FeatureCollection",
        features: [parcel, { ...parcel, properties: { ...parcel.properties, OBJECTID: 27 } }],
      }),
    );
  vi.stubGlobal("fetch", fetch);

  expect((await fetchUniqueParcelsByKeys([key])).get(key)?.properties.objectId).toBe(26);
  expect(await fetchUniqueParcelsByKeys([key])).toEqual(new Map());
});

it("assigns an exact saved assessment without a live MassGIS request", async () => {
  const key = '[347,"lot","26"]';
  const feature = normalizeParcelResponse({
    type: "FeatureCollection",
    features: [assignmentParcel(26)],
  }).collection.features[0]!;
  vi.mocked(readStoredAssessmentByKey).mockResolvedValueOnce({
    feature,
    version: "current",
    chunk: 1,
  });
  const fetch = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
  vi.stubGlobal("fetch", fetch);

  expect((await resolveHouseholdAssignmentParcels([key, key])).get(key)).toBe(feature);
  expect(readStoredAssessmentByKey).toHaveBeenCalledExactlyOnceWith(347, key);
  expect(fetch).not.toHaveBeenCalled();
});

it("loads only the owner supplement once for repeated list keys", async () => {
  const key = '[347,"lot","26"]';
  const feature = normalizeParcelResponse({
    type: "FeatureCollection",
    features: [assignmentParcel(26)],
  }).collection.features[0]!;
  vi.mocked(readStoredAssessmentByKey).mockResolvedValueOnce({
    feature,
    version: "current",
    chunk: 1,
  });
  vi.mocked(savedParcelOwner).mockResolvedValueOnce("Updated owner");
  const parcels = await resolveHouseholdAssignmentParcels([key, key], "owner");
  expect(parcels.get(key)?.properties.owner).toBe("Updated owner");
  expect(savedParcelOwner).toHaveBeenCalledExactlyOnceWith(347, key);
  expect(withSavedParcelAssessment).not.toHaveBeenCalled();
  expect(feature.properties.owner).not.toBe("Updated owner");
});

it("uses MassGIS for uncovered keys and reports an unavailable assessment source", async () => {
  const key = '[347,"lot","26"]';
  vi.mocked(readStoredAssessmentByKey)
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error("Storage offline"));
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ type: "FeatureCollection", features: [assignmentParcel(26)] }),
    )
    .mockRejectedValueOnce(new TypeError("fetch failed"));
  vi.stubGlobal("fetch", fetch);

  expect((await resolveHouseholdAssignmentParcels([key])).get(key)?.properties.key).toBe(key);
  await expect(resolveHouseholdAssignmentParcels([key])).rejects.toThrow(
    "Could not verify the property assessment. Try assigning again shortly.",
  );
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("loads 100 distinct assignment parcels in four MassGIS requests and indexes them by object ID", async () => {
  const fetch = vi.fn(async (url: string) => {
    const params = new URL(url).searchParams;
    const ids = params.get("objectIds")!.split(",").map(Number);
    expect(params.get("returnGeometry")).toBe("true");
    expect(params.get("outFields")).toContain("UNITS");
    expect(ids).toHaveLength(25);
    return Response.json({
      type: "FeatureCollection",
      features: ids.reverse().map(assignmentParcel),
    });
  });
  vi.stubGlobal("fetch", fetch);
  const ids = Array.from({ length: 100 }, (_, index) => index + 1);
  const parcels = await fetchParcelsByObjectIds([...ids, 1, 2]);
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(parcels.size).toBe(100);
  expect(parcels.get(26)?.properties).toMatchObject({ key: '[347,"lot","26"]', units: 2 });
  await expect(fetchParcelsByObjectIds([])).resolves.toEqual(new Map());
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("recovers truncated batches and leaves missing parcels absent for assignment validation", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        type: "FeatureCollection",
        exceededTransferLimit: true,
        features: [assignmentParcel(1)],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ type: "FeatureCollection", features: [assignmentParcel(1)] }),
    )
    .mockResolvedValueOnce(Response.json({ type: "FeatureCollection", features: [] }));
  vi.stubGlobal("fetch", fetch);
  const parcels = await fetchParcelsByObjectIds([1, 2]);
  expect(parcels.size).toBe(1);
  expect(parcels.has(2)).toBe(false);
  expect(fetch.mock.calls.map(([url]) => new URL(url).searchParams.get("objectIds"))).toEqual([
    "1,2",
    "1",
    "2",
  ]);
});

it("loads complete municipality geometry and caches only a complete statewide response", async () => {
  const geometry = {
    type: "Polygon",
    coordinates: [
      [
        [-71.4, 42.5],
        [-71.3, 42.5],
        [-71.3, 42.6],
        [-71.4, 42.5],
      ],
    ],
  };
  const features = Array.from({ length: 351 }, (_, index) => ({
    type: "Feature",
    geometry,
    properties: { TOWN_ID: index + 1, TOWN: `Town ${index + 1}` },
  }));
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ type: "FeatureCollection", features: features.slice(0, 350) }),
    )
    .mockResolvedValueOnce(Response.json({ type: "FeatureCollection", features }));
  vi.stubGlobal("fetch", fetch);
  await expect(fetchMunicipalityOverview()).rejects.toThrow("incomplete");
  const result = await fetchMunicipalityOverview();
  expect(result).toHaveLength(351);
  expect(result[0]?.properties).toEqual({ id: 1, name: "Town 1" });
  expect(await fetchMunicipalityOverview()).toBe(result);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(new URL(fetch.mock.calls[0]![0]).searchParams.get("outFields")).toBe("TOWN_ID,TOWN");
});

it("suggests Woburn from the town directory and reuses it for more keystrokes", async () => {
  const fetch = vi.fn().mockResolvedValue(
    Response.json({
      features: [
        { attributes: { TOWN_ID: 347, TOWN: "WOBURN" } },
        { attributes: { TOWN_ID: 348, TOWN: "WORCESTER" } },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetch);
  const woburn = [{ kind: "town", text: "Woburn", magicKey: "town:347" }];
  expect(await suggestParcelTowns("wob")).toEqual(woburn);
  expect(await suggestParcelTowns("Woburn, MA")).toEqual(woburn);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(new URL(fetch.mock.calls[0]![0]).searchParams.get("returnGeometry")).toBe("false");
});

it("resolves a bare town name without querying parcel geometry", async () => {
  const fetch = vi.fn().mockResolvedValue(
    Response.json({
      features: [
        {
          attributes: { TOWN_ID: 160 },
          geometry: {
            rings: [
              [
                [-71.4, 42.5],
                [-71.3, 42.5],
                [-71.3, 42.6],
                [-71.4, 42.5],
              ],
            ],
          },
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetch);
  expect(await fetchParcels({ mode: "town", town: "lowell" })).toMatchObject({
    townId: 160,
    collection: { features: [] },
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(new URL(fetch.mock.calls[0]![0]).searchParams.get("where")).toBe("UPPER(TOWN)='LOWELL'");
});

it("requests a single municipal boundary and scopes parcel lookups to its town", async () => {
  const boundary = {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [-71.4, 42.5],
          [-71.3, 42.5],
          [-71.3, 42.6],
          [-71.4, 42.5],
        ],
      ],
    },
    properties: { TOWN_ID: 347, TOWN: "Woburn" },
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ type: "FeatureCollection", features: [boundary] }))
    .mockImplementation(() =>
      Promise.resolve(Response.json({ type: "FeatureCollection", features: [] })),
    );
  vi.stubGlobal("fetch", fetch);
  expect(await fetchMunicipalityOverview(347)).toMatchObject([{ properties: { id: 347 } }]);
  await fetchParcels(
    { mode: "viewport", bounds: [-71.4, 42.5, -71.39, 42.51], category: "all" },
    347,
  );
  await fetchParcels({ mode: "point", longitude: -71.4, latitude: 42.5 }, 347);
  const where = fetch.mock.calls.map(([url]) => new URL(url).searchParams.get("where"));
  expect(where).toEqual(["TOWN_ID=347", "TOWN_ID=347 AND (1=1)", "TOWN_ID=347 AND (1=1)"]);
});

it("scopes both spatial pages to the requested town before returning residential results", async () => {
  const feature = (OBJECTID: number, TOWN_ID: number) => ({
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [-71.24, 42.61],
          [-71.23, 42.61],
          [-71.23, 42.62],
          [-71.24, 42.61],
        ],
      ],
    },
    properties: { OBJECTID, TOWN_ID, USE_CODE: "1010" },
  });
  const page = (id: number, more: boolean) =>
    Response.json({
      type: "FeatureCollection",
      features: [feature(id, 295), feature(id + 1, 160)],
      exceededTransferLimit: more,
    });
  const fetch = vi.fn().mockResolvedValueOnce(page(1, true)).mockResolvedValueOnce(page(3, false));
  vi.stubGlobal("fetch", fetch);
  const result = await fetchParcels(
    {
      mode: "viewport",
      bounds: [-71.24, 42.61, -71.23, 42.62],
      category: "residential",
    },
    295,
  );
  expect(result.collection.features.map((f) => f.properties.objectId)).toEqual([1, 3]);
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [url] of fetch.mock.calls) {
    const params = new URL(url).searchParams;
    expect(params.get("where")).not.toContain("TOWN_ID");
    expect(params.get("geometry")).toBe("-71.24,42.61,-71.23,42.62");
  }
});

it("reads a second ArcGIS page for a dense viewport and preserves the transfer limit", async () => {
  const features = (id: number) => [
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-71.4, 42.5],
            [-71.39, 42.5],
            [-71.39, 42.51],
            [-71.4, 42.5],
          ],
        ],
      },
      properties: { OBJECTID: id },
    },
  ];
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        type: "FeatureCollection",
        features: features(1),
        exceededTransferLimit: true,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        type: "FeatureCollection",
        features: features(2),
        exceededTransferLimit: true,
      }),
    );
  vi.stubGlobal("fetch", fetch);
  const result = await fetchParcels({
    mode: "viewport",
    bounds: [-71.41, 42.49, -71.38, 42.52],
    category: "all",
  });
  expect(result.collection.features.map(({ properties }) => properties.objectId)).toEqual([1, 2]);
  expect(result.truncated).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(2);
  const page = new URL(fetch.mock.calls[1]![0]);
  expect(page.searchParams.get("resultOffset")).toBe("500");
  expect(page.searchParams.get("orderByFields")).toBe("OBJECTID ASC");
});

it("continues town browsing from the last assessment without exposing owner fields", async () => {
  const feature = (id: number) => ({
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [-71.4, 42.5],
          [-71.39, 42.5],
          [-71.39, 42.51],
          [-71.4, 42.5],
        ],
      ],
    },
    properties: { OBJECTID: id, TOWN_ID: 56, LOC_ID: "shared", PROP_ID: String(id) },
  });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        type: "FeatureCollection",
        features: [feature(2), feature(9)],
        exceededTransferLimit: true,
      }),
    )
    .mockResolvedValueOnce(Response.json({ type: "FeatureCollection", features: [feature(13)] }));
  vi.stubGlobal("fetch", fetch);
  const first = await fetchTownParcelPage(56, 0);
  expect(first.next).toBe(9);
  const second = await fetchTownParcelPage(56, first.next!);
  expect(second.next).toBeNull();
  expect(first.features[0]?.properties.footprint).toBe(second.features[0]?.properties.footprint);
  const request = new URL(fetch.mock.calls[1]![0]);
  expect(request.searchParams.get("where")).toBe("TOWN_ID=56 AND OBJECTID>9");
  expect(request.searchParams.get("outFields")).not.toContain("OWNER1");
});

function streetFixture() {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-71.4, 42.5],
              [-71.3, 42.5],
              [-71.3, 42.7],
              [-71.4, 42.5],
            ],
          ],
        },
        properties: {
          OBJECTID: 10,
          TOWN_ID: 56,
          LOC_ID: "M_10",
          PROP_ID: "10",
          CITY: "CHELMSFORD",
          FULL_STR: "WESTFORD ST",
        },
      },
    ],
  };
}
it("uses the verified saved street for a map selection without live MassGIS", async () => {
  const saved = {
    ...normalizeParcelResponse(streetFixture()),
    townId: 56,
    street: "WESTFORD STREET",
    snapshots: vi.fn(),
  };
  saved.collection.features[0]!.properties.street = "";
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.mocked(readStoredStreetAssessments).mockResolvedValueOnce({
    ...saved,
    selected: saved.collection.features[0]!.properties,
  });
  const result = await fetchStreetForParcel(
    10,
    saved.collection.features[0]!.properties.footprint,
    AbortSignal.timeout(1000),
  );
  expect(readStoredStreetAssessments).toHaveBeenCalledWith(56, 10);
  expect(result.label).toBe("WESTFORD STREET, CHELMSFORD");
  expect(fetch).not.toHaveBeenCalled();
});

it("does not assign a cached street when the footprint changed", async () => {
  const saved = {
    ...normalizeParcelResponse(streetFixture()),
    townId: 56,
    street: "WESTFORD STREET",
    snapshots: vi.fn(),
  };
  saved.collection.features[0]!.properties.street = "";
  vi.mocked(readStoredStreetAssessments).mockResolvedValueOnce({
    ...saved,
    selected: saved.collection.features[0]!.properties,
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(streetFixture()))));
  await expect(fetchStreetForParcel(10, '[56,"old"]', AbortSignal.timeout(1000))).rejects.toThrow(
    "parcel reference changed",
  );
});

it("loads the same exact parcel data for map and typed street previews without requesting road or town geometry", async () => {
  const raw = streetFixture();
  const footprint = normalizeParcelResponse(raw).collection.features[0]!.properties.footprint;
  const fetch = vi.fn((input: string) =>
    Promise.resolve(
      new Response(
        JSON.stringify(
          input.includes("L3_FTP_Download") ? { features: [{ attributes: { TOWN_ID: 56 } }] } : raw,
        ),
      ),
    ),
  );
  vi.stubGlobal("fetch", fetch);
  const deadline = AbortSignal.timeout(5000);
  const map = await fetchStreetForParcel(10, footprint, deadline);
  const typed = await fetchStreetForAssignment(
    "Westford St, Chelmsford, MA",
    "Chelmsford",
    deadline,
  );
  expect(map.label).toBe(typed.label);
  expect(map.collection).toEqual(typed.collection);
  expect(resolveStreetScope).not.toHaveBeenCalled();
  const queries = fetch.mock.calls.map(([url]) => new URL(url).searchParams);
  expect(queries[0]?.get("objectIds")).toBe("10");
  expect(queries[2]?.get("returnGeometry")).toBe("false");
  expect(queries[1]?.get("where")).toBe(queries[3]?.get("where"));
  expect(queries[1]?.get("where")).toContain("TOWN_ID=56 AND FULL_STR IN");
  expect(queries[1]?.has("geometry")).toBe(false);
});
it("rejects stale map selection, a parcel from another town, and typed addresses as street previews", async () => {
  const raw = streetFixture();
  const footprint = normalizeParcelResponse(raw).collection.features[0]!.properties.footprint;
  const other = streetFixture();
  other.features[0]!.properties.TOWN_ID = 160;
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(raw)))
    .mockResolvedValueOnce(new Response(JSON.stringify(raw)))
    .mockResolvedValueOnce(new Response(JSON.stringify(other)))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ features: [{ attributes: { TOWN_ID: 56 } }] })),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ type: "FeatureCollection", features: [] })),
    );
  vi.stubGlobal("fetch", fetch);
  const deadline = AbortSignal.timeout(5000);
  await expect(fetchStreetForParcel(10, "old footprint", deadline)).rejects.toThrow(
    "parcel reference changed",
  );
  expect(fetch).toHaveBeenCalledTimes(1);
  await expect(fetchStreetForParcel(10, footprint, deadline)).rejects.toThrow(
    "confirm this parcel on the street",
  );
  await expect(fetchStreetForAssignment("10 Westford St", "Chelmsford", deadline)).rejects.toThrow(
    "No exact street records",
  );
});

function membership(joined: string | null, status = "active", theme = {}) {
  const q = (data: unknown) => {
    const chain = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
    };
    chain.select.mockReturnValue(chain);
    chain.eq.mockReturnValue(chain);
    return chain;
  };
  const client = {
    from: vi.fn((table: string) =>
      q(
        table === "organization_members"
          ? { joined_at: joined, role: "sales" }
          : status === "active"
            ? { theme }
            : null,
      ),
    ),
  } as unknown as SupabaseClient;
  vi.mocked(getSupabaseAdmin).mockReturnValue(client);
  return client;
}
it("uses one membership and one active theme read for parcel access", async () => {
  const client = membership("today");
  const authorized = await requireParcelAccess(client, "user", "org");
  expect(authorized.access.permissions).toContain("inbox.view");
  expect(client.from).toHaveBeenCalledTimes(2);
  expect(client.from).toHaveBeenCalledWith("organization_members");
  expect(client.from).toHaveBeenCalledWith("organizations");
  const query = vi.mocked(client.from).mock.results[1]!.value;
  expect(query.eq).toHaveBeenCalledWith("status", "active");
});
it.each([
  [null, "active"],
  ["today", "suspended"],
])("denies pending memberships and suspended workspaces", async (joined, status) => {
  await expect(requireParcelAccess(membership(joined, status!), "user", "org")).rejects.toThrow(
    /active workspace|not a member/,
  );
});
it("denies unknown role overrides even when normal role resolution falls back to Sales", async () => {
  const client = membership("today", "active", {
    member_roles: { user: "retired" },
  });
  await expect(requireParcelAccess(client, "user", "org")).rejects.toThrow(/permission/i);
});
it("does not grant default sales writes if a custom role has read-only permissions", async () => {
  const client = membership("today", "active", {
    member_roles: { user: "readonly" },
    custom_roles: [
      {
        id: "readonly",
        name: "Read-only",
        baseRole: "sales",
        permissions: ["leads.view", "inbox.view"],
      },
    ],
  });
  await expect(requireParcelAccess(client, "user", "org", true)).rejects.toThrow(/permission/i);
  await expect(requireParcelAccess(client, "user", "org", false)).resolves.toMatchObject({
    memberRole: "sales",
  });
});
it("requires lead-edit permission as well as prospect-write permission for linking", async () => {
  const client = membership("today", "active", {
    member_roles: { user: "researcher" },
    custom_roles: [
      {
        id: "researcher",
        name: "Researcher",
        baseRole: "sales",
        permissions: ["inbox.view", "inbox.qualify"],
      },
    ],
  });
  await expect(requireParcelAccess(client, "user", "org", true)).resolves.toMatchObject({
    memberRole: "sales",
  });
  await expect(requireParcelAccess(client, "user", "org", true, "leads.edit")).rejects.toThrow(
    "permission",
  );
});
it.each([
  new Response(JSON.stringify({ error: { code: 400 } })),
  new Response("failure", { status: 503 }),
])("reports upstream errors instead of empty property results", async (response) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
  await expect(fetchParcels({ mode: "detail", objectId: 1 })).rejects.toThrow(
    "MassGIS could not respond",
  );
});
it("fails safely on timeout", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timeout", "TimeoutError")));
  await expect(fetchParcels({ mode: "detail", objectId: 1 })).rejects.toThrow(
    "MassGIS could not respond",
  );
});
it("resolves a full address to bounded parcels without a statewide attribute scan", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          features: [
            {
              attributes: { TOWN_ID: 56 },
              geometry: {
                rings: [
                  [
                    [-71.4, 42.5],
                    [-71.3, 42.7],
                  ],
                ],
              },
            },
          ],
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ candidates: [{ score: 100, location: { x: -71.35, y: 42.6 } }] }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ type: "FeatureCollection", features: [] })),
    );
  vi.stubGlobal("fetch", fetch);
  const result = await fetchParcels({
    mode: "search",
    town: "Chelmsford",
    term: "41 Westford St",
    field: "address",
    category: "all",
  });
  expect(result.notice).toContain("previous search area");
  const parcelURL = new URL(fetch.mock.calls[2]![0] as string);
  expect(parcelURL.searchParams.get("geometry")).toBeTruthy();
  expect(parcelURL.searchParams.get("where")).toContain("TOWN_ID=56");
  expect(parcelURL.searchParams.get("where")).not.toContain("SITE_ADDR");
});
it("does not show parcels for low-confidence geocoder matches", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          features: [
            {
              attributes: { TOWN_ID: 56 },
              geometry: {
                rings: [
                  [
                    [-71.4, 42.5],
                    [-71.3, 42.7],
                  ],
                ],
              },
            },
          ],
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ candidates: [{ score: 75, location: { x: -71.35, y: 42.6 } }] }),
      ),
    );
  vi.stubGlobal("fetch", fetch);
  expect(
    (
      await fetchParcels({
        mode: "search",
        town: "Chelmsford",
        term: "Ambiguous",
        field: "address",
        category: "all",
      })
    ).collection.features,
  ).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("only treats missing schema codes as unavailable, not permission or connection failures", () => {
  expect(isProspectSchemaMissing({ code: "PGRST205" })).toBe(true);
  expect(isProspectSchemaMissing({ code: "42501" })).toBe(false);
});
it("bounds suggestions to a municipality and reuses public town metadata for subsequent keystrokes", async () => {
  const town = {
    features: [
      {
        attributes: { TOWN_ID: 56 },
        geometry: {
          rings: [
            [
              [-71.4, 42.5],
              [-71.3, 42.7],
            ],
          ],
        },
      },
    ],
  };
  const suggestion = {
    suggestions: [
      { text: "41 WESTFORD ST, CHELMSFORD, MA", magicKey: "selection", isCollection: false },
    ],
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(town)))
    .mockResolvedValueOnce(new Response(JSON.stringify(suggestion)))
    .mockResolvedValueOnce(new Response(JSON.stringify(suggestion)));
  vi.stubGlobal("fetch", fetch);
  expect(await fetchAddressSuggestions({ town: "Chelmsford", text: "41 Wes" })).toHaveLength(1);
  await fetchAddressSuggestions({ town: "Chelmsford", text: "41 West" });
  expect(fetch).toHaveBeenCalledTimes(3);
  const params = new URL(fetch.mock.calls[1]![0] as string).searchParams;
  expect(JSON.parse(params.get("searchExtent")!)).toMatchObject({
    spatialReference: { wkid: 4326 },
  });
  expect(params.get("text")).toBe("41 Wes");
  expect(params.get("location")).toBeTruthy();
});
it("passes the selected suggestion token and full label without appending the town twice", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          features: [
            {
              attributes: { TOWN_ID: 56 },
              geometry: {
                rings: [
                  [
                    [-71.4, 42.5],
                    [-71.3, 42.7],
                  ],
                ],
              },
            },
          ],
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              score: 100,
              location: { x: -71.35, y: 42.6 },
              attributes: { Addr_type: "StreetName" },
            },
          ],
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ type: "FeatureCollection", features: [] })),
    );
  vi.stubGlobal("fetch", fetch);
  const result = await fetchParcels({
    mode: "search",
    town: "Chelmsford",
    term: "WESTFORD ST, CHELMSFORD, MA",
    magicKey: "selected-address",
    field: "address",
    category: "all",
  });
  const params = new URL(fetch.mock.calls[1]![0] as string).searchParams;
  expect(params.get("magicKey")).toBe("selected-address");
  expect(params.get("SingleLine")).toBe("WESTFORD ST, CHELMSFORD, MA");
  expect(resolveStreetScope).toHaveBeenCalledWith(
    "WESTFORD ST",
    "Chelmsford",
    expect.objectContaining({ townId: 56 }),
    expect.any(AbortSignal),
  );
  expect(result.notice).toBe("Street boundary locked");
});
it("suggestion outages have a manual-entry fallback message", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  await expect(fetchAddressSuggestions({ town: "Chelmsford", text: "41 Wes" })).rejects.toThrow(
    "Enter a full address",
  );
});
it("retries street labels when composite-locator suggestion tokens return no candidates", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          features: [
            {
              attributes: { TOWN_ID: 56 },
              geometry: {
                rings: [
                  [
                    [-71.4, 42.5],
                    [-71.3, 42.7],
                  ],
                ],
              },
            },
          ],
        }),
      ),
    )
    .mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [] })))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              score: 100,
              location: { x: -71.35, y: 42.6 },
              attributes: { Addr_type: "StreetName" },
            },
          ],
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ type: "FeatureCollection", features: [] })),
    );
  vi.stubGlobal("fetch", fetch);
  const result = await fetchParcels({
    mode: "search",
    town: "Chelmsford",
    term: "WESTFORD ST, CHELMSFORD, MA",
    magicKey: "expired-token",
    field: "address",
    category: "all",
  });
  const fallback = new URL(fetch.mock.calls[2]![0] as string);
  expect(fallback.searchParams.has("magicKey")).toBe(false);
  expect(result.notice).toBe("Street boundary locked");
});
it("locks only the exact matched footprint and loads all condo assessments rather than the first nearby house", async () => {
  const geometry = {
    type: "Polygon",
    coordinates: [
      [
        [-71.36, 42.6],
        [-71.35, 42.6],
        [-71.35, 42.61],
        [-71.36, 42.61],
        [-71.36, 42.6],
      ],
    ],
  };
  const feature = (id: number, address: string, loc: string) => ({
    type: "Feature",
    geometry,
    properties: { OBJECTID: id, TOWN_ID: 56, LOC_ID: loc, PROP_ID: String(id), SITE_ADDR: address },
  });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          features: [
            {
              attributes: { TOWN_ID: 56 },
              geometry: {
                rings: [
                  [
                    [-71.4, 42.5],
                    [-71.3, 42.7],
                  ],
                ],
              },
            },
          ],
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ candidates: [{ score: 100, location: { x: -71.35, y: 42.6 } }] }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          type: "FeatureCollection",
          features: [
            feature(1, "43 WESTFORD ST", "neighbor"),
            feature(2, "41 WESTFORD ST #A", "correct"),
          ],
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          type: "FeatureCollection",
          features: [
            feature(2, "41 WESTFORD ST #A", "correct"),
            feature(3, "41 WESTFORD ST #B", "correct"),
          ],
        }),
      ),
    );
  vi.stubGlobal("fetch", fetch);
  const result = await fetchParcels({
    mode: "search",
    town: "Chelmsford",
    term: "41 Westford Street",
    field: "address",
    category: "all",
  });
  expect(result.scope?.kind).toBe("address");
  expect(result.collection.features.map((f) => f.properties.objectId)).toEqual([2, 3]);
});
it("requires confirmation rather than locking unrelated nearby properties when an address cannot be matched", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          features: [
            {
              attributes: { TOWN_ID: 56 },
              geometry: {
                rings: [
                  [
                    [-71.4, 42.5],
                    [-71.3, 42.7],
                  ],
                ],
              },
            },
          ],
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ candidates: [{ score: 100, location: { x: -71.35, y: 42.6 } }] }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: {
                type: "Polygon",
                coordinates: [
                  [
                    [-71.36, 42.6],
                    [-71.35, 42.6],
                    [-71.35, 42.61],
                    [-71.36, 42.6],
                  ],
                ],
              },
              properties: {
                OBJECTID: 1,
                TOWN_ID: 56,
                LOC_ID: "nearby",
                PROP_ID: "1",
                SITE_ADDR: "43 WESTFORD ST",
              },
            },
          ],
        }),
      ),
    );
  vi.stubGlobal("fetch", fetch);
  const result = await fetchParcels({
    mode: "search",
    town: "Chelmsford",
    term: "41 Westford Street",
    field: "address",
    category: "all",
  });
  expect(result.scope).toBeUndefined();
  expect(result.requiresParcelChoice).toBe(true);
});

it("suggests statewide locations without a separate town lookup", async () => {
  const mock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        suggestions: [{ text: "HERITAGE DR, WOBURN, MA, 01801", magicKey: "w" }],
      }),
    ),
  );
  vi.stubGlobal("fetch", mock);
  expect(await fetchAddressSuggestions({ town: "", text: "Heritage Dr, Woburn" })).toEqual([
    { text: "HERITAGE DR, WOBURN, MA, 01801", magicKey: "w" },
  ]);
  expect(mock).toHaveBeenCalledTimes(1);
  const url = new URL(mock.mock.calls[0]![0]);
  expect(url.pathname).toContain("/suggest");
  expect(url.searchParams.get("text")).toBe("Heritage Dr, Woburn");
  expect(JSON.parse(url.searchParams.get("searchExtent")!).spatialReference.wkid).toBe(4326);
});

it("loads the same saved assessment facts as the map when household details are requested", async () => {
  const key = '[347,"lot","26"]';
  const feature = normalizeParcelResponse({
    type: "FeatureCollection",
    features: [assignmentParcel(26)],
  }).collection.features[0]!;
  const detailed = {
    ...feature,
    properties: {
      ...feature.properties,
      owner: "MARIA PICANCO",
      yearBuilt: 1900,
      residentialArea: 3067,
      assessedValue: 563400,
    },
  };
  vi.mocked(readStoredAssessmentByKey).mockResolvedValueOnce({
    feature,
    version: "current",
    chunk: 1,
  });
  vi.mocked(withSavedParcelAssessment).mockResolvedValueOnce(detailed);
  expect((await resolveHouseholdAssignmentParcels([key], true)).get(key)).toEqual(detailed);
  expect(withSavedParcelAssessment).toHaveBeenCalledWith(feature, "current", 1, undefined);
});
