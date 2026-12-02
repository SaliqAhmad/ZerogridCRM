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
  expect(html).toContain(`1 of ${stages.length} completed`);
  expect(html).toContain("1 skipped");
  expect(html).toContain('aria-current="step"');
  expect(html.match(/<li[ >]/g)).toHaveLength(4);
  expect(html).toContain("View all stages");
  expect(html).toContain("Manual J");
  expect(html).not.toContain("Inspections Completed");
  expect(html).toMatch(/role="progressbar"[^>]*aria-valuenow="2"/);
  expect(html).toContain("Only Admins and Super Admins can skip");
});
it("keeps the final stage current until installation completion is confirmed", () => {
  const final = { ...props, currentId: stages.at(-1)!.id };
  const pending = renderToStaticMarkup(createElement(LeadPipelineProgress, final));
  expect(pending).toContain('aria-current="step"');
  expect(pending.match(/<li[ >]/g)).toHaveLength(4);
  expect(pending).toContain("Inspections Completed");
  const complete = renderToStaticMarkup(
    createElement(LeadPipelineProgress, { ...final, installationComplete: true }),
  );
  expect(complete.match(/<li[ >]/g)).toHaveLength(4);
  expect(complete).not.toContain('aria-current="step"');
  expect(complete).toContain("Workflow complete");
  expect(complete).toMatch(new RegExp(`role="progressbar"[^>]*aria-valuenow="${stages.length}"`));
});
it("keeps the configured photo submission stage when it uses a legacy ID", () => {
  const configured = stages.map((stage) =>
    stage.id === "coral_photo_submission" ? { ...stage, id: "stage_legacy_photo" } : stage,
  );
  const resolved = stagesForWorkflow(
    { ...DEFAULT_WORKFLOW_CONFIG, tracks: { general_rebates: configured } },
    "general_rebates",
  );
  expect(
    resolved.filter((stage) => stage.name === "Coral Photo Submission").map((stage) => stage.id),
  ).toEqual(["stage_legacy_photo"]);
});
it("keeps required-stage protection explicit for Admins and Super Admins", () => {
  const html = renderToStaticMarkup(
    createElement(LeadPipelineProgress, { ...props, isAdmin: true }),
  );
  expect(html).toContain("Required milestones cannot be skipped");
});
