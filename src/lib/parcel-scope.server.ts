import { buffer } from "@turf/buffer";
import { union } from "@turf/union";
import { intersect } from "@turf/intersect";
import { z } from "zod";
import type { Feature, LineString, MultiLineString } from "geojson";
import {
  buildParcelParams,
  geometrySchema,
  MUNICIPALITY_SERVICE,
  normalizeParcelResponse,
  PARCEL_SERVICE,
  parcelBounds,
  parcelQueryParams,
  type ParcelCollection,
  type MapRoad,
  type ParcelFeature,
  type ParcelResult,
} from "./parcels";
import {
  makeParcelScope,
  normalizeStreet,
  streetVariants,
  type ScopePolygon,
} from "./parcel-scope";

export const ROADS_SERVICE =
  "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/MassGIS_Roads_Hosted_Feature_Layer/FeatureServer/0";
export class SearchScopeError extends Error {}
const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
async function readJSON(
  url: string,
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetch(`${url}/query`, { method: "POST", body: params, signal });
  if (!response.ok) throw new Error("Geographic source unavailable");
  return response.json();
}
export async function readCompleteParcels(
  params: URLSearchParams,
  signal: AbortSignal,
  method: "GET" | "POST" = "POST",
): Promise<ParcelResult> {
  const features: ParcelFeature[] = [];
  params.set("resultRecordCount", "500");
  params.delete("maxAllowableOffset");
  for (let offset = 0; offset < 5000; offset += 500) {
    params.set("resultOffset", String(offset));
    const raw =
      method === "GET"
        ? await fetch(`${PARCEL_SERVICE}/query?${params}`, { signal }).then((response) => {
            if (!response.ok) throw new Error("Parcel data is unavailable. Try again shortly.");
            return response.json();
          })
        : await readJSON(PARCEL_SERVICE, params, signal);
    const page = normalizeParcelResponse(raw);
    features.push(...page.collection.features);
    if (!page.truncated)
      return {
        collection: {
          type: "FeatureCollection",
          features: [...new Map(features.map((f) => [f.properties.objectId, f])).values()],
        },
        truncated: false,
        retrievedAt: page.retrievedAt,
      };
    if (!page.collection.features.length) break;
  }
  throw new SearchScopeError(
    "This search has too many records to establish a complete boundary. The previous search area has been kept.",
  );
}

// Assignment only needs the assessments. Road corridors are used to draw map search scope.
export async function readStreetParcels(street: string, townId: number, signal: AbortSignal) {
  const name = normalizeStreet(street);
  if (!name) throw new SearchScopeError("Choose a street with a recorded name.");
  const params = parcelQueryParams();
  params.set(
    "where",
    `TOWN_ID=${townId} AND FULL_STR IN (${streetVariants(name).map(quote).join(",")})`,
  );
  const result = await readCompleteParcels(params, signal, "GET");
  return {
    ...result,
    collection: {
      ...result.collection,
      features: result.collection.features.filter(
        (f) => f.properties.townId === townId && normalizeStreet(f.properties.street) === name,
      ),
    },
  };
}
export async function resolvePropertyScope(
  feature: ParcelFeature,
  signal: AbortSignal,
): Promise<ParcelResult> {
  const { townId, locId, footprint } = feature.properties;
  if (!townId || !locId)
    throw new SearchScopeError(
      "This property has incomplete parcel identifiers and cannot be locked safely.",
    );
  const [w, s, e, n] = parcelBounds(feature);
  const params = buildParcelParams({
    mode: "viewport",
    bounds: [w - 0.00001, s - 0.00001, e + 0.00001, n + 0.00001],
    category: "all",
  });
  params.set("where", `TOWN_ID=${townId} AND LOC_ID=${quote(locId)}`);
  const result = await readCompleteParcels(params, signal);
  result.collection.features = result.collection.features.filter(
    (f) => f.properties.footprint === footprint,
  );
  if (!result.collection.features.length)
    throw new SearchScopeError(
      "The property changed at the source. Search again to confirm its boundary.",
    );
  const label = [feature.properties.address || locId, feature.properties.town]
    .filter(Boolean)
    .join(", ");
  return {
    ...result,
    scope: makeParcelScope("address", label, result.collection),
    notice:
      "Only this property's assessments can be selected. Drag the map freely to view the surroundings.",
  };
}

const coordinate = z.tuple([z.number().finite(), z.number().finite()]);
const lineGeometry = z.discriminatedUnion("type", [
  z.object({ type: z.literal("LineString"), coordinates: z.array(coordinate).min(2) }),
  z.object({
    type: z.literal("MultiLineString"),
    coordinates: z.array(z.array(coordinate).min(2)).min(1),
  }),
]);
const roadPage = z.object({
  type: z.literal("FeatureCollection"),
  features: z
    .array(
      z.object({
        type: z.literal("Feature"),
        geometry: lineGeometry,
        properties: z.record(z.string(), z.unknown()),
      }),
    )
    .max(2000),
  exceededTransferLimit: z.boolean().optional(),
  properties: z.object({ exceededTransferLimit: z.boolean().optional() }).optional(),
});

async function readStreetCorridor(
  name: string,
  townName: string,
  townId: number,
  signal: AbortSignal,
) {
  const roadParams = new URLSearchParams({
    f: "geojson",
    where: `ST_NAME_STD=${quote(name)} AND (MUNI_L=${quote(townName)} OR MUNI_R=${quote(townName)})`,
    outFields: "OBJECTID,ST_NAME_STD,STNAME_ID",
    outSR: "4326",
    returnGeometry: "true",
    resultRecordCount: "500",
    orderByFields: "OBJECTID ASC",
  });
  const roads: Feature<LineString | MultiLineString>[] = [];
  let complete = false;
  for (let offset = 0; offset < 5000; offset += 500) {
    roadParams.set("resultOffset", String(offset));
    const page = roadPage.parse(await readJSON(ROADS_SERVICE, roadParams, signal));
    roads.push(...(page.features as Feature<LineString | MultiLineString>[]));
    if (!page.exceededTransferLimit && !page.properties?.exceededTransferLimit) {
      complete = true;
      break;
    }
    if (!page.features.length) break;
  }
  if (!complete)
    throw new SearchScopeError(
      "The full street boundary could not be loaded. The previous search area has been kept.",
    );
  if (!roads.length)
    throw new SearchScopeError(
      "No exact street boundary was found in this town. Choose a full street suggestion or search a specific property.",
    );

  const townParams = new URLSearchParams({
    f: "geojson",
    where: `TOWN_ID=${townId}`,
    outFields: "TOWN_ID",
    outSR: "4326",
    returnGeometry: "true",
  });
  const townRaw = z
    .object({
      type: z.literal("FeatureCollection"),
      features: z.array(z.object({ geometry: geometrySchema })),
    })
    .parse(await readJSON(MUNICIPALITY_SERVICE, townParams, signal));
  const townFeature = townRaw.features[0];
  if (!townFeature)
    throw new SearchScopeError(
      "The town boundary is unavailable. The previous search area has been kept.",
    );
  const townPolygon: ScopePolygon = {
    type: "Feature",
    properties: {},
    geometry: townFeature.geometry,
  };
  // A narrow road corridor keeps navigation continuous; accepted properties are
  // added in full below. Clip the road corridor to the selected municipality.
  const corridors = roads
    .map((road) => buffer(road, 8, { units: "meters", steps: 6 }))
    .filter((f): f is ScopePolygon => Boolean(f));
  const roadArea =
    corridors.length === 1
      ? corridors[0]
      : union({ type: "FeatureCollection", features: corridors });
  if (!roadArea) throw new SearchScopeError("The street boundary could not be established.");
  const corridor = intersect({ type: "FeatureCollection", features: [roadArea, townPolygon] });
  if (!corridor) throw new SearchScopeError("This street does not intersect the selected town.");
  return corridor;
}

export async function readMapRoads(bounds: [number, number, number, number], detail: boolean) {
  const params = new URLSearchParams({
    f: "geojson",
    where: detail ? "ROAD_CLASS BETWEEN 1 AND 5" : "ROAD_CLASS BETWEEN 1 AND 3",
    geometry: bounds.join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    outSR: "4326",
    outFields: "OBJECTID,ROAD_CLASS,ST_NAME_STD",
    returnGeometry: "true",
    maxAllowableOffset: detail ? "0.000014" : "0.00008",
    resultRecordCount: "1000",
    orderByFields: "ROAD_CLASS ASC,OBJECTID ASC",
  });
  const roads: MapRoad[] = [];
  const signal = AbortSignal.timeout(10_000);
  for (const offset of [0, 1000]) {
    params.set("resultOffset", String(offset));
    const page = roadPage.parse(await readJSON(ROADS_SERVICE, params, signal));
    for (const feature of page.features) {
      const { ROAD_CLASS, ST_NAME_STD } = feature.properties;
      const roadClass = Number(ROAD_CLASS);
      if (!Number.isInteger(roadClass) || roadClass < 1 || roadClass > (detail ? 5 : 3)) continue;
      roads.push({
        ...feature,
        properties: { roadClass, name: typeof ST_NAME_STD === "string" ? ST_NAME_STD.trim() : "" },
      });
    }
    if (!page.exceededTransferLimit && !page.properties?.exceededTransferLimit) break;
  }
  return roads;
}

export async function resolveStreetScope(
  street: string,
  town: string,
  municipality: { townId: number; bounds: [number, number, number, number] },
  signal: AbortSignal,
): Promise<ParcelResult> {
  const name = normalizeStreet(street);
  const townName = town.trim().toUpperCase();
  // Parcel membership defines selection; an unavailable road service must not discard it.
  const [corridor, result] = await Promise.all([
    readStreetCorridor(name, townName, municipality.townId, signal).catch(() => undefined),
    readStreetParcels(name, municipality.townId, signal),
  ]);
  if (!corridor && !result.collection.features.length)
    throw new SearchScopeError(
      "No exact street boundary was found in this town. Choose a full street suggestion or search a specific property.",
    );
  return {
    ...result,
    scope: makeParcelScope("street", `${name}, ${townName}`, result.collection, corridor),
    notice:
      "Only properties on this street within this town can be selected. Drag the map freely to view the surroundings.",
  };
}
