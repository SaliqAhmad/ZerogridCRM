import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, expect, it, vi } from "vitest";
import {
  updateLeadWorkflow,
  resetDemoLeadStage,
  getLeadWorkflow,
  saveOrgWorkflowConfig,
  saveLeadInstallationAssignment,
} from "./workflow.server";
import {
  DEFAULT_WORKFLOW_CONFIG,
  stagesForWorkflow,
  type OrgWorkflowConfig,
  type WorkflowType,
} from "./workflow";
import type { LeadWorkflowRecord } from "./workflow.server";

afterEach(() => vi.unstubAllEnvs());

function client(
  current?: LeadWorkflowRecord,
  config?: OrgWorkflowConfig,
  proposals: Record<string, unknown> = {},
) {
  const theme = {
    workflow_config: config,
    primary: "#123456",
    lead_workflows: current ? { lead: current } : {},
    proposals,
  };
  const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { theme }, error: null }),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: "org", theme }, error: null }),
  };
  return { admin: { from: vi.fn(() => query), rpc } as unknown as SupabaseClient, rpc };
}

const at = "2026-12-02T12:00:00.000Z";
const fromStage = (
  stageId: string,
  workflow_type: WorkflowType = "turnkey",
): LeadWorkflowRecord => ({
  workflow_type,
  installation_stage: stageId,
  stage_updated_at: at,
  stage_due_date: null,
  stage_history: [{ stageId, stageName: stageId, enteredAt: at }],
});

it("completes proposal creation from a saved lead proposal and protects the admin skip", async () => {
  const prior = fromStage("proposal");
  const missing = client(prior);
  const completion = { stageId: "proposal", stageUpdatedAt: at, fields: {} };
  const options = { orgId: "org", leadId: "lead", canManageRestricted: false };
  await expect(
    updateLeadWorkflow({ ...options, admin: missing.admin, stageCompletion: completion }),
  ).rejects.toThrow("Save a proposal");
  await expect(
    updateLeadWorkflow({
      ...options,
      admin: missing.admin,
      stageCompletion: { ...completion, skip: true },
    }),
  ).rejects.toThrow("Only admins");
  const skipped = await updateLeadWorkflow({
    ...options,
    canManageRestricted: true,
    admin: missing.admin,
    stageCompletion: { ...completion, skip: true },
  });
  expect(skipped.stage_history[0]).not.toHaveProperty("completedAt");
  const { admin } = client(prior, undefined, {
    proposal: { id: "p1", leadId: "lead", number: "ZG-1", createdAt: at },
  });
  const projected = await getLeadWorkflow(admin, "org", "lead", { withProposalCompletion: true });
  expect(projected.installation_stage).toBe("proposal");
  expect(projected.stage_history[0]?.completedAt).toBe(at);
  const result = await updateLeadWorkflow({ ...options, admin, stageCompletion: completion });
  expect(result.installation_stage).toBe("disclosure");
  expect(result.stage_evidence?.["proposal"]?.proposalId).toBe("p1");
});

it("validates Scheduling and saves its installer and date together", async () => {
  const { admin, rpc } = client(fromStage("scheduling"));
  const params = { admin, orgId: "org", leadId: "lead", canManageRestricted: true };
  const completion = {
    stageId: "scheduling",
    stageUpdatedAt: at,
    fields: { installer: "Test Installer" },
  };
  await expect(updateLeadWorkflow({ ...params, stageCompletion: completion })).rejects.toThrow(
    "installation date",
  );
  expect(rpc).not.toHaveBeenCalled();
  const result = await updateLeadWorkflow({
    ...params,
    stageCompletion: { ...completion, fields: { ...completion.fields, date: "2026-12-09" } },
  });
  expect(result.installer?.name).toBe("Test Installer");
  expect(result.stage_evidence?.["scheduling"]?.details).toEqual({
    installer: "Test Installer",
    date: "2026-12-09",
  });
  expect(result.installation_stage).toBe("install_commission");
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("continues from HPC handoff directly to funding", async () => {
  const { admin } = client(fromStage("send_to_hpc"));
  const result = await updateLeadWorkflow({
    admin,
    orgId: "org",
    leadId: "lead",
    leadStatus: "won",
    canManageRestricted: false,
    stageCompletion: { stageId: "send_to_hpc", stageUpdatedAt: at, fields: { date: "2026-12-02" } },
  });
  expect(result.installation_stage).toBe("funding");
  expect(result.stage_history.map((stage) => stage.stageId)).toEqual(["send_to_hpc", "funding"]);
});

it("resets only the configured demo lead and preserves earlier completed stages", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("INSTALLATION_TEST_LEAD_ID", "lead");
  vi.stubEnv("MANUAL_J_DRIVE_AUTOMATION_ENABLED", "false");
  const at = "2026-12-02T12:00:00.000Z";
  const assessment = {
    stageId: "assessment",
    stageName: "Assessment",
    enteredAt: at,
    completedAt: at,
  };
  const prior: LeadWorkflowRecord = {
    workflow_type: "turnkey",
    installation_stage: "proposal",
    stage_updated_at: at,
    stage_due_date: "2026-12-03",
    stage_history: [
      assessment,
      { stageId: "manual_j", stageName: "Manual J", enteredAt: at, completedAt: at },
      { stageId: "proposal", stageName: "Create a Proposal", enteredAt: at },
    ],
    stage_evidence: {
      assessment: { reference: "2026-12-02", recordedAt: at },
      manual_j: { reference: "Alisha manual-j-report.pdf", recordedAt: at },
    },
  };
  const { admin, rpc } = client(prior);
  await expect(resetDemoLeadStage(admin, "org", "another", "manual_j", at)).rejects.toThrow(
    "configured demo lead",
  );
  await expect(resetDemoLeadStage(admin, "org", "lead", "manual_j", "stale")).rejects.toThrow(
    "workflow changed",
  );
  expect(rpc).not.toHaveBeenCalled();
  await resetDemoLeadStage(admin, "org", "lead", "manual_j", at);
  expect(rpc).toHaveBeenCalledExactlyOnceWith(
    "patch_workspace_workflow",
    expect.objectContaining({
      p_expected: prior,
      p_next: expect.objectContaining({
        installation_stage: "manual_j",
        stage_due_date: null,
        stage_evidence: { assessment: prior.stage_evidence?.["assessment"] },
        stage_history: [
          assessment,
          {
            stageId: "manual_j",
            stageName: "Manual J",
            enteredAt: expect.any(String),
            notes: "Reset for testing",
            resetForTesting: true,
          },
        ],
      }),
    }),
  );
});

it("requires a fresh proposal after resetting the test workflow", async () => {
  const prior = fromStage("proposal");
  prior.stage_history[0]!.resetForTesting = true;
  const old = { id: "old", leadId: "lead", createdAt: "2026-12-01T12:00:00.000Z" };
  const { admin } = client(prior, undefined, { old });
  const reopened = await getLeadWorkflow(admin, "org", "lead", { withProposalCompletion: true });
  expect(reopened.stage_history[0]).not.toHaveProperty("completedAt");
  const newer = client(prior, undefined, {
    old,
    next: { id: "next", leadId: "lead", createdAt: "2026-12-03T12:00:00.000Z" },
  });
  const projected = await getLeadWorkflow(newer.admin, "org", "lead", {
    withProposalCompletion: true,
  });
  expect(projected.stage_evidence?.["proposal"]?.proposalId).toBe("next");
});
it("rejects non-admin step skipping before issuing any database mutation", async () => {
  const { admin, rpc } = client({
    workflow_type: "general_rebates",
    installation_stage: "assessment",
    stage_updated_at: "2026-11-01",
    stage_due_date: null,
    stage_history: [],
  });
  await expect(
    updateLeadWorkflow({
      admin,
      orgId: "org",
      leadId: "lead",
      stageId: "proposal",
      canManageRestricted: false,
    }),
  ).rejects.toThrow("Only Admins");
  expect(rpc).not.toHaveBeenCalled();
});
it("reports migration requirements and genuine stale writes separately", async () => {
  const { admin, rpc } = client();
  rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
  await expect(
    updateLeadWorkflow({ admin, orgId: "org", leadId: "lead", stageId: "assessment_booked" }),
  ).rejects.toThrow("migration 0025");
  rpc.mockResolvedValueOnce({ data: null, error: { code: "40001" } });
  await expect(
    updateLeadWorkflow({ admin, orgId: "org", leadId: "lead", stageId: "assessment_booked" }),
  ).rejects.toThrow("another session");
});
it("assigns an installer and partner without modifying the workflow, stage deadlines or history", async () => {
  const prior: LeadWorkflowRecord = {
    workflow_type: "turnkey",
    installation_stage: "send_to_hpc",
    stage_updated_at: "2026-11-01",
    stage_due_date: "2026-11-20",
    stage_history: [],
  };
  const { admin } = client(prior);
  const result = await saveLeadInstallationAssignment(admin, "org", "lead", {
    turnkeyPartner: "colt_home_services",
    installer: {
      name: "Installer",
      company: "Company",
      email: "",
      phone: "",
      license: "",
      scope: "Heat pump",
    },
  });
  expect(result).toMatchObject({
    ...prior,
    turnkey_partner: "colt_home_services",
    installer: { name: "Installer" },
  });
  expect(prior).not.toHaveProperty("installer");
  const general = client({ ...prior, workflow_type: "general_rebates" });
  await expect(
    saveLeadInstallationAssignment(general.admin, "org", "lead", { turnkeyPartner: "energy_hero" }),
  ).rejects.toThrow("only be assigned to Turnkey");
  expect(general.rpc).not.toHaveBeenCalled();
});
it("changes only stage preferences for built-in and existing custom workflows", async () => {
  const original = {
    ...stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates")[0]!,
    id: "custom_assessment",
    name: "Custom assessment",
    adminOnly: true,
    order: 17,
  };
  const customTrack = [
    original,
    {
      ...stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates")[1]!,
      proposalStage: true,
    },
  ];
  const savedConfig = {
    ...DEFAULT_WORKFLOW_CONFIG,
    tracks: { custom_service: customTrack },
    workflowNames: { custom_service: "Service" },
  };
  const { admin, rpc } = client(undefined, savedConfig);
  const result = await saveOrgWorkflowConfig(admin, "org", {
    stagePreferences: [
      { workflowId: "custom_service", stageId: original.id, defaultDurationDays: 4 },
      { workflowId: "general_rebates", stageId: "assessment", defaultDurationDays: 7 },
    ],
  });
  expect(result.workflowNames).toEqual(savedConfig.workflowNames);
  expect(result.tracks?.["custom_service"]).toEqual([
    { ...original, defaultDurationDays: 4 },
    customTrack[1],
  ]);
  expect(stagesForWorkflow(result, "general_rebates")[0]).toMatchObject({
    id: "assessment",
    defaultDurationDays: 7,
  });
  expect(result.stages).toEqual(savedConfig.stages);
  expect(result.tracks).not.toHaveProperty("turnkey");
  expect(rpc).toHaveBeenCalledWith(
    "patch_workspace_workflow",
    expect.objectContaining({
      p_expected: savedConfig,
      p_next: result,
    }),
  );
});

it.each([
  ["custom_unknown", "assessment", "existing installation workflow"],
  ["turnkey", "unknown", "no longer exists"],
  ["turnkey", "funding_release", "does not use a target duration"],
])(
  "rejects invalid stage preferences for %s / %s before writing",
  async (workflowId, stageId, error) => {
    const { admin, rpc } = client();
    await expect(
      saveOrgWorkflowConfig(admin, "org", {
        stagePreferences: [{ workflowId, stageId, defaultDurationDays: 3 }],
      }),
    ).rejects.toThrow(error);
    expect(rpc).not.toHaveBeenCalled();
  },
);

it("starts a workflow without inventing a prior history item or undefined note", async () => {
  const { admin, rpc } = client();
  const result = await updateLeadWorkflow({
    admin,
    orgId: "org",
    leadId: "lead",
    stageId: "assessment_booked",
  });
  expect(result.stage_history).toHaveLength(1);
  expect(result.stage_history[0]).toMatchObject({
    stageId: "assessment_booked",
    stageName: "assessment_booked",
  });
  expect(result.stage_history[0]).not.toHaveProperty("notes");
  expect(rpc).toHaveBeenCalledWith(
    "patch_workspace_workflow",
    expect.objectContaining({
      p_path: ["lead_workflows", "lead"],
      p_expected: null,
      p_next: expect.objectContaining({ installation_stage: "assessment_booked" }),
    }),
  );
});
it("completes the previous stage while preserving its notes and recording the new stage", async () => {
  const prior: LeadWorkflowRecord = {
    installation_stage: "assessment_booked",
    stage_updated_at: "2026-11-01T00:00:00Z",
    stage_due_date: "2026-11-08",
    stage_history: [
      {
        stageId: "assessment_booked",
        stageName: "Booked",
        enteredAt: "2026-11-01T00:00:00Z",
        notes: "Original note",
      },
    ],
  };
  const { admin } = client(prior);
  const result = await updateLeadWorkflow({
    admin,
    orgId: "org",
    leadId: "lead",
    stageId: "assessment_completed",
    stageName: "Completed assessment",
    notes: "New note",
    stageDueDate: null,
  });
  expect(result.stage_history).toHaveLength(2);
  expect(result.stage_history[0]).toMatchObject({
    ...prior.stage_history[0],
    completedAt: expect.any(String),
  });
  expect(result.stage_history[1]).toMatchObject({
    stageName: "Completed assessment",
    notes: "New note",
  });
  expect(result.stage_due_date).toBeNull();
  expect(prior.stage_history[0]).not.toHaveProperty("completedAt");
});
it("updates a due date without duplicating stage history or resetting the stage start", async () => {
  const prior: LeadWorkflowRecord = {
    installation_stage: "assessment_booked",
    stage_updated_at: "2026-11-01T00:00:00Z",
    stage_due_date: null,
    stage_history: [],
  };
  const { admin } = client(prior);
  const result = await updateLeadWorkflow({
    admin,
    orgId: "org",
    leadId: "lead",
    stageId: "assessment_booked",
    stageDueDate: "2026-11-20",
  });
  expect(result.stage_history).toEqual([]);
  expect(result.stage_updated_at).toBe(prior.stage_updated_at);
  expect(result.stage_due_date).toBe("2026-11-20");
});

it("records a manual Assessment date before allowing a separate advance to Manual J", async () => {
  const enteredAt = "2026-11-01T00:00:00Z";
  const prior: LeadWorkflowRecord = {
    workflow_type: "turnkey",
    installation_stage: "assessment",
    stage_updated_at: enteredAt,
    stage_due_date: "2026-11-10",
    stage_history: [{ stageId: "assessment", stageName: "Assessment", enteredAt }],
  };
  const { admin, rpc } = client(prior);
  const update = {
    admin,
    orgId: "org",
    leadId: "lead",
    canManageRestricted: false,
  };
  await expect(updateLeadWorkflow({ ...update, stageId: "assessment" })).rejects.toThrow(
    "Enter the assessment date",
  );
  await expect(
    updateLeadWorkflow({ ...update, stageId: "manual_j", evidence: { assessment: "November 3" } }),
  ).rejects.toThrow("Save the assessment date");
  expect(rpc).not.toHaveBeenCalled();

  const saved = await updateLeadWorkflow({
    ...update,
    stageId: "assessment",
    assessmentDate: "2026-11-03",
  });
  expect(saved.installation_stage).toBe("assessment");
  expect(saved.stage_due_date).toBe(prior.stage_due_date);
  expect(saved.stage_history).toEqual([
    { ...prior.stage_history[0], completedAt: expect.any(String) },
  ]);
  expect(saved.stage_evidence?.["assessment"]?.assessmentDate).toBe("2026-11-03");

  const advanced = await updateLeadWorkflow({
    ...update,
    admin: client(saved).admin,
    stageId: "manual_j",
  });
  expect(advanced.installation_stage).toBe("manual_j");
  expect(advanced.stage_history[0]).toEqual(saved.stage_history[0]);
  await expect(
    updateLeadWorkflow({
      ...update,
      admin: client(advanced).admin,
      canManageRestricted: true,
      stageId: "assessment",
      assessmentDate: "2026-11-04",
    }),
  ).rejects.toThrow("no longer at Assessment");
});

it("keeps the selected workflow while advancing an existing lead's stage", async () => {
  const enteredAt = "2026-11-01T00:00:00Z";
  const { admin } = client({
    workflow_type: "general_rebates",
    installation_stage: "manual_j",
    stage_updated_at: enteredAt,
    stage_due_date: null,
    stage_history: [],
  });
  const updated = await updateLeadWorkflow({
    admin,
    orgId: "org",
    leadId: "lead",
    stageId: "proposal",
    canManageRestricted: false,
    manualJ: { reference: "Manual J.pdf", stageUpdatedAt: enteredAt },
  });
  expect(updated.workflow_type).toBe("general_rebates");
  expect(updated.installation_stage).toBe("proposal");
  expect(updated.stage_history.at(-1)?.stageId).toBe("proposal");
});

it("completes Manual J and saves a report in the custom installer-report stage", async () => {
  const enteredAt = "2026-12-02T00:00:00Z";
  const stages = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates");
  const position = stages.findIndex((stage) => stage.id === "manual_j");
  const installerStage = {
    ...stages[position + 1]!,
    id: "stage_custom_installer_report",
    name: "Create Installer Report",
    proposalStage: false,
  };
  stages.splice(position + 1, 0, installerStage);
  const prior: LeadWorkflowRecord = {
    workflow_type: "general_rebates",
    installation_stage: "manual_j",
    stage_updated_at: enteredAt,
    stage_due_date: null,
    stage_history: [],
  };
  const config = {
    ...DEFAULT_WORKFLOW_CONFIG,
    tracks: { general_rebates: stages },
  };
  const { admin, rpc } = client(prior, config);
  const params = { admin, orgId: "org", leadId: "lead", canManageRestricted: true };
  await expect(updateLeadWorkflow({ ...params, stageId: "manual_j" })).rejects.toThrow(
    "Record the Manual J report",
  );
  expect(rpc).not.toHaveBeenCalled();
  const updated = await updateLeadWorkflow({
    ...params,
    manualJ: { reference: "Manual J.pdf", stageUpdatedAt: enteredAt },
  });
  expect(updated.installation_stage).toBe(installerStage.id);
  expect(updated.stage_evidence?.["manual_j"]?.reference).toBe("Manual J.pdf");
  expect(updated.stage_history[0]).toMatchObject({
    stageId: "manual_j",
    completedAt: expect.any(String),
  });
  const installer = client(updated, config);
  const reportStage = { stageId: installerStage.id, stageUpdatedAt: updated.stage_updated_at };
  await expect(
    updateLeadWorkflow({
      ...params,
      admin: installer.admin,
      stageCompletion: { ...reportStage, fields: {} },
    }),
  ).rejects.toThrow("Enter report filename or link");
  expect(installer.rpc).not.toHaveBeenCalled();
  const completed = await updateLeadWorkflow({
    ...params,
    admin: installer.admin,
    stageCompletion: { ...reportStage, fields: { reference: "Installer report.pdf" } },
  });
  expect(completed.installation_stage).toBe("proposal");
  expect(completed.stage_evidence?.[installerStage.id]?.details).toEqual({
    reference: "Installer report.pdf",
  });
  expect(
    completed.stage_history.find((entry) => entry.stageId === installerStage.id)?.completedAt,
  ).toBeDefined();
});

it.each(["turnkey", "general_rebates"] as const)(
  "atomically completes Manual J and advances %s to Create a Proposal",
  async (workflow_type) => {
    const enteredAt = "2026-11-01T00:00:00Z";
    const prior: LeadWorkflowRecord = {
      workflow_type,
      installation_stage: "manual_j",
      stage_updated_at: enteredAt,
      stage_due_date: "2026-11-15",
      stage_history: [{ stageId: "manual_j", stageName: "Manual J", enteredAt }],
    };
    const { admin, rpc } = client(prior);
    const report = {
      source: "test_drive",
      fileId: "report",
      folderId: "folder",
      fileName: "Alisha manual-j-report.pdf",
    } as const;
    const params = {
      admin,
      orgId: "org",
      leadId: "lead",
      canManageRestricted: false,
      stageDueDate: null,
      manualJ: { report, stageUpdatedAt: enteredAt },
    };
    const result = await updateLeadWorkflow(params);
    expect(result.installation_stage).toBe("proposal");
    expect(result.stage_due_date).toBeNull();
    expect(result.stage_history).toMatchObject([
      {
        stageId: "manual_j",
        completedAt: expect.any(String),
        notes: expect.stringContaining(report.fileName),
      },
      { stageId: "proposal" },
    ]);
    expect(result.stage_evidence?.["manual_j"]?.manualJReport).toEqual(report);
    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      "patch_workspace_workflow",
      expect.objectContaining({ p_expected: prior, p_next: result }),
    );
    const stale = client({ ...prior, stage_updated_at: "2026-11-02T00:00:00Z" });
    await expect(updateLeadWorkflow({ ...params, admin: stale.admin })).rejects.toThrow(
      "The Manual J stage changed",
    );
    expect(stale.rpc).not.toHaveBeenCalled();
  },
);

it.each([
  ["general_rebates", "coral_rebates", "contract", "heat_loan"],
  ["turnkey", "disclosure", "sign_proposal", "send_to_hpc"],
] as const)(
  "marks %s leads Won only after the signing stage",
  async (type, before, signing, after) => {
    const prior: LeadWorkflowRecord = {
      workflow_type: type,
      installation_stage: before,
      stage_updated_at: "2026-11-01T00:00:00Z",
      stage_due_date: null,
      stage_history: [],
    };
    const atSigning = client(prior);
    const signingRecord = await updateLeadWorkflow({
      admin: atSigning.admin,
      orgId: "org",
      leadId: "lead",
      stageId: signing,
      stageCompletion: {
        stageId: before,
        stageUpdatedAt: prior.stage_updated_at,
        fields: { date: "2026-11-05" },
      },
      canManageRestricted: false,
    });
    expect(atSigning.rpc).toHaveBeenCalledWith("patch_workspace_workflow", expect.anything());

    const pastSigning = client(signingRecord);
    const result = await updateLeadWorkflow({
      admin: pastSigning.admin,
      orgId: "org",
      leadId: "lead",
      leadStatus: "quoted",
      stageId: after,
      stageCompletion: {
        stageId: signing,
        stageUpdatedAt: signingRecord.stage_updated_at,
        fields: { date: "2026-11-05" },
      },
      canManageRestricted: false,
    });
    expect(pastSigning.rpc).toHaveBeenCalledWith(
      "complete_workspace_installation",
      expect.objectContaining({ p_expected: signingRecord, p_next: result }),
    );
    expect(result.installation_stage).toBe(after);
    expect(result.completed_at).toBeUndefined();
  },
);

it.each([
  ["new", "complete_workspace_installation"],
  ["lost", "patch_workspace_workflow"],
] as const)("handles a %s lead imported past signing", async (leadStatus, rpcName) => {
  const { admin, rpc } = client();
  await updateLeadWorkflow({
    admin,
    orgId: "org",
    leadId: "lead",
    leadStatus,
    stageId: "weatherization",
  });
  expect(rpc).toHaveBeenCalledWith(rpcName, expect.anything());
});
