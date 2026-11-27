import { useCallback, useEffect, useMemo } from "react";
import { useQueries, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { queryParcels } from "@/lib/parcels.functions";
import { parcelPilotCells } from "@/lib/parcel-town-snapshot";
import {
  boundsSchema,
  parcelBounds,
  type ParcelCategory,
  type ParcelFeature,
  type ParcelResult,
} from "@/lib/parcels";
import type { MapBounds } from "@/lib/parcel-map-view";

const density = 200;
const blockSize = 1 / density;

export function useParcelBlocks({
  orgId,
  townId,
  version,
  bounds,
  townBounds,
  category,
  fullAssessments,
}: {
  orgId: string;
  townId: number | null;
  version: string | undefined;
  bounds: MapBounds | null;
  townBounds: MapBounds | null;
  category: ParcelCategory;
  fullAssessments: boolean;
}) {
  const client = useQueryClient();
  const fetchParcels = useServerFn(queryParcels);
  const visibleKey = bounds ? parcelPilotCells(bounds, density).join(",") : "";
  const nearbyKey = bounds
    ? parcelPilotCells(
        [
          bounds[0] - blockSize,
          bounds[1] - blockSize,
          bounds[2] + blockSize,
          bounds[3] + blockSize,
        ],
        density,
      ).join(",")
    : "";
  const queries = useMemo(() => {
    if (!townId || !version || !visibleKey || !townBounds) return [];
    const visible = new Set(visibleKey.split(","));
    // Large views keep the existing single viewport request and its transfer limit.
    if (visible.size > 36) return [];
    return [...visible, ...nearbyKey.split(",").filter((cell) => !visible.has(cell))].flatMap(
      (cell) => {
        const [column, row] = cell.split("-").map(Number);
        const west = column! / density - 74;
        const south = row! / density + 40;
        const clipped = boundsSchema.safeParse([
          Math.max(west, townBounds[0]),
          Math.max(south, townBounds[1]),
          Math.min(west + blockSize, townBounds[2]),
          Math.min(south + blockSize, townBounds[3]),
        ]);
        if (!clipped.success) return [];
        return [
          {
            queryKey: ["parcel-map-block", orgId, townId, version, cell, category, fullAssessments],
            queryFn: ({ signal }: { signal: AbortSignal }) =>
              fetchParcels({
                data: {
                  orgId,
                  townId,
                  snapshotVersion: version,
                  query: { mode: "viewport", bounds: clipped.data, category },
                  fullAssessments,
                },
                signal,
              }),
            enabled: visible.has(cell),
            staleTime: Infinity,
            gcTime: 5 * 60_000,
            retry: false as const,
          },
        ];
      },
    );
  }, [
    orgId,
    townId,
    version,
    visibleKey,
    nearbyKey,
    townBounds,
    category,
    fullAssessments,
    fetchParcels,
  ]);
  const combine = useCallback(
    (results: UseQueryResult<ParcelResult>[]) => {
      const visible = results.filter((_, index) => queries[index]?.enabled);
      const visibleData = visible.flatMap((result) => (result.data ? [result.data] : []));
      const properties = new Map<number, ParcelFeature>();
      for (const result of results) {
        for (const feature of result.data?.collection.features ?? []) {
          properties.set(feature.properties.objectId, feature);
        }
      }
      const failed = visible.some((result) => result.isError);
      const loading = visible.some((result) => result.isFetching || result.isPending);
      const data: ParcelResult | undefined = visibleData[0] && {
        retrievedAt: visibleData[0].retrievedAt,
        truncated: visibleData.some((result) => result.truncated),
        collection: {
          type: "FeatureCollection",
          features: [...properties.values()].filter((feature) => {
            if (!bounds) return false;
            const [west, south, east, north] = parcelBounds(feature);
            return (
              west <= bounds[2] && east >= bounds[0] && south <= bounds[3] && north >= bounds[1]
            );
          }),
        },
      };
      return {
        data,
        mapFeatures: [...properties.values()],
        isPending: !data && loading,
        isFetching: loading,
        isError: !data && failed,
        isSuccess: Boolean(data),
        failed,
        error: visible.find((result) => result.error)?.error ?? null,
        refetch: () =>
          Promise.all(visible.filter((result) => result.isError).map((result) => result.refetch())),
      };
    },
    [queries, bounds],
  );
  const result = useQueries({ queries, combine });

  useEffect(() => {
    if (result.isFetching || result.failed || !result.isSuccess) return;
    let cancelled = false;
    const warmNearby = async () => {
      const nearby = queries.filter((query) => !query.enabled);
      for (let index = 0; index < nearby.length && !cancelled; index += 2) {
        await Promise.all(
          nearby.slice(index, index + 2).map((query) => client.prefetchQuery(query)),
        );
      }
    };
    void warmNearby();
    return () => {
      cancelled = true;
    };
  }, [client, queries, result.failed, result.isFetching, result.isSuccess]);

  return { ...result, active: queries.some((query) => query.enabled) };
}
