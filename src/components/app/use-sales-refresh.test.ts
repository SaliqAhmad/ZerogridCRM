import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { useRefreshSales } from "./use-sales-refresh";

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: vi.fn(),
}));

it("invalidates sales data only for the changed organization and lead", () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  vi.mocked(useQueryClient).mockReturnValue(client);
  const affected = [
    ["sales-households", "org-a", "user", 2],
    ["dashboard", "org-a"],
    ["street-assignment", "org-a", { town: "Lowell" }],
    ["lead", "org-a", "lead-1"],
    ["tasks", "org-a"],
    ["task-count", "org-a"],
  ];
  const unaffected = [
    ["sales-households", "org-b", "user", 2],
    ["dashboard", "org-b"],
    ["street-assignment", "org-b", { town: "Lowell" }],
    ["lead", "org-a", "lead-2"],
    ["tasks", "org-b"],
    ["customers", "org-a"],
  ];
  for (const key of [...affected, ...unaffected]) client.setQueryData(key, []);

  useRefreshSales()("org-a", "lead-1");

  for (const key of affected) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of unaffected) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
});
