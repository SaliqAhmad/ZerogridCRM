import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LeadPipelineProgress } from "./lead-pipeline-progress";
import { DEFAULT_WORKFLOW_CONFIG, stagesForWorkflow } from "@/lib/workflow";

const stages = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates");
const props = {
  stages,
  currentId: "proposal",
  history: [
    {
      stageId: "assessment",
      stageName: "Assessment",
      enteredAt: "2026-11-01",
      completedAt: "2026-11-02",
    },
  ],
  canEdit: true,
  isAdmin: false,
  onSelect: () => {},
};
it("shows skipped milestones separately from completed work and exposes accessible stage progress", () => {
  const html = renderToStaticMarkup(createElement(LeadPipelineProgress, props));
  expect(html).toContain("1 completed");
  expect(html).toContain("1 skipped");
  expect(html).toContain('role="progressbar"');
  expect(html).toContain('aria-current="step"');
  expect(html).toContain("overflow-x-auto");
  expect(html).not.toContain("xl:grid-cols-3");
  expect(html).toContain("Only Admins and Super Admins can skip");
});
it("keeps required-stage protection explicit for Admins and Super Admins", () => {
  const html = renderToStaticMarkup(
    createElement(LeadPipelineProgress, { ...props, isAdmin: true }),
  );
  expect(html).toContain("Required milestones cannot be skipped");
});
