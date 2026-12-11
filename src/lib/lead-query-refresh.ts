import type { QueryClient } from "@tanstack/react-query";

const leadLists = new Set([
  "leads",
  "dashboard",
  "workspace-search",
  "task-targets",
  "property-link-leads",
]);
const intakeLists = new Set([
  "inbox-count",
  "inbox-leads",
  "sales-households",
  "sales-performance",
]);
const inquiryLists = new Set([
  "property-assignments",
  "parcel-list-summary",
  "property-evaluations",
  "property-evaluation",
  "evaluation-actions",
]);
const leadDetails = new Set([
  "lead",
  "lead-tasks",
  "lead-conversion-preview",
  "lead-proposal-context",
]);

export function refreshLeadQueries(
  client: QueryClient,
  orgId: string,
  change: { kind: "create" | "import" } | { kind: "inquiry"; leadId: string },
) {
  return client.invalidateQueries({
    predicate: ({ queryKey: [query, workspace, target, page] }) => {
      if (workspace !== orgId || typeof query !== "string") return false;
      if (query === "workspace-notifications") return typeof page === "number";
      if (leadLists.has(query)) return true;
      if (change.kind === "create") return false;
      if (intakeLists.has(query)) return true;
      if (change.kind === "inquiry") {
        return inquiryLists.has(query) || (target === change.leadId && leadDetails.has(query));
      }
      return query === "customers" || (query === "property-assignments" && target === "navigation");
    },
  });
}
