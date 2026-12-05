import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DashboardOverviewMetrics } from "./dashboard-overview-metrics";

const totals = {
  leads: 3,
  won: 0,
  lost: 0,
  open: 3,
  pipelineValue: null,
  wonValue: null,
  avgDealValue: null,
  winRate: 0,
  newLast30: 3,
};

it("shows operational counts without inaccessible financial cards or Restricted placeholders", () => {
  const html = renderToStaticMarkup(createElement(DashboardOverviewMetrics, { totals }));
  expect(html).not.toContain("Restricted");
  expect(html).not.toContain("Pipeline value");
  expect(html).not.toContain("Won value");
  expect(html).not.toContain("Avg deal size");
  expect(html).toContain("Total leads");
  expect(html).toContain("3 open leads");
  expect(html).toContain("0 lost leads");
  expect(html).toContain("Win rate");
});
it("keeps real financial metrics visible to Super Admin, including zero totals", () => {
  const html = renderToStaticMarkup(
    createElement(DashboardOverviewMetrics, {
      totals: { ...totals, pipelineValue: 22000, wonValue: 0, avgDealValue: 0 },
    }),
  );
  expect(html).toContain("Pipeline value");
  expect(html).toContain("$22,000");
  expect(html).toContain("Won value");
  expect(html).toContain("Avg deal size");
  expect(html).toContain("$0");
  expect(html).not.toContain("Restricted");
});

it("displays each pipeline count once alongside the commercial metrics", () => {
  const html = renderToStaticMarkup(
    createElement(DashboardOverviewMetrics, {
      totals: {
        ...totals,
        won: 2,
        lost: 1,
        pipelineValue: 22000,
        wonValue: 15000,
        avgDealValue: 7500,
      },
    }),
  );
  expect(html.match(/3 open leads/g)).toHaveLength(1);
  expect(html.match(/2 won deals/g)).toHaveLength(1);
  expect(html.match(/3 new in the last 30 days/g)).toHaveLength(1);
  expect(html).not.toMatch(/>Open leads<|>Won deals<|>New last 30 days</);
});
