import { afterEach, describe, expect, it, vi } from "vitest";
import {
  calculateStageDeadline,
  DEFAULT_WORKFLOW_CONFIG,
  getColorPreset,
  resolveWorkflowConfig,
} from "./workflow";

afterEach(() => vi.useRealTimers());

describe("workflow defaults shared by dashboard and lead details", () => {
  it("restores defaults for missing settings and empty stage/status lists", () => {
    expect(resolveWorkflowConfig()).toEqual(DEFAULT_WORKFLOW_CONFIG);
    expect(resolveWorkflowConfig({ stages: [], leadStatuses: [] })).toEqual(
      DEFAULT_WORKFLOW_CONFIG,
    );
  });
  it("keeps custom stages/statuses and merges partial deadline settings", () => {
    const stages = [{ ...DEFAULT_WORKFLOW_CONFIG.stages[0]!, id: "custom", name: "Custom" }];
    const statuses = [
      { ...DEFAULT_WORKFLOW_CONFIG.leadStatuses[0]!, id: "custom", name: "Custom" },
    ];
    const config = resolveWorkflowConfig({
      stages,
      leadStatuses: statuses,
      deadlines: { warningThresholdDays: 4 },
    });
    expect(config.stages).toEqual(stages);
    expect(config.leadStatuses).toEqual(statuses);
    expect(config.deadlines).toEqual({
      ...DEFAULT_WORKFLOW_CONFIG.deadlines,
      warningThresholdDays: 4,
    });
    expect(DEFAULT_WORKFLOW_CONFIG.deadlines.warningThresholdDays).not.toBe(4);
  });
  it("preserves an explicitly disabled deadline rule", () => {
    const workflowConfig = resolveWorkflowConfig({ deadlines: { enabled: false } });
    expect(
      calculateStageDeadline({
        installationStage: "assessment_booked",
        stageStartedAt: "2020-01-01",
        customDueDate: null,
        workflowConfig,
      }).isOverdue,
    ).toBe(false);
  });
  it("evaluates overdue work with default rules when an older workspace has no deadline settings", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-10T12:00:00Z"));
    const result = calculateStageDeadline({
      installationStage: "assessment_booked",
      stageStartedAt: "2026-10-01T12:00:00Z",
      customDueDate: null,
      workflowConfig: resolveWorkflowConfig({ deadlines: {} }),
    });
    expect(result.isOverdue).toBe(true);
    expect(result.severity).toBe("critical");
  });
  it("handles unknown stages without a runtime error", () => {
    expect(
      calculateStageDeadline({
        installationStage: "removed-stage",
        stageStartedAt: null,
        customDueDate: null,
      }).label,
    ).toBe("Not Started");
  });
  it("uses the neutral color for missing or unknown color presets", () => {
    expect(getColorPreset().id).toBe("slate");
    expect(getColorPreset("unknown").id).toBe("slate");
    expect(getColorPreset("blue").id).toBe("blue");
  });
});
