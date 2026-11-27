import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getInboxCount } from "@/lib/leads.functions";

const REFRESH_INTERVAL = 30_000;

export function useInboxCount(orgId: string | undefined, canView: boolean, poll = false) {
  const fetchCount = useServerFn(getInboxCount);
  return useQuery({
    queryKey: ["inbox-count", orgId],
    queryFn: () => (orgId ? fetchCount({ data: { orgId } }) : { count: 0 }),
    enabled: Boolean(orgId) && canView,
    staleTime: REFRESH_INTERVAL,
    refetchInterval: poll ? REFRESH_INTERVAL : false,
  });
}
