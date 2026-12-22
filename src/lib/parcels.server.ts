import { requestReadSignal } from "./server-timing.server";
import {
  prepareHouseholdDetails,
  type readParcelFuels,
  savedParcelOwner,
  withSavedParcelAssessment,
} from "./parcel-fuel.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireOrgMembershipWithTheme } from "./org.server";
import { resolveOrgRoles, type RoleDefinition, type PermissionKey } from "./permissions";
import {
  buildParcelParams,
  parcelQueryParams,
  parcelMunicipality,
  normalizeParcelResponse,
  geometrySchema,
  PARCEL_LIMIT,
  PARCEL_SERVICE,
  MUNICIPALITY_SERVICE,
  ADDRESS_LOCATOR,
  type ParcelResult,
  type ParcelQuery,
  type ParcelFeature,
  type MunicipalityFeature,
  type AddressSuggestion,
  addressSearchText,
  normalizeAddressSuggestions,
} from "./parcels";
import { mapLabel } from "./parcel-map-view";
import {
  LOWELL_PARCEL_TOWN_ID,
  parcelPilotTownId,
  TOWN_PARCEL_FIELDS,
} from "./parcel-town-snapshot";
import {
  readStoredAssessmentByKey,
  readStoredStreetAssessments,
} from "./parcel-town-snapshot.server";
import { matchedAddressFootprints, normalizeStreet } from "./parcel-scope";
import {
  readStreetParcels,
  resolvePropertyScope,
  resolveStreetScope,
  SearchScopeError,
} from "./parcel-scope.server";

type Municipality = { townId: number; bounds: [number, number, number, number] };
const parcelSearchUnavailable =
  "MassGIS could not respond to this search. Check the town and full street address, try a smaller area, or retry shortly.";
const municipalities = new Map<string, { value: Municipality; expires: number }>();
export const clearMunicipalityCache = () => municipalities.clear();

const parcelIdentity = z.tuple([z.number().int().positive(), z.string().min(1), z.string().min(1)]);

function readParcelIdentity(key: string) {
  try {
    return parcelIdentity.safeParse(JSON.parse(key)).data;
  } catch {
    return undefined;
  }
}

async function readParcelQuery(params: URLSearchParams, signal: AbortSignal) {
  const response = await fetch(`${PARCEL_SERVICE}/query?${params}`, {
    signal,
    headers: { Accept: "application/geo+json,application/json" },
  });
  if (!response.ok) throw new Error("Upstream unavailable");
  // ArcGIS can return an error object with HTTP 200.
  return normalizeParcelResponse(await response.json());
}

export async function fetchParcelsByObjectIds(objectIds: readonly number[]) {
  const requested = new Set(objectIds);
  const ids = [...requested];
  const batchSize = 25;
  const readBatch = async (batch: number[]): Promise<ParcelFeature[]> => {
    const params = buildParcelParams({ mode: "detail", objectId: batch[0]! });
    params.set("objectIds", batch.join(","));
    const result = await readParcelQuery(params, AbortSignal.timeout(15_000));
    if (!result.truncated) return result.collection.features;
    if (batch.length === 1) throw new Error("Incomplete parcel response");
    // Split smaller if the service could not return the entire batch.
    const middle = Math.floor(batch.length / 2);
    return [
      ...(await readBatch(batch.slice(0, middle))),
      ...(await readBatch(batch.slice(middle))),
    ];
  };
  const sources = new Map<number, ParcelFeature>();
  try {
    // Keep at most four requests in flight, including when a response needs to be split.
    for (let start = 0; start < ids.length; start += batchSize * 4) {
      const batches = Array.from(
        { length: Math.ceil(Math.min(ids.length - start, batchSize * 4) / batchSize) },
        (_, index) => ids.slice(start + index * batchSize, start + (index + 1) * batchSize),
      );
      const pages = await Promise.all(batches.map(readBatch));
      for (const parcel of pages.flat()) {
        const id = parcel.properties.objectId;
        if (requested.has(id) && !sources.has(id)) sources.set(id, parcel);
      }
    }
    return sources;
  } catch (cause) {
    throw new Error(parcelSearchUnavailable, { cause });
  }
}

const municipalityOverviews = new Map<
  number,
  { features: MunicipalityFeature[]; expires: number }
>();
const municipalityNamesSchema = z.object({
  features: z.array(
    z.object({
      attributes: z.object({
        TOWN_ID: z.number().int().min(1).max(351),
        TOWN: z.string().trim().min(1),
      }),
    }),
  ),
});
let townDirectory:
  | {
      expires: number;
      names: Promise<{ id: number; name: string }[]>;
    }
  | undefined;

export async function suggestParcelTowns(text: string): Promise<AddressSuggestion[]> {
  const term = parcelMunicipality(text.replace(/,\s*(?:MA|Massachusetts)\s*$/i, "")).toUpperCase();
  if (!/^[A-Z .'-]{3,40}$/.test(term)) return [];
  return (await fetchParcelTownDirectory())
    .filter(({ name }) => name.toUpperCase().startsWith(term))
    .slice(0, 6)
    .map(({ id, name }) => ({ kind: "town", text: mapLabel(name), magicKey: `town:${id}` }));
}

export async function fetchParcelTownDirectory() {
  if (!townDirectory || townDirectory.expires <= Date.now()) {
    const names = (async () => {
      const params = new URLSearchParams({
        f: "json",
        where: "TOWN_ID BETWEEN 1 AND 351",
        outFields: "TOWN_ID,TOWN",
        returnGeometry: "false",
        resultRecordCount: "1000",
      });
      const response = await fetch(`${MUNICIPALITY_SERVICE}/query?${params}`, {
        signal: AbortSignal.timeout(4_000),
      });
      if (!response.ok) throw new Error("Town suggestions are unavailable.");
      const source = municipalityNamesSchema.parse(await response.json());
      const entries = [
        ...new Map(
          source.features.map(({ attributes }) => [
            attributes.TOWN_ID,
            { id: attributes.TOWN_ID, name: attributes.TOWN },
          ]),
        ).values(),
      ];
      return entries.sort((a, b) => a.name.localeCompare(b.name));
    })();
    townDirectory = { expires: Date.now() + 24 * 60 * 60_000, names };
    void names.catch(() => {
      if (townDirectory?.names === names) townDirectory = undefined;
    });
  }
  return townDirectory.names;
}

export async function fetchMunicipalityOverview(townId?: number): Promise<MunicipalityFeature[]> {
  const cacheKey = townId ?? 0;
  const cached = municipalityOverviews.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    return cached.features;
  }
  const params = new URLSearchParams({
    f: "geojson",
    where: townId ? `TOWN_ID=${townId}` : "TOWN_ID BETWEEN 1 AND 351",
    outFields: "TOWN_ID,TOWN",
    outSR: "4326",
    returnGeometry: "true",
    maxAllowableOffset: "0.0004",
    resultRecordCount: "1000",
  });
  const response = await fetch(`${MUNICIPALITY_SERVICE}/query?${params}`, {
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error("Municipality boundaries are unavailable.");
  const result = z
    .object({
      type: z.literal("FeatureCollection"),
      features: z.array(
        z.object({
          type: z.literal("Feature"),
          geometry: geometrySchema,
          properties: z.object({
            TOWN_ID: z.number().int().min(1).max(351),
            TOWN: z.string().trim().min(1),
          }),
        }),
      ),
    })
    .parse(await response.json());
  const features = result.features.map(({ type, geometry, properties }) => ({
    type,
    geometry,
    properties: { id: properties.TOWN_ID, name: properties.TOWN },
  }));
  if (
    townId
      ? !features.length || features.some(({ properties }) => properties.id !== townId)
      : new Set(features.map(({ properties }) => properties.id)).size !== 351
  )
    throw new Error("Municipality boundaries are incomplete.");
  if (municipalityOverviews.size >= 64)
    municipalityOverviews.delete(municipalityOverviews.keys().next().value!);
  municipalityOverviews.set(cacheKey, { features, expires: Date.now() + 24 * 60 * 60_000 });
  return features;
}

export async function fetchTownParcelPage(townId: number, after: number) {
  const params = parcelQueryParams();
  params.set("where", `TOWN_ID=${townId} AND OBJECTID>${after}`);
  params.set("outFields", TOWN_PARCEL_FIELDS);
  params.set("maxAllowableOffset", "0.000008");
  const response = await fetch(`${PARCEL_SERVICE}/query?${params}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Town parcels are unavailable.");
  const { collection, truncated } = normalizeParcelResponse(await response.json());
  const features = collection.features.filter(
    ({ properties }) => properties.townId === townId && properties.objectId > after,
  );
  const lastId = features.reduce(
    (last, { properties }) => Math.max(last, properties.objectId),
    after,
  );
  if (truncated && lastId === after) throw new Error("Town parcel loading could not continue.");
  return {
    features,
    next: truncated || features.length === PARCEL_LIMIT ? lastId : null,
  };
}

/** Resolve exact assessments without using a map extent or guessing from an address. */
export async function fetchParcelsByKeys(keys: string[]): Promise<ParcelFeature[]> {
  const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
  const matches = keys.flatMap((key) => {
    const identity = readParcelIdentity(key);
    if (!identity) return [];
    const [town, location, property] = identity;
    return [`(TOWN_ID=${town} AND LOC_ID=${quote(location)} AND PROP_ID=${quote(property)})`];
  });
  if (!matches.length) return [];
  const params = parcelQueryParams();
  params.set("where", matches.join(" OR "));
  const response = await fetch(`${PARCEL_SERVICE}/query?${params}`, {
    signal: requestReadSignal(8_000),
  });
  if (!response.ok) throw new Error("Could not load assigned parcel geometry.");
  const requested = new Set(keys);
  const result = normalizeParcelResponse(await response.json());
  if (result.truncated)
    throw new Error("Could not confirm the complete set of parcel assessments.");
  return result.collection.features.filter(
    ({ properties }) => properties.key && requested.has(properties.key),
  );
}

/** A published ObjectID may move. Recover only an unambiguous permanent assessment key. */
export async function fetchUniqueParcelsByKeys(keys: readonly string[]) {
  const uniqueKeys = [...new Set(keys)];
  const batches = Array.from({ length: Math.ceil(uniqueKeys.length / 25) }, (_, index) =>
    fetchParcelsByKeys(uniqueKeys.slice(index * 25, (index + 1) * 25)),
  );
  const parcels = new Map<string, ParcelFeature>();
  const ambiguous = new Set<string>();
  for (const feature of (await Promise.all(batches)).flat()) {
    const key = feature.properties.key!;
    if (parcels.has(key)) {
      ambiguous.add(key);
      parcels.delete(key);
    } else if (!ambiguous.has(key)) {
      parcels.set(key, feature);
    }
  }
  return parcels;
}

export async function savedAssignmentParcels(
  keys: readonly string[],
  details: boolean | "owner" | { fuel: ReturnType<typeof readParcelFuels> } = false,
) {
  const uniqueKeys = [...new Set(keys)];
  const saved = await Promise.all(
    uniqueKeys.map(async (key) => {
      const identity = readParcelIdentity(key);
      if (!identity) return null;
      const prepared =
        typeof details === "object" && uniqueKeys.length === 1
          ? prepareHouseholdDetails(identity[0], key, details.fuel)
          : undefined;
      const match = await readStoredAssessmentByKey(identity[0], key).catch(() => null);
      if (match?.feature.properties.key !== key) return null;
      if (details === "owner") {
        const owner = await savedParcelOwner(identity[0], key);
        const { feature } = match;
        return [
          key,
          owner ? { ...feature, properties: { ...feature.properties, owner } } : feature,
        ] as const;
      }
      const feature = details
        ? await withSavedParcelAssessment(
            match.feature,
            match.version,
            match.chunk,
            prepared,
          ).catch(() => match.feature)
        : match.feature;
      return [key, feature] as const;
    }),
  );
  return new Map(saved.filter((match) => match !== null));
}

export async function resolveHouseholdAssignmentParcels(
  keys: readonly string[],
  details: boolean | "owner" | { fuel: ReturnType<typeof readParcelFuels> } = false,
) {
  const uniqueKeys = [...new Set(keys)];
  const parcels = await savedAssignmentParcels(uniqueKeys, details);
  const missing = uniqueKeys.filter((key) => !parcels.has(key));
  if (missing.length) {
    const live = await fetchUniqueParcelsByKeys(missing).catch((cause) => {
      throw new Error("Could not verify the property assessment. Try assigning again shortly.", {
        cause,
      });
    });
    for (const [key, feature] of live) parcels.set(key, feature);
  }
  return parcels;
}

export async function fetchAddressSuggestions(input: { town: string; text: string }) {
  try {
    const signal = AbortSignal.timeout(8_000);
    const bounds: Municipality["bounds"] = input.town.trim()
      ? (await findMunicipality(input.town, signal)).bounds
      : [-73.51, 41.23, -69.9, 42.89];
    const [xmin, ymin, xmax, ymax] = bounds;
    const params = new URLSearchParams({
      f: "json",
      text: input.text.trim(),
      location: `${(xmin + xmax) / 2},${(ymin + ymax) / 2}`,
      maxSuggestions: "12",
      searchExtent: JSON.stringify({ xmin, ymin, xmax, ymax, spatialReference: { wkid: 4326 } }),
    });
    const response = await fetch(`${ADDRESS_LOCATOR}/suggest?${params}`, { signal });
    if (!response.ok) throw new Error("Locator unavailable");
    return normalizeAddressSuggestions(await response.json(), input.town);
  } catch {
    throw new Error(
      "Address suggestions are unavailable. Enter a full address and choose Find property.",
    );
  }
}

export async function requireParcelAccess(
  client: SupabaseClient,
  userId: string,
  orgId: string,
  write = false,
  extraPermission?: PermissionKey,
) {
  // This lookup already requires a joined member, an active org and a successful theme read.
  const authorized = await requireOrgMembershipWithTheme(
    client,
    userId,
    orgId,
    write ? "inbox.qualify" : "inbox.view",
  );
  // Keep checking the configured role explicitly. Unknown overrides must fail closed.
  const theme = authorized.theme as {
    custom_roles?: RoleDefinition[];
    member_roles?: Record<string, string>;
  };
  const roleId = theme.member_roles?.[userId] || authorized.memberRole;
  const role = resolveOrgRoles(theme.custom_roles).find((r) => r.id === roleId);
  const required: PermissionKey[] = [
    write ? "inbox.qualify" : "inbox.view",
    ...(extraPermission ? [extraPermission] : []),
  ];
  if (
    authorized.memberRole !== "admin" &&
    role?.baseRole !== "admin" &&
    !required.every((permission) => role?.permissions.includes(permission))
  )
    throw new Error("You do not have permission to access property prospects");
  return authorized;
}

export async function fetchParcels(input: ParcelQuery, townId?: number): Promise<ParcelResult> {
  try {
    const signal = requestReadSignal(
      input.mode === "search" || input.mode === "property" ? 30_000 : 15_000,
    );
    if (input.mode === "town") {
      try {
        const municipality = await findMunicipality(input.town, signal);
        return {
          townId: municipality.townId,
          collection: { type: "FeatureCollection" as const, features: [] },
          truncated: false,
          retrievedAt: new Date().toISOString(),
        };
      } catch (error) {
        if (!(error instanceof Error) || error.message !== "Town not found") throw error;
        if (input.withinTown)
          return fetchParcels({
            mode: "search",
            field: "address",
            town: input.withinTown,
            term: input.town,
            category: "all",
          });
        throw new SearchScopeError(
          "Town not found. Enter a Massachusetts town, or add the town after a street or address.",
        );
      }
    }
    const municipality =
      input.mode === "search" ? await findMunicipality(input.town, signal) : undefined;
    if (input.mode === "search" && input.field === "address" && municipality) {
      const result = await findAddressParcels(input, municipality, signal);
      return result.scope || result.collection.features.length
        ? { ...result, townId: municipality.townId }
        : result;
    }
    const params = buildParcelParams(input, municipality);
    // ArcGIS can time out combining its town index and a tiny spatial envelope.
    // Keep both pages spatial, then enforce the municipality before returning.
    const spatialFirst =
      input.mode === "viewport" &&
      input.category === "residential" &&
      input.bounds[2] - input.bounds[0] <= 0.025 &&
      input.bounds[3] - input.bounds[1] <= 0.025;
    if (townId && !spatialFirst && (input.mode === "viewport" || input.mode === "point")) {
      params.set("where", `TOWN_ID=${townId} AND (${params.get("where")})`);
    }
    const result = await readParcelQuery(params, signal);
    if (input.mode === "viewport" && result.truncated) {
      params.set("resultOffset", String(PARCEL_LIMIT));
      const next = await readParcelQuery(params, signal);
      const byId = new Map(
        [...result.collection.features, ...next.collection.features].map((feature) => [
          feature.properties.objectId,
          feature,
        ]),
      );
      result.collection.features = [...byId.values()];
      result.truncated = next.truncated;
    }
    if (spatialFirst && townId) {
      result.collection.features = result.collection.features.filter(
        (feature) => feature.properties.townId === townId,
      );
    }
    if (input.mode === "property") {
      const feature = result.collection.features[0];
      if (!feature || feature.properties.footprint !== input.expectedFootprint)
        throw new SearchScopeError(
          "The source property changed. Search again to confirm the correct property.",
        );
      return await resolvePropertyScope(feature, signal);
    }
    if (input.mode === "search" && result.collection.features.length) {
      const footprints = new Set(result.collection.features.map((f) => f.properties.footprint));
      if (footprints.size === 1)
        return await resolvePropertyScope(result.collection.features[0]!, signal);
      return {
        ...result,
        requiresParcelChoice: true,
        notice: "Several properties match. Select the correct property to lock its boundary.",
      };
    }
    return result;
  } catch (error) {
    if (error instanceof SearchScopeError) throw error;
    throw new Error(parcelSearchUnavailable);
  }
}

async function findAddressParcels(
  input: Extract<ParcelQuery, { mode: "search" }>,
  municipality: Municipality,
  signal: AbortSignal,
): Promise<ParcelResult> {
  const params = new URLSearchParams({
    f: "json",
    SingleLine: addressSearchText(input.term, input.town),
    outSR: "4326",
    maxLocations: "3",
    forStorage: "false",
    outFields: "Addr_type",
  });
  if (input.magicKey) params.set("magicKey", input.magicKey);
  let response = await fetch(`${ADDRESS_LOCATOR}/findAddressCandidates?${params}`, { signal });
  if (!response.ok) throw new Error("Address locator unavailable");
  let raw: unknown = await response.json();
  const tokenResult = z.object({ candidates: z.array(z.unknown()) }).safeParse(raw);
  // Composite-locator street tokens can expire or resolve to no candidates.
  // Retry the same full label once, without the token, within the same deadline.
  if (input.magicKey && (!tokenResult.success || tokenResult.data.candidates.length === 0)) {
    params.delete("magicKey");
    response = await fetch(`${ADDRESS_LOCATOR}/findAddressCandidates?${params}`, { signal });
    if (!response.ok) throw new Error("Address locator unavailable");
    raw = await response.json();
  }
  const data = z
    .object({
      candidates: z
        .array(
          z.object({
            score: z.number(),
            attributes: z.object({ Addr_type: z.string().optional() }).passthrough().optional(),
            location: z.object({
              x: z.number().min(-73.6).max(-69.8),
              y: z.number().min(41).max(43),
            }),
          }),
        )
        .max(10),
    })
    .parse(raw);
  const candidates = data.candidates.filter((c) => c.score >= 90).slice(0, 3);
  if (candidates.some((c) => c.attributes?.Addr_type === "StreetName"))
    return resolveStreetScope(input.term.split(",")[0]!, input.town, municipality, signal);
  const results = await Promise.all(
    candidates.map(async ({ location: { x, y }, attributes }) => {
      const street = attributes?.Addr_type === "StreetName";
      const radius = street ? 0.002 : 0.00015;
      const p = buildParcelParams({
        mode: "viewport",
        bounds: [x - radius, y - radius, x + radius, y + radius],
        category: "all",
      });
      p.set("where", `TOWN_ID=${municipality.townId} AND (${p.get("where")})`);
      p.set("resultRecordCount", "50");
      const r = await fetch(`${PARCEL_SERVICE}/query?${p}`, { signal });
      if (!r.ok) throw new Error("Parcels unavailable");
      return normalizeParcelResponse(await r.json());
    }),
  );
  const features = [
    ...new Map(
      results.flatMap((r) => r.collection.features).map((f) => [f.properties.objectId, f]),
    ).values(),
  ];
  const collection = { type: "FeatureCollection" as const, features };
  const footprints = matchedAddressFootprints(collection, input.term);
  if (footprints.length === 1)
    return resolvePropertyScope(
      features.find((f) => f.properties.footprint === footprints[0])!,
      signal,
    );
  return {
    collection: { type: "FeatureCollection", features: features.slice(0, 50) },
    retrievedAt: new Date().toISOString(),
    truncated: features.length > 50 || results.some((r) => r.truncated),
    requiresParcelChoice: features.length > 0,
    notice: features.length
      ? "Confirm the correct property below to lock its boundary. Nearby parcels are candidates, not confirmed address matches."
      : "No confirmed property was found. The previous search area has been kept.",
    ...(candidates[0]
      ? {
          focusBounds: [
            candidates[0].location.x - 0.002,
            candidates[0].location.y - 0.002,
            candidates[0].location.x + 0.002,
            candidates[0].location.y + 0.002,
          ] as [number, number, number, number],
        }
      : {}),
  };
}

// Resolve the official town ID and spatial extent before an attribute search.
// This avoids statewide scans and differences between postal cities and towns.
async function findMunicipality(town: string, signal: AbortSignal) {
  const cacheKey = town.trim().toUpperCase();
  const cached = municipalities.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.value;
  const params = new URLSearchParams({
    f: "json",
    where: `UPPER(TOWN)='${town.trim().toUpperCase().replaceAll("'", "''")}'`,
    outFields: "TOWN_ID",
    outSR: "4326",
    returnGeometry: "true",
    maxAllowableOffset: "0.0002",
    resultRecordCount: "1",
  });
  const response = await fetch(`${MUNICIPALITY_SERVICE}/query?${params}`, { signal });
  if (!response.ok) throw new Error("Town lookup unavailable");
  const data = z
    .object({
      features: z.array(
        z.object({
          attributes: z.object({ TOWN_ID: z.number().int().min(1).max(351) }),
          geometry: z.object({
            rings: z.array(z.array(z.tuple([z.number().finite(), z.number().finite()]))).min(1),
          }),
        }),
      ),
    })
    .parse(await response.json());
  const feature = data.features[0];
  if (!feature) throw new Error("Town not found");
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity;
  for (const [x, y] of feature.geometry.rings.flat()) {
    w = Math.min(w, x);
    s = Math.min(s, y);
    e = Math.max(e, x);
    n = Math.max(n, y);
  }
  if (![w, s, e, n].every(Number.isFinite)) throw new Error("Town boundary unavailable");
  const value: Municipality = {
    townId: feature.attributes.TOWN_ID,
    bounds: [w - 0.001, s - 0.001, e + 0.001, n + 0.001] as [number, number, number, number],
  };
  if (municipalities.size >= 64) municipalities.delete(municipalities.keys().next().value!);
  municipalities.set(cacheKey, { value, expires: Date.now() + 60 * 60_000 });
  return value;
}

export async function fetchStreetForParcel(
  objectId: number,
  expectedFootprint: string,
  signal: AbortSignal,
) {
  // The footprint supplies a lookup hint only. Verify both identifiers against
  // the published assessment before trusting its street.
  let townId: number | undefined;
  try {
    townId = z
      .tuple([z.number().int().min(1).max(351), z.string().min(1)])
      .parse(JSON.parse(expectedFootprint))[0];
  } catch {
    // Older references still go through the live verification below.
  }
  if (townId) {
    const stored = await readStoredStreetAssessments(townId, objectId).catch(() => null);
    signal.throwIfAborted();
    const selected = stored?.selected;
    if (
      stored &&
      selected?.town.trim() &&
      selected.townId === townId &&
      selected.objectId === objectId &&
      selected.footprint === expectedFootprint
    ) {
      return { ...stored, label: `${stored.street}, ${selected.town.toUpperCase()}` };
    }
  }
  const params = buildParcelParams({ mode: "detail", objectId });
  const response = await fetch(`${PARCEL_SERVICE}/query?${params}`, { signal });
  if (!response.ok) throw new Error("Could not verify the selected parcel. Try again.");
  const detail = normalizeParcelResponse(await response.json());
  const anchor = detail.collection.features[0]?.properties;
  if (!anchor || anchor.objectId !== objectId || anchor.footprint !== expectedFootprint)
    throw new Error("This parcel reference changed. Select the property again on the map.");
  if (!anchor.street.trim() || !anchor.town.trim() || !anchor.townId)
    throw new Error("This parcel has no recorded street and town. Search for the street by name.");

  const result = await readStreetParcels(anchor.street, anchor.townId, signal);
  if (!result.collection.features.some((f) => f.properties.footprint === anchor.footprint))
    throw new Error("Could not confirm this parcel on the street. Search for the street by name.");
  return { ...result, label: `${normalizeStreet(anchor.street)}, ${anchor.town.toUpperCase()}` };
}

export async function fetchStreetForAssignment(street: string, town: string, signal: AbortSignal) {
  const name = normalizeStreet(street);
  const townName = town.trim().toUpperCase();
  const cached = municipalities.get(townName);
  let id =
    (townName === "LOWELL" ? LOWELL_PARCEL_TOWN_ID : parcelPilotTownId(town)) ??
    (townDirectory && townDirectory.expires > Date.now()
      ? (await townDirectory.names.catch(() => [])).find((t) => t.name.toUpperCase() === townName)
          ?.id
      : undefined) ??
    (cached && cached.expires > Date.now() ? cached.value.townId : undefined);
  if (!id) {
    const params = new URLSearchParams({
      f: "json",
      where: `UPPER(TOWN)='${townName.replaceAll("'", "''")}'`,
      outFields: "TOWN_ID",
      returnGeometry: "false",
      resultRecordCount: "1",
    });
    const response = await fetch(`${MUNICIPALITY_SERVICE}/query?${params}`, { signal });
    if (!response.ok) throw new Error("Could not verify the town. Try again.");
    const result = z
      .object({
        features: z.array(
          z.object({ attributes: z.object({ TOWN_ID: z.number().int().min(1).max(351) }) }),
        ),
      })
      .parse(await response.json());
    id = result.features[0]?.attributes.TOWN_ID;
  }
  if (!id) throw new Error("Choose a recorded street and town before assigning households.");
  const stored = await readStoredStreetAssessments(id, name).catch(() => null);
  if (stored?.collection.features.length) {
    return { ...stored, label: `${name}, ${townName}` };
  }
  const result = await readStreetParcels(name, id, signal);
  if (!result.collection.features.length)
    throw new Error(
      "No exact street records were found in this town. Check the street name and try again.",
    );
  return { ...result, label: `${name}, ${townName}` };
}
const pointMunicipalities = new Map<
  string,
  { expires: number; value: { id: number; name: string } | null }
>();

export async function findMunicipalityByPoint(
  center: [number, number],
  signal: AbortSignal,
): Promise<{ id: number; name: string } | null> {
  const lon = Number(center[0].toFixed(3));
  const lat = Number(center[1].toFixed(3));
  const cacheKey = `${lon},${lat}`;
  const cached = pointMunicipalities.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.value;
  const params = new URLSearchParams({
    f: "json",
    geometry: `${lon},${lat}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "TOWN_ID,TOWN",
    returnGeometry: "false",
    resultRecordCount: "1",
  });
  const response = await fetch(`${MUNICIPALITY_SERVICE}/query?${params}`, { signal });
  if (!response.ok) return null;
  const data = municipalityNamesSchema.parse(await response.json());
  const attr = data.features[0]?.attributes;
  const value = attr ? { id: attr.TOWN_ID, name: attr.TOWN } : null;
  if (pointMunicipalities.size > 200) pointMunicipalities.clear();
  pointMunicipalities.set(cacheKey, { expires: Date.now() + 5 * 60_000, value });
  return value;
}

export function isProspectSchemaMissing(error: { code?: string } | null) {
  return error?.code === "42P01" || error?.code === "PGRST205";
}
