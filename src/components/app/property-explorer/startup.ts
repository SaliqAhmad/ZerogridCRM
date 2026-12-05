import type { getParcelMunicipalities, queryParcels } from "@/lib/parcels.functions";
import type { MapBounds } from "@/lib/parcel-map-view";
import type { ParcelQuery } from "@/lib/parcels";
import { LOWELL_PARCEL_TOWN_ID } from "@/lib/parcel-town-snapshot";

export const DEFAULT_TOWN_ID = LOWELL_PARCEL_TOWN_ID;
export const DEFAULT_NEIGHBORHOOD: MapBounds = [-71.311, 42.632, -71.308, 42.635];
// Include room for the initial camera's aspect ratio and a short pan.
export const INITIAL_PARCEL_BOUNDS: MapBounds = [-71.315, 42.63, -71.304, 42.637];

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
          query: { mode: "viewport", bounds: bounds!, category: "all" },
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
    queryFn: ({ signal }: { signal: AbortSignal }) => read({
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
