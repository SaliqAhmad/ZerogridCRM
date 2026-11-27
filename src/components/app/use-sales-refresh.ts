import { useQueryClient } from "@tanstack/react-query";
export function useRefreshSales() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({
      predicate: (q) =>
        [
          "sales-households",
          "sales-performance",
          "leads",
          "inbox-count",
          "inbox-leads",
          "property-prospects",
          "dashboard",
          "workspace-notifications",
          "property-assignments",
          "property-evaluation",
          "evaluation-actions",
          "property-evaluations",
          "household-estimates",
        ].includes(String(q.queryKey[0])),
    });
  };
}
