import { useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  getCompactMunicipalities,
  getNearbyParcels,
  getParcelMunicipalities,
} from "@/lib/parcels.functions";
import { getTownHouseholdStatuses, getTownMapMatches } from "@/lib/household-sales.functions";
import { backgroundQueue, indexTowns, visibleTowns, withinTown } from "@/lib/visible-towns";
import { boundsSchema, type MunicipalityFeature } from "@/lib/parcels";
import type { MapBounds } from "@/lib/parcel-map-view";
import { nearbyParcelOptions } from "./startup";

type Town = ReturnType<typeof visibleTowns>[number];
const none: Town[] = [];
const MAX_VISIBLE = 16;

export function useViewportTowns(
  orgId: string,
  userId: string,
  viewport: MapBounds | null,
  town?: MunicipalityFeature,
) {
  // Interior pans and the default neighborhood need no statewide download.
  const bounds = useMemo(
    () => (viewport && town && !withinTown(town, viewport) ? viewport : null),
    [viewport, town],
  );
  const [schedule] = useState(() => backgroundQueue());
  const read = useServerFn(getParcelMunicipalities);
  const compact = useServerFn(getCompactMunicipalities);
  const directory = useQuery({
    queryKey: ["parcel-municipalities", orgId, userId],
    queryFn: async ({ signal }) => {
      if (typeof DecompressionStream === "undefined") return read({ data: { orgId }, signal });
      const encoded = await compact({ data: { orgId }, signal });
      const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      return (await new Response(stream).json()) as MunicipalityFeature[];
    },
    enabled: !!bounds,
    staleTime: 24 * 60 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
    select: indexTowns,
  });
  const visible = useMemo(
    () => (bounds && directory.data ? visibleTowns(directory.data, bounds) : none),
    [bounds, directory.data],
  );
  return {
    primary: visible[0],
    others: useMemo(() => visible.slice(1, MAX_VISIBLE), [visible]),
    limited: visible.length > MAX_VISIBLE,
    pending: !!bounds && directory.isPending,
    failed: !!bounds && directory.isError,
    retry: directory.refetch,
    schedule,
  };
}

type Filters = {
  orgId: string;
  owner: string;
  stage: import("@/lib/parcel-crm-filter").ParcelCrmStage;
  category: import("@/lib/parcels").ParcelCategory;
  fuels: import("@/lib/parcel-fuel").ParcelFuel[];
  colorByFuel: boolean;
};

export function useBorderParcels(
  orgId: string,
  userId: string,
  towns: Town[],
  enabled: boolean,
  schedule: ReturnType<typeof backgroundQueue>,
) {
  const read = useServerFn(getNearbyParcels);

  return useQueries({
    queries: enabled
      ? towns.flatMap(({ area, id }) => {
          const parsed = boundsSchema.safeParse(area);
          if (!parsed.success) return [];
          // Quantize only the extra detail reads so short pans reuse the same cache key.
          const grid = 0.002;
          const padded = boundsSchema.safeParse(
            parsed.data.map((v, i) => (i < 2 ? Math.floor(v / grid) : Math.ceil(v / grid)) * grid),
          );
          const options = nearbyParcelOptions(
            read,
            orgId,
            id,
            padded.success ? padded.data : parsed.data,
            userId,
          );
          return [
            {
              ...options,
              gcTime: 120_000,
              queryFn: ({ signal }: { signal: AbortSignal }) =>
                schedule(signal, () => options.queryFn({ signal })),
            },
          ];
        })
      : [],
    combine: (results) => ({
      features: results.flatMap((r) => r.data?.collection.features ?? []),
      pending: results.some((r) => r.isPending),
      incomplete: results.some((r) => r.isError || r.data?.truncated),
      failed: results.some((r) => r.isError),
      retrying: results.some((r) => r.isFetching),
      retry: () => Promise.all(results.filter((r) => r.isError).map((r) => r.refetch())),
    }),
  });
}

export function useBorderMarkers(
  towns: Town[],
  filters: Filters,
  userId: string,
  wide: boolean,
  fuelMode: boolean,
  schedule: ReturnType<typeof backgroundQueue>,
) {
  const read = useServerFn(getTownHouseholdStatuses);
  const fuels = useServerFn(getTownMapMatches);

  const { orgId, owner, stage, category } = filters;
  return useQueries({
    queries: towns.map(({ id, area }) => {
      const data = {
        orgId,
        compactOnly: true,
        townId: id,
        owner,
        stage,
        category,
        includeMatches: wide,
        showRestricted: false,
        ...(wide ? { bounds: area } : {}),
      };
      const fuelData = { ...filters, compactOnly: true, townId: id, bounds: area };
      return {
        queryKey: [
          "property-assignments",
          orgId,
          fuelMode ? "town-map" : "outreach-map",
          "border",
          fuelMode ? fuelData : data,
          userId,
        ],
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          schedule(signal, async () => {
            if (fuelMode)
              return { matches: await fuels({ data: fuelData, signal }), outreach: null };
            const outreach = await read({ data, signal });
            return { matches: outreach.matches, outreach };
          }),
        enabled: !fuelMode || wide,
        retry: false as const,
        staleTime: 30_000,
        gcTime: 90_000,
        refetchOnWindowFocus: false,
      };
    }),
    combine: (results) => ({
      // A refresh does not make cached markers unavailable.
      pending: results.some((r) => r.isFetching && !r.data),
      incomplete: results.some((r) => r.isError || (wide && !r.data?.matches?.complete)),
      failed: results.some((r) => r.isError),
      retrying: results.some((r) => r.isFetching && r.isError),
      retry: () => Promise.all(results.filter((r) => r.isError).map((r) => r.refetch())),
      matches: results.flatMap((r) => r.data?.matches ?? []),
      outreach: results.flatMap((r) => r.data?.outreach ?? []),
    }),
  });
}
