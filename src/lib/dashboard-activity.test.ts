import { expect, it } from "vitest";
import { dashboardActivityLead } from "./dashboard-activity";

it("only permits links to existing non-archived leads", () => {
  expect(dashboardActivityLead({ name: "Jane", deleted_at: null }, "lead-1")).toEqual({
    leadName: "Jane",
    lead_id: "lead-1",
  });
  expect(dashboardActivityLead({ name: "Jane", deleted_at: "2026-10-21" }, "lead-1")).toEqual({
    leadName: "Deleted lead",
    lead_id: null,
  });
  expect(dashboardActivityLead(null, "lead-1")).toEqual({
    leadName: "Deleted lead",
    lead_id: null,
  });
});
