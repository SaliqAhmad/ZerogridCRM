import { afterEach, describe, expect, it, vi } from "vitest";
import { dashboardDay } from "./dashboard-date";
import {
  calculateStageDeadline,
  DEFAULT_WORKFLOW_CONFIG,
  getColorPreset,
  resolveWorkflowConfig,
  stagesForWorkflow,
  workflowTransitionError,
  workflowCompletionStages,
  workflowOptions,
  configuredWorkflow,
  proposalStageError,
} from "./workflow";

afterEach(() => vi.useRealTimers());

it.each([
  ["2026-11-23T04:59:59Z", "2026-11-22"],
  ["2026-11-23T05:00:00Z", "2026-11-23"],
  ["2026-07-15T03:59:59Z", "2026-07-14"],
  ["2026-07-15T04:00:00Z", "2026-07-15"],
])("maps %s to the Boston calendar date", (instant, date) => {
  expect(dashboardDay(new Date(instant))).toBe(date);
});

it("classifies dashboard workflow deadlines by calendar day around Boston midnight", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-23T04:59:59Z"));
  const input = {
    installationStage: "assessment_booked",
    stageStartedAt: "2026-11-20",
    customDueDate: "2026-11-23",
  };
  expect(calculateStageDeadline({ ...input, calendarDay: dashboardDay() }).daysRemaining).toBe(1);

  vi.setSystemTime(new Date("2026-11-23T05:00:00Z"));
  expect(calculateStageDeadline({ ...input, calendarDay: dashboardDay() }).daysRemaining).toBe(0);
});

it("requires evidence for crossed checkpoints and separately for final completion", () => {
  const general = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates");
  const turnkey = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "turnkey");
  expect(
    workflowCompletionStages(general, "permits", "scheduling", false).map((s) => s.id),
  ).toEqual(["permits", "material_order"]);
  expect(
    workflowCompletionStages(general, "inspection_completed", "inspection_completed", true).map(
      (s) => s.id,
    ),
  ).toEqual(["inspection_completed"]);
  expect(workflowCompletionStages(turnkey, "funding_release", "funding_release", false)).toEqual(
    [],
  );
  expect(
    workflowCompletionStages(turnkey, "funding_release", "funding_release", true).map((s) => s.id),
  ).toEqual(["funding_release"]);
});

it("permits proposal creation only in an assigned workflow's proposal stage", () => {
  expect(proposalStageError(DEFAULT_WORKFLOW_CONFIG)).toContain("Assign a workflow");
  for (const workflow_type of ["general_rebates", "turnkey"] as const) {
    expect(
      proposalStageError(DEFAULT_WORKFLOW_CONFIG, {
        workflow_type,
        installation_stage: "manual_j",
      }),
    ).toContain("Create a Proposal");
    expect(
      proposalStageError(DEFAULT_WORKFLOW_CONFIG, {
        workflow_type,
        installation_stage: "proposal",
      }),
    ).toBeNull();
    expect(
      proposalStageError(DEFAULT_WORKFLOW_CONFIG, {
        workflow_type,
        installation_stage: "contract",
      }),
    ).toBeTruthy();
  }
});

it("lists custom workflows and uses the proposal role rather than a stage's display name", () => {
  const config = resolveWorkflowConfig({
    workflowNames: { custom_service: "Service installation" },
    tracks: {
      custom_service: [
        {
          id: "design_quote",
          name: "Design and price",
          description: "",
          color: "",
          order: 0,
          defaultDurationDays: 2,
          proposalStage: true,
        },
      ],
    },
  });
  expect(workflowOptions(config).map((o) => o.name)).toEqual([
    "General Rebates",
    "Turnkey",
    "Service installation",
  ]);
  expect(configuredWorkflow(config, "custom_service")).toBe(true);
  expect(configuredWorkflow(config, "custom_missing")).toBe(false);
  expect(
    proposalStageError(config, {
      workflow_type: "custom_service",
      installation_stage: "design_quote",
    }),
  ).toBeNull();
  expect(
    proposalStageError(config, { workflow_type: "custom_missing", installation_stage: "proposal" }),
  ).toContain("Assign");
});

it("keeps converted workflows independent from each other and the legacy workflow", () => {
  const general = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates");
  const turnkey = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "turnkey");
  expect(general.map((stage) => stage.id)).toContain("coral_rebates");
  expect(turnkey.map((stage) => stage.id)).toContain("funding_release");
  expect(turnkey.map((stage) => stage.id)).not.toContain("coral_rebates");
  const configured = resolveWorkflowConfig({
    tracks: { general_rebates: general.slice(0, 2).reverse() },
  });
  expect(stagesForWorkflow(configured, "general_rebates").map((stage) => stage.id)).toEqual([
    "manual_j",
    "assessment",
  ]);
  expect(stagesForWorkflow(configured, "general_rebates")[1]?.isTerminal).toBe(true);
  expect(stagesForWorkflow(configured, "turnkey")).toEqual(turnkey);
  expect(stagesForWorkflow(configured)).toEqual(DEFAULT_WORKFLOW_CONFIG.stages);
});

it("limits optional skips to admins and enforces required and restricted stages", () => {
  const general = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates");
  const turnkey = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "turnkey");
  expect(workflowTransitionError(general, "assessment", "proposal", false)).toContain(
    "Only Admins",
  );
  expect(workflowTransitionError(general, "assessment", "proposal", true)).toBeNull();
  expect(workflowTransitionError(general, "proposal", "assessment", false)).toContain(
    "Only Admins",
  );
  expect(workflowTransitionError(turnkey, "assessment", "proposal", true)).toBeTruthy();
  expect(workflowTransitionError(turnkey, "manual_j", "proposal", false)).toBeNull();
  expect(workflowTransitionError(general, "permits", "scheduling", false)).toBeTruthy();
  expect(workflowTransitionError(general, "scheduling", "permits", false)).toBeTruthy();
  expect(workflowTransitionError(turnkey, "permits", "scheduling", true)).toBeNull();
});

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

it("moves proposal authority to the configured stage independently for each workflow", () => {
  const general = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates");
  const config = resolveWorkflowConfig({
    tracks: {
      general_rebates: general.map((stage) => ({
        ...stage,
        proposalStage: stage.id === "coral_rebates",
      })),
    },
  });
  expect(
    proposalStageError(config, {
      workflow_type: "general_rebates",
      installation_stage: "proposal",
    }),
  ).toContain("Coral Instant Rebates");
  expect(
    proposalStageError(config, {
      workflow_type: "general_rebates",
      installation_stage: "coral_rebates",
    }),
  ).toBeNull();
  expect(
    proposalStageError(config, { workflow_type: "turnkey", installation_stage: "proposal" }),
  ).toBeNull();
  const renamed = {
    ...config,
    tracks: {
      ...config.tracks,
      general_rebates: config
        .tracks!.general_rebates!.map((stage) => ({ ...stage, name: "Renamed " + stage.name }))
        .reverse(),
    },
  };
  expect(
    proposalStageError(renamed, {
      workflow_type: "general_rebates",
      installation_stage: "coral_rebates",
    }),
  ).toBeNull();
});
it("retains legacy stage-ID fallback only until an explicit proposal role is configured", () => {
  const stages = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates");
  const legacy = resolveWorkflowConfig({
    tracks: { general_rebates: stages.map(({ proposalStage: _role, ...stage }) => stage) },
  });
  expect(
    proposalStageError(legacy, {
      workflow_type: "general_rebates",
      installation_stage: "proposal",
    }),
  ).toBeNull();
  const disabled = resolveWorkflowConfig({
    tracks: { general_rebates: stages.map((stage) => ({ ...stage, proposalStage: false })) },
  });
  expect(
    proposalStageError(disabled, {
      workflow_type: "general_rebates",
      installation_stage: "proposal",
    }),
  ).toContain("Configure a proposal");
});
