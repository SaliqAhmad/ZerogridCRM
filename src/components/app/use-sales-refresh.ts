import { useQueryClient } from "@tanstack/react-query";
export function useRefreshSales() {
  const client = useQueryClient();
  return (orgId: string, leadId?: string) => {
    void client.invalidateQueries({
      predicate: (q) =>
        q.queryKey[1] === orgId &&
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
          "parcel-list-summary",
          "street-assignment",
          "property-evaluation",
          "evaluation-actions",
          "property-evaluations",
          "household-estimates",
        ].includes(String(q.queryKey[0])),
    });
    if (leadId) {
      void client.invalidateQueries({ queryKey: ["household-outreach", orgId, leadId] });
      void client.invalidateQueries({ queryKey: ["lead", orgId, leadId] });
      void client.invalidateQueries({ queryKey: ["tasks", orgId] });
      void client.invalidateQueries({ queryKey: ["task-count", orgId] });
    }
  };
}
