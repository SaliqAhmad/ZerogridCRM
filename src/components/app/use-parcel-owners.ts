import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getParcelOwners } from "@/lib/household-sales.functions";

export function useParcelOwners(orgId: string, userId: string, keys: string[]) {
  const read = useServerFn(getParcelOwners);
  const unique = [...new Set(keys)].sort();
  return useQuery({
    queryKey: ["parcel-owners", orgId, userId, unique],
    enabled: unique.length > 0,
    queryFn: ({ signal }) => read({ data: { orgId, keys: unique }, signal }),
    staleTime: 5 * 60_000,
    retry: false,
  }).data;
}
