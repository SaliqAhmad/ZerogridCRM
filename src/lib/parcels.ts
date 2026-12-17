import { z } from "zod";
import type {
  Feature,
  FeatureCollection,
  LineString,
  MultiLineString,
  MultiPolygon,
  Polygon,
} from "geojson";
import type { ParcelScope } from "./parcel-scope";
import type { ParcelFuel } from "./parcel-fuel";
import type { AssessorRecord } from "./assessor";

export const PARCEL_SERVICE =
  "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0";
export const MUNICIPALITY_SERVICE =
  "https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/L3_FTP_Download/FeatureServer/0";
export const ADDRESS_LOCATOR =
  "https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/MASSMAPPER_COMPOSITE/GeocodeServer";
export const PARCEL_LIMIT = 500;
export const PARCEL_MIN_ZOOM = 15;
export const PARCEL_CATEGORIES = [
  "all",
  "residential",
  "commercial",
  "industrial",
  "other",
] as const;
export type ParcelCategory = (typeof PARCEL_CATEGORIES)[number];
export const PARCEL_COLORS = {
  residential: "#70a98c",
  commercial: "#d7b66f",
  industrial: "#a697c7",
  other: "#91a7b1",
};
export const PARCEL_ESTIMATE_STYLES = {
  estimated: { label: "Estimate saved", color: "#167dad", outline: "Blue dashed outline" },
  updated: { label: "Estimate recalculated", color: "#8850b4", outline: "Purple dashed outline" },
} as const;
export type ParcelEstimateState = keyof typeof PARCEL_ESTIMATE_STYLES;
export const boundsSchema = z
  .tuple([
    z.number().min(-73.6).max(-69.8),
    z.number().min(41).max(43),
    z.number().min(-73.6).max(-69.8),
    z.number().min(41).max(43),
  ])
  .refine(
    ([w, s, e, n]) => w < e && s < n && e - w <= 0.09 && n - s <= 0.09,
    "Zoom in to explore individual parcels",
  );
export const parcelQuerySchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("town"),
    town: z.string().trim().min(2).max(40),
    withinTown: z.string().trim().min(2).max(40).optional(),
  }),
  z.object({
    mode: z.literal("viewport"),
    bounds: boundsSchema,
    category: z.enum(PARCEL_CATEGORIES).default("all"),
  }),
  z.object({
    mode: z.literal("point"),
    longitude: z.number().min(-73.6).max(-69.8),
    latitude: z.number().min(41).max(43),
  }),
  z.object({
    mode: z.literal("search"),
    town: z.string().trim().min(2).max(40),
    term: z.string().trim().min(2).max(160),
    magicKey: z.string().min(1).max(2048).optional(),
    field: z.enum(["address", "parcel"]).default("address"),
    category: z.enum(PARCEL_CATEGORIES).default("all"),
  }),
  z.object({ mode: z.literal("detail"), objectId: z.number().int().positive() }),
  z.object({
    mode: z.literal("property"),
    objectId: z.number().int().positive(),
    expectedFootprint: z.string().min(1).max(250),
  }),
]);
export type ParcelQuery = z.infer<typeof parcelQuerySchema>;
export const PROPERTY_CARD_PAGE_SIZE = 24;
export const addressSuggestSchema = z.object({
  town: z.string().trim().max(40).default(""),
  text: z.string().trim().min(3).max(160),
  includeTowns: z.boolean().optional(),
  center: z.tuple([z.number().min(-73.6).max(-69.8), z.number().min(41).max(43)]).optional(),
});
export type AddressSuggestion = { text: string; magicKey: string; kind?: "town" };
const bostonPostalLocalities = new Set([
  "ALLSTON",
  "BRIGHTON",
  "CHARLESTOWN",
  "DORCHESTER",
  "EAST BOSTON",
  "HYDE PARK",
  "JAMAICA PLAIN",
  "MATTAPAN",
  "READVILLE",
  "ROSLINDALE",
  "ROXBURY",
  "ROXBURY CROSSING",
  "SOUTH BOSTON",
  "WEST ROXBURY",
]);

export function parcelMunicipality(locality: string) {
  const name = locality.trim().replace(/\s+/g, " ");
  return bostonPostalLocalities.has(name.toUpperCase()) ? "Boston" : name;
}

// Full locator labels include a municipality or a recognized postal locality.
export function searchLocation(text: string): { town: string; query: string } | null {
  const parts = text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const state = parts.findIndex(
    (part, i) => i > 0 && /^(MA|Massachusetts)(\s+\d{5}(-\d{4})?)?$/i.test(part),
  );
  if (state === 1 || (state < 0 && parts.length !== 2)) return null;
  const town = parts[state > 1 ? state - 1 : 1];
  if (!town || town.length < 2 || town.length > 40 || !/^[a-z .'-]+$/i.test(town)) return null;
  return { town: parcelMunicipality(town), query: parts[0]! };
}
export function addressSearchText(text: string, town: string) {
  const trimmed = text.trim();
  return /,\s*(MA|Massachusetts)(\s*,?\s*\d{5}(-\d{4})?)?$/i.test(trimmed)
    ? trimmed
    : searchLocation(trimmed)
      ? `${trimmed}, MA`
      : `${trimmed}, ${town.trim()}, MA`;
}
export function normalizeAddressSuggestions(raw: unknown, town = ""): AddressSuggestion[] {
  const response = z
    .object({
      suggestions: z
        .array(
          z.object({
            text: z.string().min(1).max(160),
            magicKey: z.string().min(1).max(2048),
            isCollection: z.boolean().optional(),
          }),
        )
        .max(100),
    })
    .parse(raw);
  const normalize = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const seen = new Set<string>();
  return response.suggestions
    .filter((s) => {
      const label = normalize(s.text);
      const location = searchLocation(s.text);
      const inTown = location && normalize(location.town) === normalize(parcelMunicipality(town));
      const inMassachusetts =
        /,\s*(MA|Massachusetts)(\s*,?\s*\d{5}(-\d{4})?)?$/i.test(s.text) && Boolean(location);
      if (s.isCollection || (town ? !inTown : !inMassachusetts) || seen.has(label)) return false;
      seen.add(label);
      return true;
    })
    .slice(0, 6)
    .map(({ text, magicKey }) => ({ text, magicKey }));
}
export type ParcelProperties = {
  objectId: number;
  key: string | null;
  footprint: string;
  townId: number | null;
  locId: string;
  propertyId: string;
  mapId: string;
  address: string;
  street: string;
  town: string;
  zip: string;
  owner: string;
  mailingAddress: string;
  useCode: string;
  useDescription: string;
  category: Exclude<ParcelCategory, "all">;
  assessedValue: number | null;
  fiscalYear: number | null;
  yearBuilt: number | null;
  buildingArea: number | null;
  residentialArea?: number | null;
  lotSize: number | null;
  lotUnits: string;
  units: number | null;
  saleDate: string;
  salePrice: number | null;
  savedAssessment?: {
    fuel?: ParcelFuel;
    heatingType?: string | null;
    massGis?: { sourceUrl: string; checkedAt: string; fields: Record<string, string> };
    municipal?: AssessorRecord;
  };
};
export type ParcelFeature = Feature<Polygon | MultiPolygon, ParcelProperties>;

/** Saved map catalogs can omit facts already present in the selected assessment. */
export function mergeParcelAssessment(
  selected: ParcelProperties | undefined,
  saved: ParcelProperties | undefined,
): ParcelProperties | undefined {
  if (!selected) return saved;
  if (!saved || !selected.key || selected.key !== saved.key) return selected;
  const facts = Object.fromEntries(
    Object.entries(saved).filter(
      ([, value]) =>
        value !== null && value !== undefined && (typeof value !== "string" || value.trim() !== ""),
    ),
  );
  return {
    ...selected,
    ...facts,
    ...(selected.savedAssessment || saved.savedAssessment
      ? { savedAssessment: { ...selected.savedAssessment, ...saved.savedAssessment } }
      : {}),
  };
}

export type PropertyCard = {
  properties: Pick<
    ParcelProperties,
    "objectId" | "key" | "address" | "useDescription" | "category"
  > &
    Partial<Pick<ParcelProperties, "owner">>;
  snapshot?: { version: string; chunk: number };
  feature?: ParcelFeature;
  fuel?: ParcelFuel;
  fuelCheckedAt?: string;
  fuelSourceUrl?: string | null;
  heatingType?: string | null;
  heatingCheckedAt?: string;
  ownerUnavailable?: true;
  ownerVerified?: true;
  heatingUnavailable?: true;
};
export type PropertyCardPage = {
  cards: PropertyCard[];
  next: number | null;
  fuelUnavailable?: true;
};
export type MunicipalityFeature = Feature<Polygon | MultiPolygon, { id: number; name: string }>;
export type MapRoad = Feature<LineString | MultiLineString, { name: string; roadClass: number }>;
export type ParcelCollection = FeatureCollection<Polygon | MultiPolygon, ParcelProperties>;
export type ParcelResult = {
  snapshotVersion?: string;
  collection: ParcelCollection;
  townId?: number;
  truncated: boolean;
  retrievedAt: string;
  notice?: string;
  focusBounds?: [number, number, number, number];
  scope?: ParcelScope;
  requiresParcelChoice?: boolean;
};

export function singleParcelSelection(
  result: Pick<ParcelResult, "truncated" | "requiresParcelChoice" | "scope">,
  matches: ParcelFeature[],
  view: "search" | "point",
  category: ParcelCategory,
) {
  if (result.truncated || result.requiresParcelChoice) return null;
  if (view === "search" && result.scope?.kind !== "address") return null;
  const [match] = matches;
  if (matches.length !== 1 || !match) return null;
  return category === "all" || match.properties.category === category ? match : null;
}
export type PropertyProspect = {
  id: string;
  parcel_key: string;
  snapshot: ParcelFeature;
  retrieved_at: string;
  created_at: string;
  lead_id: string | null;
};

export function parcelCategory(code: string): Exclude<ParcelCategory, "all"> {
  if (/^1/.test(code)) return "residential";
  if (/^3/.test(code)) return "commercial";
  if (/^4/.test(code)) return "industrial";
  return "other";
}
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
export function parcelQueryParams() {
  return new URLSearchParams({
    f: "geojson",
    outSR: "4326",
    returnGeometry: "true",
    outFields:
      "OBJECTID,TOWN_ID,LOC_ID,PROP_ID,MAP_PAR_ID,SITE_ADDR,FULL_STR,CITY,ZIP,USE_CODE,USE_DESC,OWNER1,OWN_ADDR,OWN_CITY,OWN_STATE,OWN_ZIP,TOTAL_VAL,FY,YEAR_BUILT,BLD_AREA,RES_AREA,LOT_SIZE,LOT_UNITS,UNITS,LS_DATE,LS_PRICE",
    resultRecordCount: String(PARCEL_LIMIT),
    orderByFields: "OBJECTID ASC",
  });
}
export function buildParcelParams(
  input: ParcelQuery,
  municipality?: { townId: number; bounds: [number, number, number, number] },
): URLSearchParams {
  const p = parcelQueryParams();
  let where = "1=1";
  if (input.mode === "viewport") {
    p.set("geometry", input.bounds.join(","));
    p.set("geometryType", "esriGeometryEnvelope");
    p.set("maxAllowableOffset", "0.00001");
  } else if (input.mode === "point") {
    p.set("geometry", `${input.longitude},${input.latitude}`);
    p.set("geometryType", "esriGeometryPoint");
    p.set("resultRecordCount", "50");
  } else if (input.mode === "detail" || input.mode === "property") {
    p.set("objectIds", String(input.objectId));
  } else if (input.mode === "search") {
    const term = quote(input.term.toUpperCase());
    const addressPrefix = quote(input.term.toUpperCase().replaceAll("%", "").replaceAll("_", ""));
    where =
      `${municipality ? `TOWN_ID=${municipality.townId}` : `UPPER(CITY)=${quote(input.town.toUpperCase())}`} AND ` +
      (input.field === "address"
        ? `UPPER(SITE_ADDR) LIKE ${addressPrefix.slice(0, -1)}%'`
        : `(MAP_PAR_ID=${term} OR PROP_ID=${term} OR LOC_ID=${term})`);
    p.set("resultRecordCount", "50");
    if (municipality) {
      p.set("geometry", municipality.bounds.join(","));
      p.set("geometryType", "esriGeometryEnvelope");
    }
  }
  if (input.mode === "viewport" || input.mode === "search") {
    const prefixes: Partial<Record<ParcelCategory, string>> = {
      residential: "1",
      commercial: "3",
      industrial: "4",
    };
    const prefix = prefixes[input.category];
    if (prefix) where += ` AND USE_CODE LIKE '${prefix}%'`;
    else if (input.category === "other")
      where +=
        " AND (USE_CODE IS NULL OR (USE_CODE NOT LIKE '1%' AND USE_CODE NOT LIKE '3%' AND USE_CODE NOT LIKE '4%'))";
  }
  if (p.has("geometry")) {
    p.set("inSR", "4326");
    p.set("spatialRel", "esriSpatialRelIntersects");
  }
  p.set("where", where);
  return p;
}

const position = z.array(z.number().finite()).min(2).max(3);
const polygonCoordinates = z.array(z.array(position).min(4)).min(1);
export const geometrySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Polygon"), coordinates: polygonCoordinates }),
  z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(polygonCoordinates).min(1) }),
]);
const responseSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z
    .array(
      z.object({
        type: z.literal("Feature"),
        geometry: geometrySchema.nullable(),
        properties: z.record(z.string(), z.unknown()).nullable(),
      }),
    )
    .max(2000),
  properties: z.object({ exceededTransferLimit: z.boolean().optional() }).optional(),
  exceededTransferLimit: z.boolean().optional(),
});
export function normalizeParcelResponse(raw: unknown): ParcelResult {
  const source = responseSchema.parse(raw);
  const features: ParcelFeature[] = [];
  for (const row of source.features) {
    if (!row.geometry || !row.properties) continue;
    const a = row.properties;
    const text = (key: string) => (typeof a[key] === "string" ? a[key].trim() : "");
    const num = (key: string) =>
      typeof a[key] === "number" && Number.isFinite(a[key]) ? a[key] : null;
    const objectId = num("OBJECTID");
    if (!objectId || !Number.isInteger(objectId)) continue;
    const townId = num("TOWN_ID");
    const locId = text("LOC_ID");
    const propertyId = text("PROP_ID");
    // Assessment identity is separate from its shared condominium footprint.
    const key = townId && propertyId && locId ? JSON.stringify([townId, locId, propertyId]) : null;
    features.push({
      type: "Feature",
      id: objectId,
      geometry: row.geometry as Polygon | MultiPolygon,
      properties: {
        objectId,
        key,
        footprint: JSON.stringify([townId, locId || text("MAP_PAR_ID") || `object:${objectId}`]),
        townId,
        locId,
        propertyId,
        mapId: text("MAP_PAR_ID"),
        address: text("SITE_ADDR"),
        street: text("FULL_STR"),
        town: text("CITY"),
        zip: text("ZIP"),
        owner: text("OWNER1"),
        mailingAddress: [text("OWN_ADDR"), text("OWN_CITY"), text("OWN_STATE"), text("OWN_ZIP")]
          .filter(Boolean)
          .join(", "),
        useCode: text("USE_CODE"),
        useDescription: text("USE_DESC"),
        category: parcelCategory(text("USE_CODE")),
        assessedValue: num("TOTAL_VAL"),
        fiscalYear: num("FY"),
        yearBuilt: num("YEAR_BUILT"),
        buildingArea: num("BLD_AREA"),
        residentialArea: num("RES_AREA"),
        lotSize: num("LOT_SIZE"),
        lotUnits: text("LOT_UNITS"),
        units: num("UNITS"),
        saleDate: text("LS_DATE"),
        salePrice: num("LS_PRICE"),
      },
    });
  }
  return {
    collection: { type: "FeatureCollection", features },
    truncated: Boolean(source.exceededTransferLimit || source.properties?.exceededTransferLimit),
    retrievedAt: new Date().toISOString(),
  };
}
export function parcelBounds(feature: ParcelFeature): [number, number, number, number] {
  const positions =
    feature.geometry.type === "Polygon"
      ? feature.geometry.coordinates.flat()
      : feature.geometry.coordinates.flat(2);
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity;
  for (const p of positions) {
    w = Math.min(w, p[0]!);
    s = Math.min(s, p[1]!);
    e = Math.max(e, p[0]!);
    n = Math.max(n, p[1]!);
  }
  return [w, s, e, n];
}

/** Draw a condominium footprint once; keep its assessments separate in results. */
export function parcelDisplayCollection(collection: ParcelCollection): ParcelCollection {
  const footprints = new Map<string, ParcelFeature>();
  for (const feature of collection.features) {
    const prior = footprints.get(feature.properties.footprint);
    if (!prior) footprints.set(feature.properties.footprint, feature);
    else if (prior.properties.category !== feature.properties.category) {
      footprints.set(feature.properties.footprint, {
        ...prior,
        properties: { ...prior.properties, category: "other" },
      });
    }
  }
  return { type: "FeatureCollection", features: [...footprints.values()] };
}

export function parcelCollectionBounds(
  collection: ParcelCollection,
): [number, number, number, number] | null {
  if (!collection.features.length) return null;
  const bounds = collection.features.map(parcelBounds);
  return [
    Math.min(...bounds.map((b) => b[0])),
    Math.min(...bounds.map((b) => b[1])),
    Math.max(...bounds.map((b) => b[2])),
    Math.max(...bounds.map((b) => b[3])),
  ];
}
