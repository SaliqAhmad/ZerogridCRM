import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getAssignmentGeometry, listAssignedMapProperties } from "@/lib/household-sales.functions";
import type { ParcelFeature } from "@/lib/parcels";

export function useAssignedQueue(orgId: string, userId: string, enabled: boolean) {
  const fetchQueue = useServerFn(listAssignedMapProperties);
  const fetchMissing = useServerFn(getAssignmentGeometry);
  const queue = useQuery({
    queryKey: ["property-assignments", orgId, "sales-map-queue", userId],
    queryFn: ({ signal }) =>
      fetchQueue({
        data: {
          orgId,
          owner: "mine",
          stage: "prelead",
          queue: true,
          residentialOnly: true,
          deferGeometry: true,
        },
        signal,
      }),
    enabled,
    retry: false,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  // Keep volatile assignment checks separate from stable public parcel geometry.
  const keys = useMemo(
    () => [...(queue.data?.missingKeys ?? [])].sort(),
    [queue.data?.missingKeys],
  );
  const shapes = useQuery({
    queryKey: ["assignment-geometry", orgId, userId, keys],
    enabled: enabled && keys.length > 0,
    queryFn: async ({ signal }) => {
      const parcels: ParcelFeature[] = [];
      let unavailable = false;
      for (let offset = 0; offset < keys.length; offset += 100) {
        signal.throwIfAborted();
        const result = await fetchMissing({
          data: { orgId, keys: keys.slice(offset, offset + 100) },
          signal,
        });
        parcels.push(...result.parcels);
        unavailable ||= result.unavailable;
      }
      return { parcels, unavailable };
    },
    staleTime: (query) => (query.state.data?.unavailable ? 0 : 5 * 60_000),
    refetchInterval: (query) =>
      query.state.data?.unavailable || query.state.error ? 60_000 : false,
    retry: false,
  });
  const data = useMemo(() => {
    const base = queue.data;
    if (!base || !keys.length) return base;
    const parcels = [...base.parcels, ...(shapes.data?.parcels ?? [])];
    const available = new Set(parcels.map((p) => p.properties.key));
    const records = base.records.flatMap((record) => {
      const parcelKeys = record.parcelKeys.filter((key) => available.has(key));
      return parcelKeys.length ? [{ ...record, parcelKeys }] : [];
    });
    return { ...base, parcels, records };
  }, [queue.data, keys, shapes.data]);
  const locating = keys.length > 0 && shapes.isPending;
  const incomplete = keys.length > 0 && (shapes.isError || !!shapes.data?.unavailable);
  return {
    data: enabled ? data : undefined,
    locating,
    incomplete,
    isFetching: queue.isFetching || shapes.isFetching,
    isPending: queue.isPending || (locating && !data?.records.length),
    isError: queue.isError || (incomplete && !data?.records.length),
    refetch: () => (incomplete && !queue.isError ? shapes.refetch() : queue.refetch()),
  };
}
