import { retryHouseholdRead } from "./auth-availability";
import type { OutreachStatus } from "./household-sales";
import { listSalesHouseholds } from "./household-sales.functions";
import type { HouseholdListOrder } from "./household-street-order";

export function householdListOptions(
  orgId: string,
  userId: string,
  page = 1,
  search = "",
  owner = "",
  status: OutreachStatus | "converted" | "" = "",
  record?: string,
  order: HouseholdListOrder = "street",
) {
  return {
    queryKey: ["sales-households", orgId, userId, page, search, owner, status, record, order],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listSalesHouseholds({
        signal,
        data: {
          orgId,
          page,
          order,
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
