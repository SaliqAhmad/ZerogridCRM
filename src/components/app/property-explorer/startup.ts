import { mapboxToken } from "./map-modules";
import type { QueryClient } from "@tanstack/react-query";
import { parcelCache } from "./parcel-cache";
import type { ParcelResult } from "@/lib/parcels";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import type {
  getParcelMunicipalities,
  getNearbyParcels,
  queryParcels,
} from "@/lib/parcels.functions";
import { parcelMarkerPosition } from "@/lib/parcel-map-marker";
import {
  MASSACHUSETTS_BOUNDS,
  mapBoundsCenter,
  mapGeometryBounds,
  type MapBounds,
} from "@/lib/parcel-map-view";
import type { MunicipalityFeature, ParcelQuery } from "@/lib/parcels";
import {
  LOWELL_PARCEL_TOWN_ID,
  LOWELL_START_BOUNDS,
  PARCEL_PILOT_CENTERS,
} from "@/lib/parcel-town-snapshot";

export const DEFAULT_TOWN_ID = LOWELL_PARCEL_TOWN_ID;
export const DEFAULT_NEIGHBORHOOD: MapBounds = [-71.311, 42.632, -71.308, 42.635];
// Include room for the initial camera's aspect ratio and a short pan.
export const INITIAL_PARCEL_BOUNDS: MapBounds = LOWELL_START_BOUNDS;

// Start the saved neighborhood alongside the town boundary, as on first visit.
export function initialParcelBounds(focus: MapBounds): MapBounds {
  if (focus === DEFAULT_NEIGHBORHOOD) return INITIAL_PARCEL_BOUNDS;
  const [lng, lat] = mapBoundsCenter(focus);
  return [
    Math.max(-73.6, lng - 0.0055),
    Math.max(41, lat - 0.0035),
    Math.min(-69.8, lng + 0.0055),
    Math.min(43, lat + 0.0035),
  ];
}

const areaKey = (orgId: string, userId: string) => `explorer-area:${orgId}:${userId}`;

export function rememberExplorerArea(
  orgId: string,
  userId: string,
  town: MunicipalityFeature,
  bounds: MapBounds,
) {
  const [lng, lat] = mapBoundsCenter(bounds);
  if (!booleanPointInPolygon([lng, lat], town)) return;
  try {
    // Store only a neighborhood center, never a property, search or CRM selection.
    sessionStorage.setItem(
      areaKey(orgId, userId),
      JSON.stringify({
        townId: town.properties.id,
        lng: Number(lng.toFixed(4)),
        lat: Number(lat.toFixed(4)),
      }),
    );
  } catch {
    // Storage may be disabled in private browsing.
  }
}

export function explorerStart(orgId: string, userId: string): { townId: number; focus: MapBounds } {
  const fallback = { townId: DEFAULT_TOWN_ID, focus: DEFAULT_NEIGHBORHOOD };
  try {
    const raw = sessionStorage.getItem(areaKey(orgId, userId));
    if (!raw) return fallback;
    const { townId, lng, lat } = JSON.parse(raw);
    const [west, south, east, north] = MASSACHUSETTS_BOUNDS;
    if (
      !Number.isInteger(townId) ||
      townId < 1 ||
      townId > 351 ||
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      lng < west ||
      lng > east ||
      lat < south ||
      lat > north
    )
      return fallback;
    return { townId, focus: [lng - 0.0015, lat - 0.001, lng + 0.0015, lat + 0.001] };
  } catch {
    return fallback;
  }
}

export function townNeighborhoodBounds(town: MunicipalityFeature): MapBounds {
  if (town.properties.id === DEFAULT_TOWN_ID) return DEFAULT_NEIGHBORHOOD;
  const pilot = PARCEL_PILOT_CENTERS[town.properties.id as keyof typeof PARCEL_PILOT_CENTERS];
  const midpoint = mapBoundsCenter(mapGeometryBounds(town.geometry));
  const [lng, lat] =
    pilot ??
    (booleanPointInPolygon(midpoint, town, { ignoreBoundary: true })
      ? midpoint
      : (parcelMarkerPosition(town.geometry) ?? midpoint));
  return [lng - 0.0015, lat - 0.001, lng + 0.0015, lat + 0.001];
}

export { loadMapCanvas, loadMapboxMap, mapboxToken } from "./map-modules";

export function municipalityOptions(
  read: (
    ...args: Parameters<typeof getParcelMunicipalities>
  ) => ReturnType<typeof getParcelMunicipalities>,
  orgId: string,
  townId: number | null,
) {
  return {
    queryKey: ["parcel-municipality", orgId, townId],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      read({ data: { orgId, townId: townId! }, signal }),
    staleTime: 24 * 60 * 60_000,
    retry: false as const,
  };
}

export function outlineKey(
  orgId: string,
  userId: string,
  townId: number | null,
  bounds: MapBounds | null,
) {
  return ["parcel-outlines", orgId, userId, townId, bounds];
}
export function nearbyParcelOptions(
  read: (...args: Parameters<typeof getNearbyParcels>) => ReturnType<typeof getNearbyParcels>,
  orgId: string,
  townId: number | null,
  bounds: MapBounds | null,
  userId: string,
  client?: QueryClient,
) {
  const scope = { orgId, userId, townId: townId! };
  return {
    queryKey: ["property-nearby-parcels", orgId, townId, bounds, userId],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      parcelCache.load(
        scope,
        bounds!,
        read,
        signal,
        false,
        client &&
          townId === LOWELL_PARCEL_TOWN_ID &&
          mapboxToken &&
          import.meta.env["VITE_PARCEL_VECTOR_TILES"] === "1"
          ? (tiles) => {
              client.setQueryData(outlineKey(orgId, userId, townId, bounds), tiles);
            }
          : undefined,
      ),
    staleTime: (query: { state: { data: ParcelResult | undefined } }) => {
      const version = query.state.data?.snapshotVersion;
      return version && version !== parcelCache.version(scope) ? 0 : 5 * 60_000;
    },
    retry: false as const,
  };
}

// The lazy map can briefly lose its last observer during mount. Keep only
// the intentional startup prefetch alive through that transition.
export function startupParcelOptions(...args: Parameters<typeof nearbyParcelOptions>) {
  return keepStartupRead(nearbyParcelOptions(...args));
}

export function startupMunicipalityOptions(...args: Parameters<typeof municipalityOptions>) {
  return keepStartupRead(municipalityOptions(...args));
}

function keepStartupRead<T extends { queryFn: (ctx: { signal: AbortSignal }) => unknown }>(
  options: T,
): T {
  return {
    ...options,
    queryFn: () => options.queryFn({ signal: AbortSignal.timeout(30_000) }),
  };
}

export function parcelSearchOptions(
  read: (...args: Parameters<typeof queryParcels>) => ReturnType<typeof queryParcels>,
  orgId: string,
  query: ParcelQuery | null,
  townId: number | null,
  pointTownHint?: typeof LOWELL_PARCEL_TOWN_ID,
) {
  return {
    queryKey: townId
      ? ["parcel-search", orgId, query, townId]
      : pointTownHint
        ? ["parcel-search", orgId, query, "snapshot", pointTownHint]
        : ["parcel-search", orgId, query],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      read({
        data: {
          orgId,
          query: query!,
          ...(townId ? { townId } : {}),
          ...(pointTownHint ? { pointTownHint } : {}),
        },
        signal,
      }),
    staleTime: 5 * 60_000,
    retry: false as const,
  };
}
