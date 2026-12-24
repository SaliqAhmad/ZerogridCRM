import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { householdListOptions } from "./household-list-query";
import { listSalesHouseholds } from "./household-sales.functions";

vi.mock("./household-sales.functions", () => ({
  listSalesHouseholds: vi.fn(async () => ({ rows: [], total: 0 })),
}));

it("reuses the authorized startup page only for the same user, workspace and filters", async () => {
  const client = new QueryClient();
  const startup = householdListOptions("org", "user");
  const mounted = householdListOptions("org", "user", 1, "", "", "", undefined);
  await Promise.all([client.prefetchQuery(startup), client.fetchQuery(mounted)]);
  await client.fetchQuery(mounted);
  expect(listSalesHouseholds).toHaveBeenCalledTimes(1);
  for (const options of [
    householdListOptions("org", "other"),
    householdListOptions("other", "user"),
    householdListOptions("org", "user", 2),
    householdListOptions("org", "user", 1, "Main"),
    householdListOptions("org", "user", 1, "", "unassigned"),
    householdListOptions("org", "user", 1, "", "", "converted"),
    householdListOptions("org", "user", 1, "", "", "", "record"),
    householdListOptions("org", "user", 1, "", "", "", undefined, "newest"),
  ]) {
    expect(client.getQueryData(options.queryKey)).toBeUndefined();
  }
  client.clear();
});
