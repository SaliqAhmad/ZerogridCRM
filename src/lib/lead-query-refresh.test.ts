import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { refreshLeadQueries } from "./lead-query-refresh";

it.each(["create", "import", "inquiry"] as const)(
  "refreshes the affected caches for %s in the initiating workspace",
  async (change) => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const affected = [
      ["leads", "org-a", 1],
      ["dashboard", "org-a", "calendar"],
      ["workspace-search", "org-a", "smith"],
      ["task-targets", "org-a", "user"],
      ["workspace-notifications", "org-a", "user", 1, false],
    ];
    const unaffected = [
      ["session-summary"],
      ["tasks", "org-a", "mine"],
      ["members", "org-a", "assignable"],
      ["workspace-notifications", "org-a", "user", "support-unread"],
      ["leads", "org-b", 1],
      ["inbox-leads", "org-b", "pending"],
      ["lead", "org-a", "another-lead"],
    ];
    const intake = [
      ["inbox-leads", "org-a", "pending"],
      ["inbox-count", "org-a"],
    ];
    (change === "create" ? unaffected : affected).push(...intake);
    (change === "import" ? affected : unaffected).push(["customers", "org-a", 1]);
    (change === "inquiry" ? affected : unaffected).push(["lead", "org-a", "lead-1", "user"]);
    for (const key of [...affected, ...unaffected]) client.setQueryData(key, []);

    await refreshLeadQueries(
      client,
      "org-a",
      change === "inquiry" ? { kind: change, leadId: "lead-1" } : { kind: change },
    );

    for (const key of affected) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    for (const key of unaffected) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  },
);
