import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import {
  updateLeadWorkflow,
  saveOrgWorkflowConfig,
  saveLeadInstallationAssignment,
} from "./workflow.server";
import { DEFAULT_WORKFLOW_CONFIG, stagesForWorkflow } from "./workflow";
import type { LeadWorkflowRecord } from "./workflow.server";

function client(current?: LeadWorkflowRecord) {
  const theme = { primary: "#123456", lead_workflows: current ? { lead: current } : {} };
  const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { theme }, error: null }),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: "org" }, error: null }),
  };
  return { admin: { from: vi.fn(() => query), rpc } as unknown as SupabaseClient, rpc };
}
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
it("protects required proposal and Turnkey Manual J stages in settings", async () => {
  const { admin, rpc } = client();
  const general = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates");
  await expect(
    saveOrgWorkflowConfig(admin, "org", {
      tracks: { general_rebates: general.filter((s) => s.id !== "proposal") },
    }),
  ).rejects.toThrow("exactly one");
  const turnkey = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "turnkey");
  await expect(
    saveOrgWorkflowConfig(admin, "org", {
      tracks: { turnkey: turnkey.filter((s) => s.id !== "manual_j") },
    }),
  ).rejects.toThrow("required Manual J");
  expect(rpc).not.toHaveBeenCalled();
});
it("saves named custom workflows independently from the built-in tracks", async () => {
  const { admin } = client();
  const result = await saveOrgWorkflowConfig(admin, "org", {
    tracks: { custom_service: stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates") },
    workflowNames: { custom_service: "Service" },
  });
  expect(result.workflowNames?.["custom_service"]).toBe("Service");
  expect(stagesForWorkflow(result, "turnkey")).toEqual(
    stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "turnkey"),
  );
});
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

it("keeps the selected workflow while advancing an existing lead's stage", async () => {
  const { admin } = client({
    workflow_type: "general_rebates",
    installation_stage: "manual_j",
    stage_updated_at: "2026-11-01T00:00:00Z",
    stage_due_date: null,
    stage_history: [],
  });
  const updated = await updateLeadWorkflow({
    admin,
    orgId: "org",
    leadId: "lead",
    stageId: "proposal",
    canManageRestricted: false,
  });
  expect(updated.workflow_type).toBe("general_rebates");
  expect(updated.installation_stage).toBe("proposal");
  expect(updated.stage_history.at(-1)?.stageId).toBe("proposal");
});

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
      evidence: { [before]: "Prior step completed" },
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
      evidence: { [signing]: "Signed on November 5" },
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

it("saves a reassigned proposal role and rejects ambiguous or disabled roles", async () => {
  const { admin, rpc } = client();
  const stages = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates");
  const reassigned = stages.map((stage) => ({
    ...stage,
    proposalStage: stage.id === "coral_rebates",
  }));
  await saveOrgWorkflowConfig(admin, "org", { tracks: { general_rebates: reassigned } });
  expect(rpc).toHaveBeenCalledOnce();
  rpc.mockClear();
  for (const value of [true, false]) {
    await expect(
      saveOrgWorkflowConfig(admin, "org", {
        tracks: { general_rebates: stages.map((stage) => ({ ...stage, proposalStage: value })) },
      }),
    ).rejects.toThrow("exactly one");
  }
  expect(rpc).not.toHaveBeenCalled();
});
