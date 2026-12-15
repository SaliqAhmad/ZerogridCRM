import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import type { getParcelMunicipalities, queryParcels } from "@/lib/parcels.functions";
import { parcelMarkerPosition } from "@/lib/parcel-map-marker";
import {
  MASSACHUSETTS_BOUNDS,
  mapBoundsCenter,
  mapGeometryBounds,
  type MapBounds,
} from "@/lib/parcel-map-view";
import type { MunicipalityFeature, ParcelQuery } from "@/lib/parcels";
import { LOWELL_PARCEL_TOWN_ID, PARCEL_PILOT_CENTERS } from "@/lib/parcel-town-snapshot";

export const DEFAULT_TOWN_ID = LOWELL_PARCEL_TOWN_ID;
export const DEFAULT_NEIGHBORHOOD: MapBounds = [-71.311, 42.632, -71.308, 42.635];
// Include room for the initial camera's aspect ratio and a short pan.
export const INITIAL_PARCEL_BOUNDS: MapBounds = [-71.315, 42.63, -71.304, 42.637];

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

export const loadMapCanvas = () => import("../parcel-map");
export const loadMapboxMap = () => import("./mapbox-property-map");
export const mapboxToken = (() => {
  const token = (import.meta.env["VITE_MAPBOX_PUBLIC_TOKEN"] as string | undefined)?.trim();
  return token?.startsWith("pk.") ? token : "";
})();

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

export function nearbyParcelOptions(
  read: (...args: Parameters<typeof queryParcels>) => ReturnType<typeof queryParcels>,
  orgId: string,
  townId: number | null,
  bounds: MapBounds | null,
) {
  return {
    queryKey: ["property-nearby-parcels", orgId, townId, bounds],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      read({
        data: {
          orgId,
          townId: townId!,
          fullAssessments: true,
          query: { mode: "viewport", bounds: bounds!, category: "residential" },
        },
        signal,
      }),
    staleTime: 5 * 60_000,
    retry: false as const,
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
