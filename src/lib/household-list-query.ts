import { retryHouseholdRead } from "./auth-availability";
import type { OutreachStatus } from "./household-sales";
import { listSalesHouseholds } from "./household-sales.functions";

export function householdListOptions(
  orgId: string,
  userId: string,
  page = 1,
  search = "",
  owner = "",
  status: OutreachStatus | "converted" | "" = "",
  record?: string,
) {
  return {
    queryKey: ["sales-households", orgId, userId, page, search, owner, status, record],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listSalesHouseholds({
        signal,
        data: {
          orgId,
          page,
          search,
          ...(owner ? { owner } : {}),
          ...(status ? { status } : {}),
          ...(record ? { record } : {}),
        },
      }),
    staleTime: 30_000,
    retry: retryHouseholdRead,
  };
}
