import type { SupabaseClient } from "@supabase/supabase-js";
import type { LeadStatus } from "./schemas";
import { workflowCompletionStages } from "./workflow";
import {
  partnerStageLabels,
  installationAssignmentSchema,
  type InstallationAssignmentInput,
  type InstallerAssignment,
  type TURNKEY_PARTNERS,
} from "./lead-installation";
import {
  DEFAULT_WORKFLOW_CONFIG,
  isPastContractSigning,
  resolveWorkflowConfig,
  stagesForWorkflow,
  workflowTransitionError,
  workflowOptions,
  type WorkflowType,
  type OrgWorkflowConfig,
  type StageHistoryItem,
} from "./workflow";

export type LeadWorkflowRecord = {
  turnkey_partner?: keyof typeof TURNKEY_PARTNERS;
  installer?: InstallerAssignment | null;
  workflow_type?: WorkflowType;
  installation_stage: string;
  stage_updated_at: string;
  stage_due_date: string | null;
  stage_history: StageHistoryItem[];
  stage_evidence?: Record<string, { reference: string; recordedAt: string }>;
  completed_at?: string;
};

/** Changes operational assignments without resetting stage, deadlines or history. */
export async function saveLeadInstallationAssignment(
  admin: SupabaseClient,
  orgId: string,
  leadId: string,
  input: InstallationAssignmentInput,
) {
  const assignment = installationAssignmentSchema.parse(input);
  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();
  if (error || !org) throw new Error("Organization not found");
  const theme = (org.theme ?? {}) as Record<string, unknown>;
  const workflows = (theme["lead_workflows"] ?? {}) as Record<string, LeadWorkflowRecord>;
  const current = workflows[leadId];
  if (!current?.workflow_type)
    throw new Error("Move this pre-lead to Leads before assigning installation details.");
  if (assignment.turnkeyPartner && current.workflow_type !== "turnkey")
    throw new Error("Partners can only be assigned to Turnkey leads.");
  const next: LeadWorkflowRecord = {
    ...current,
    ...(assignment.turnkeyPartner ? { turnkey_partner: assignment.turnkeyPartner } : {}),
    ...(assignment.installer !== undefined ? { installer: assignment.installer } : {}),
  };
  await saveWorkflowSection(admin, orgId, ["lead_workflows", leadId], current, next);
  return next;
}

async function saveWorkflowSection(
  admin: SupabaseClient,
  orgId: string,
  path: string[],
  previous: unknown,
  next: unknown,
  context: Record<string, unknown> = {},
) {
  const { data, error } = await admin.rpc("patch_workspace_workflow", {
    p_org: orgId,
    p_path: path,
    p_expected: previous ?? null,
    p_next: next,
    p_context: context,
  });
  if (error?.code === "PGRST202")
    throw new Error("Apply migration 0025 before saving workflow changes.");
  if (error?.code === "40001")
    throw new Error("This workflow changed in another session. Refresh before saving.");
  if (error || !data)
    throw new Error(
      "Could not confirm the workflow save. Refresh to check the current stage before retrying.",
    );
}

/**
 * Loads organization workflow, status, and deadline configuration.
 */
export async function getOrgWorkflowConfig(
  supabase: SupabaseClient,
  orgId: string,
): Promise<OrgWorkflowConfig> {
  const { data: org, error } = await supabase
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .maybeSingle();

  if (error || !org) return DEFAULT_WORKFLOW_CONFIG;

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const config = theme["workflow_config"] as OrgWorkflowConfig | undefined;

  return resolveWorkflowConfig(config);
}

/**
 * Persists organization workflow configuration to organizations.theme.workflow_config.
 */
export async function saveOrgWorkflowConfig(
  admin: SupabaseClient,
  orgId: string,
  config: Partial<OrgWorkflowConfig>,
): Promise<OrgWorkflowConfig> {
  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();

  if (error || !org) throw new Error("Organization not found");

  const currentTheme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const currentConfig = resolveWorkflowConfig(
    currentTheme["workflow_config"] as OrgWorkflowConfig | undefined,
  );

  const nextConfig: OrgWorkflowConfig = {
    stages: config.stages ?? currentConfig.stages,
    leadStatuses: config.leadStatuses ?? currentConfig.leadStatuses,
    deadlines: config.deadlines ?? currentConfig.deadlines,
    tracks: { ...currentConfig.tracks, ...config.tracks },
    workflowNames: { ...currentConfig.workflowNames, ...config.workflowNames },
  };
  if (workflowOptions(nextConfig).length > 22)
    throw new Error("A workspace supports up to 20 custom workflows.");
  for (const option of workflowOptions(nextConfig)) {
    const stages = stagesForWorkflow(nextConfig, option.id);
    if (stages.filter((s) => s.proposalStage).length !== 1)
      throw new Error("Each workflow must have exactly one proposal creation stage.");
    if (option.id === "turnkey" && !stages.some((s) => s.id === "manual_j" && s.required))
      throw new Error("Turnkey must retain its required Manual J stage.");
    if (option.id.startsWith("custom_") && !nextConfig.workflowNames?.[option.id]?.trim())
      throw new Error("Name each custom workflow before saving.");
  }
  const workflows = (currentTheme["lead_workflows"] ?? {}) as Record<string, LeadWorkflowRecord>;
  for (const current of Object.values(workflows)) {
    const stages = stagesForWorkflow(nextConfig, current.workflow_type);
    const previous = stagesForWorkflow(currentConfig, current.workflow_type);
    if (
      previous.some((stage) => stage.id === current.installation_stage) &&
      !stages.some((stage) => stage.id === current.installation_stage)
    ) {
      throw new Error(
        "A lead is currently in a stage you removed. Move those leads before deleting that stage.",
      );
    }
  }

  await saveWorkflowSection(
    admin,
    orgId,
    ["workflow_config"],
    currentTheme["workflow_config"],
    nextConfig,
    {
      lead_workflows: currentTheme["lead_workflows"] ?? null,
    },
  );

  return nextConfig;
}

/**
 * Returns a map of leadId -> LeadWorkflowRecord for all leads in the organization.
 */
export async function getOrgLeadWorkflows(
  supabase: SupabaseClient,
  orgId: string,
): Promise<Record<string, LeadWorkflowRecord>> {
  const { data: org } = await supabase
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .maybeSingle();

  const theme = (org?.["theme"] as Record<string, unknown> | null) ?? {};
  return (theme["lead_workflows"] as Record<string, LeadWorkflowRecord> | undefined) ?? {};
}

/**
 * Retrieves the workflow state for a specific lead.
 */
export async function getLeadWorkflow(
  supabase: SupabaseClient,
  orgId: string,
  leadId: string,
): Promise<LeadWorkflowRecord> {
  const workflows = await getOrgLeadWorkflows(supabase, orgId);
  return (
    workflows[leadId] ?? {
      installation_stage: "not_started",
      stage_updated_at: new Date().toISOString(),
      stage_due_date: null,
      stage_history: [],
    }
  );
}

/**
 * Updates a lead's installation workflow state.
 */
export async function updateLeadWorkflow(params: {
  admin: SupabaseClient;
  orgId: string;
  leadId: string;
  stageId?: string;
  stageName?: string;
  stageDueDate?: string | null;
  notes?: string;
  canManageRestricted?: boolean;
  leadStatus?: LeadStatus;
  evidence?: Record<string, string>;
  complete?: boolean;
}): Promise<LeadWorkflowRecord> {
  const { admin, orgId, leadId, stageId, stageName, stageDueDate, notes } = params;

  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();

  if (error || !org) throw new Error("Organization not found");

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const workflows =
    (theme["lead_workflows"] as Record<string, LeadWorkflowRecord> | undefined) ?? {};
  const current = workflows[leadId] ?? {
    installation_stage: "not_started",
    stage_updated_at: new Date().toISOString(),
    stage_due_date: null,
    stage_history: [],
  };
  const stages = partnerStageLabels(
    stagesForWorkflow(
      resolveWorkflowConfig(theme["workflow_config"] as OrgWorkflowConfig | undefined),
      current.workflow_type,
    ),
    current,
  );
  const definition = stages.find((stage) => stage.id === stageId);
  if (params.canManageRestricted !== undefined && !current.workflow_type)
    throw new Error("Assign a workflow to this lead before updating its stages.");
  if (stageId && params.canManageRestricted !== undefined) {
    const error = workflowTransitionError(
      stages,
      current.installation_stage,
      stageId,
      params.canManageRestricted,
    );
    if (error) throw new Error(error);
  }

  const now = new Date().toISOString();
  const evidence = { ...current.stage_evidence };
  if (params.canManageRestricted !== undefined && stageId) {
    if (params.complete && (!definition?.isTerminal || stageId !== current.installation_stage))
      throw new Error("Reach the final stage before completing the workflow.");
    const currentIndex = stages.findIndex((stage) => stage.id === current.installation_stage);
    const targetIndex = stages.findIndex((stage) => stage.id === stageId);
    if (targetIndex > currentIndex + 1 && !notes?.trim())
      throw new Error("Record why you are skipping stages.");
    for (const stage of workflowCompletionStages(
      stages,
      current.installation_stage,
      stageId,
      Boolean(params.complete),
    )) {
      if (params.evidence?.[stage.id])
        evidence[stage.id] = { reference: params.evidence[stage.id]!, recordedAt: now };
      if (!evidence[stage.id]) throw new Error(`Record completion details for ${stage.name}.`);
      if (stage.id === "scheduling" && !current.installer)
        throw new Error("Assign an installer before completing Scheduling.");
    }
  }
  const nextHistory = [...current.stage_history];

  if (stageId && stageId !== current.installation_stage) {
    // Complete previous stage if applicable
    if (nextHistory.length > 0) {
      const lastIndex = nextHistory.length - 1;
      const last = nextHistory[lastIndex];
      if (last && !last.completedAt) {
        nextHistory[lastIndex] = {
          ...last,
          completedAt: now,
        };
      }
    }

    // Add new stage to history
    nextHistory.push({
      stageId,
      stageName:
        params.canManageRestricted === undefined
          ? (stageName ?? stageId)
          : (definition?.name ?? stageId),
      enteredAt: now,
      ...(notes ? { notes } : {}),
    });
  }
  if (params.complete) {
    const index = nextHistory.length - 1;
    const entry = nextHistory[index];
    if (entry?.stageId === current.installation_stage && !entry.completedAt)
      nextHistory[index] = { ...entry, completedAt: now };
  }

  const updatedRecord: LeadWorkflowRecord = {
    ...current,
    installation_stage: stageId ?? current.installation_stage,
    stage_updated_at:
      stageId && stageId !== current.installation_stage ? now : current.stage_updated_at,
    stage_due_date: stageDueDate !== undefined ? stageDueDate : current.stage_due_date,
    stage_history: nextHistory,
    ...(Object.keys(evidence).length ? { stage_evidence: evidence } : {}),
    ...(params.complete && !current.completed_at ? { completed_at: now } : {}),
  };

  const markWon =
    params.leadStatus !== "won" &&
    params.leadStatus !== "lost" &&
    stageId !== undefined &&
    stageId !== current.installation_stage &&
    isPastContractSigning(stages, stageId);

  if (params.complete || markWon) {
    // The existing RPC saves the workflow and Won status together. Completion is
    // recorded in the workflow only when the final stage is explicitly completed.
    const { error } = await admin.rpc("complete_workspace_installation", {
      p_org: orgId,
      p_lead: leadId,
      p_expected: current,
      p_next: updatedRecord,
      p_config: theme["workflow_config"] ?? null,
    });
    if (error?.code === "PGRST202")
      throw new Error("Apply migration 0032 to save the Won status with the installation stage.");
    if (error?.code === "40001") throw new Error("The workflow changed. Refresh and try again.");
    if (error)
      throw new Error(
        "Could not save the installation stage. Check that the lead is still active.",
      );
    return updatedRecord;
  }
  await saveWorkflowSection(
    admin,
    orgId,
    ["lead_workflows", leadId],
    workflows[leadId],
    updatedRecord,
    {
      workflow_config: theme["workflow_config"] ?? null,
    },
  );

  return updatedRecord;
}
