import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { filterMapPropertyAssignments } from "@/lib/household-sales.functions";
import type { ParcelFeature } from "@/lib/parcels";
import { MAP_FILTER_LIMIT, type ParcelCrmStage } from "@/lib/parcel-crm-filter";

export function useExplorerCrmFilter(
  orgId: string,
  userId: string,
  sources: ParcelFeature[][],
  owner: string,
  stage: ParcelCrmStage,
) {
  const active = owner !== "all" || stage !== "all";
  const keys = useMemo(
    () =>
      active
        ? [
            ...new Set(
              sources.flatMap((features) =>
                features.flatMap(({ properties }) => (properties.key ? [properties.key] : [])),
              ),
            ),
          ].sort()
        : [],
    [active, sources],
  );
  const read = useServerFn(filterMapPropertyAssignments);
  const query = useQuery<string[]>({
    queryKey: ["property-assignments", orgId, "map-filter", owner, stage, userId, keys],
    enabled: active && keys.length > 0,
    placeholderData: (previous, prior) =>
      keys.length &&
      prior?.queryKey[1] === orgId &&
      prior.queryKey[3] === owner &&
      prior.queryKey[4] === stage &&
      prior.queryKey[5] === userId
        ? previous
        : undefined,
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const matched: string[] = [];
      for (let offset = 0; offset < keys.length; offset += MAP_FILTER_LIMIT) {
        signal.throwIfAborted();
        const batch = keys.slice(offset, offset + MAP_FILTER_LIMIT);
        const result = await read({
          data: { orgId, keys: batch, owner, stage },
          signal,
        });
        matched.push(...result.keys);
      }
      return matched;
    },
  });
  const matches = useMemo(() => new Set(query.data), [query.data]);
  return {
    matches,
    pending: keys.length > 0 && (query.isPending || query.isPlaceholderData),
    fetching: query.isFetching,
    error: query.isError,
    refetch: query.refetch,
  };
}
