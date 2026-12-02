import type { SupabaseClient } from "@supabase/supabase-js";
import type { LeadStatus } from "./schemas";
import {
  isManualJTestLead,
  isManualJDriveEnabled,
  type ManualJReport,
} from "./manual-j-drive.server";
import {
  fieldsForInstallationStage,
  validateInstallationStageFields,
} from "./installation-stage-fields";
import type { Quote } from "./proposals/types";
import { isInstallationTestLead } from "./installation-test.server";
import {
  partnerStageLabels,
  installationAssignmentSchema,
  type InstallationAssignmentInput,
  type InstallerAssignment,
  type TURNKEY_PARTNERS,
} from "./lead-installation";
import {
  DEFAULT_WORKFLOW_CONFIG,
  ASSESSMENT_STAGE_ID,
  MANUAL_J_STAGE_ID,
  MANUAL_J_WAIT_MESSAGE,
  SKIPPED_INSTALLATION_STAGE,
  nextInstallationStage,
  isPastContractSigning,
  resolveWorkflowConfig,
  stagesForWorkflow,
  workflowTransitionError,
  workflowCompletionStages,
  configuredWorkflow,
  type WorkflowStagePreference,
  type InstallationStageDefinition,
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
  stage_evidence?: Record<
    string,
    {
      reference: string;
      recordedAt: string;
      assessmentDate?: string;
      manualJReport?: ManualJReport;
      details?: Record<string, string>;
      proposalId?: string;
    }
  >;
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
  config: {
    leadStatuses?: OrgWorkflowConfig["leadStatuses"] | undefined;
    deadlines?: OrgWorkflowConfig["deadlines"] | undefined;
    stagePreferences?: WorkflowStagePreference[] | undefined;
  },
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
    ...currentConfig,
    leadStatuses: config.leadStatuses ?? currentConfig.leadStatuses,
    deadlines: config.deadlines ?? currentConfig.deadlines,
  };
  const updatedTracks = new Map<WorkflowType, InstallationStageDefinition[]>();
  for (const { workflowId, stageId, color, defaultDurationDays } of config.stagePreferences ?? []) {
    if (!configuredWorkflow(currentConfig, workflowId))
      throw new Error("Choose an existing installation workflow.");

    const stages =
      updatedTracks.get(workflowId) ??
      currentConfig.tracks?.[workflowId] ??
      stagesForWorkflow(currentConfig, workflowId);
    const index = stages.findIndex((stage) => stage.id === stageId);
    const stage = stages[index];
    if (!stage) throw new Error("This installation stage no longer exists.");
    const fixedDuration = index === stages.length - 1;
    if (fixedDuration && defaultDurationDays !== undefined)
      throw new Error("This stage does not use a target duration.");

    const next = stages.slice();
    next[index] = {
      ...stage,
      ...(color !== undefined ? { color } : {}),
      ...(defaultDurationDays !== undefined ? { defaultDurationDays } : {}),
    };
    updatedTracks.set(workflowId, next);
  }

  if (updatedTracks.size)
    nextConfig.tracks = { ...nextConfig.tracks, ...Object.fromEntries(updatedTracks) };

  await saveWorkflowSection(admin, orgId, ["workflow_config"], currentTheme["workflow_config"], {
    ...(currentTheme["workflow_config"] as Partial<OrgWorkflowConfig> | undefined),
    ...nextConfig,
  });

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
  options: { withProposalCompletion?: boolean; withInstallers?: boolean } = {},
): Promise<LeadWorkflowRecord & { installerOptions?: string[] }> {
  const { data: org } = await supabase
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .maybeSingle();
  const theme = (org?.theme ?? {}) as Record<string, unknown>;
  const workflows = (theme["lead_workflows"] ?? {}) as Record<string, LeadWorkflowRecord>;
  const workflow: LeadWorkflowRecord & { installerOptions?: string[] } = {
    ...(workflows[leadId] ?? {
      installation_stage: "not_started",
      stage_updated_at: new Date().toISOString(),
      stage_due_date: null,
      stage_history: [],
    }),
  };
  if (options.withInstallers) {
    workflow.installerOptions = [
      ...new Set(
        Object.values(workflows)
          .map((item) => item?.installer?.name?.trim())
          .filter((name): name is string => !!name),
      ),
    ].sort((a, b) => a.localeCompare(b));
  }
  if (!options.withProposalCompletion || !workflow.workflow_type) return workflow;
  const stages = stagesForWorkflow(
    resolveWorkflowConfig(theme["workflow_config"] as OrgWorkflowConfig | undefined),
    workflow.workflow_type,
  );
  const stage = stages.find((item) => item.id === workflow.installation_stage);
  const proposal = stage?.proposalStage ? savedProposalForLead(theme, leadId, workflow) : undefined;
  if (!stage || !proposal) return workflow;
  const entry = workflow.stage_history.at(-1);
  return {
    ...workflow,
    stage_evidence: {
      ...workflow.stage_evidence,
      [stage.id]: proposal,
    },
    stage_history: [
      ...(entry?.stageId === stage.id
        ? workflow.stage_history.slice(0, -1)
        : workflow.stage_history),
      {
        stageId: stage.id,
        stageName: stage.name,
        enteredAt: workflow.stage_updated_at,
        ...(entry?.stageId === stage.id ? entry : {}),
        completedAt:
          (entry?.stageId === stage.id ? entry.completedAt : undefined) ?? proposal.recordedAt,
      },
    ],
  };
}

function savedProposalForLead(
  theme: Record<string, unknown>,
  leadId: string,
  workflow: LeadWorkflowRecord,
) {
  const resetAt = workflow.stage_history.filter((entry) => entry.resetForTesting).at(-1)?.enteredAt;
  const proposal = Object.values((theme["proposals"] ?? {}) as Record<string, Quote>).find(
    (item) =>
      item?.leadId === leadId &&
      item.id &&
      (!resetAt || (!!item.createdAt && Date.parse(item.createdAt) >= Date.parse(resetAt))),
  );
  if (!proposal?.id) return undefined;
  return {
    reference: proposal.number || proposal.id,
    recordedAt: proposal.createdAt ?? workflow.stage_updated_at,
    proposalId: proposal.id,
  };
}

export async function resetDemoLeadStage(
  admin: SupabaseClient,
  orgId: string,
  leadId: string,
  stageId: string,
  expectedUpdatedAt: string,
) {
  if (!isInstallationTestLead(leadId) && !isManualJTestLead(orgId, leadId))
    throw new Error("Stage resets are available only on the configured demo lead.");

  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();
  if (error || !org) throw new Error("Organization not found");

  const theme = (org.theme ?? {}) as Record<string, unknown>;
  const current = (theme["lead_workflows"] as Record<string, LeadWorkflowRecord> | undefined)?.[
    leadId
  ];
  if (!current?.workflow_type || current.stage_updated_at !== expectedUpdatedAt)
    throw new Error("The workflow changed. Refresh before resetting.");
  const stages = partnerStageLabels(
    stagesForWorkflow(
      resolveWorkflowConfig(theme["workflow_config"] as OrgWorkflowConfig | undefined),
      current.workflow_type,
    ),
    current,
  );
  const index = stages.findIndex((stage) => stage.id === stageId);
  const selected = stages[index];
  if (!selected || stageId === "not_started")
    throw new Error("Choose an installation stage in this lead’s workflow.");

  const resetStages = new Set(stages.slice(index).map((stage) => stage.id));
  const now = new Date().toISOString();
  const updated: LeadWorkflowRecord = {
    ...current,
    installation_stage: stageId,
    stage_updated_at: now,
    stage_due_date: null,
    stage_history: [
      ...current.stage_history.filter((entry) => !resetStages.has(entry.stageId)),
      {
        stageId,
        stageName: selected.name,
        enteredAt: now,
        notes: "Reset for testing",
        resetForTesting: true,
      },
    ],
    stage_evidence: Object.fromEntries(
      Object.entries(current.stage_evidence ?? {}).filter(([id]) => !resetStages.has(id)),
    ),
  };
  delete updated.completed_at;
  await saveWorkflowSection(admin, orgId, ["lead_workflows", leadId], current, updated, {
    workflow_config: theme["workflow_config"] ?? null,
  });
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
  assessmentDate?: string;
  stageCompletion?: {
    stageId: string;
    stageUpdatedAt: string;
    fields: Record<string, string>;
    skip?: boolean | undefined;
  };
  manualJ?: { stageUpdatedAt: string } & (
    { report: ManualJReport; reference?: never } | { reference: string; report?: never }
  );
}): Promise<LeadWorkflowRecord> {
  const { admin, orgId, leadId, stageName, stageDueDate, notes, manualJ } = params;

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
  const currentIndex = stages.findIndex((stage) => stage.id === current.installation_stage);
  const currentDefinition = stages[currentIndex];
  const stageCompletion = params.stageCompletion;
  const nextStage = nextInstallationStage(stages, current.installation_stage);
  const stageId =
    manualJ || stageCompletion ? (nextStage?.id ?? current.installation_stage) : params.stageId;
  const completesInstallation = Boolean(
    params.complete || (stageCompletion && !nextStage && currentDefinition?.isTerminal),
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
  const assessmentDate = params.assessmentDate;
  const targetIndex = stages.findIndex((stage) => stage.id === stageId);
  if (
    manualJ &&
    (current.installation_stage !== MANUAL_J_STAGE_ID ||
      manualJ.stageUpdatedAt !== current.stage_updated_at ||
      current.completed_at ||
      targetIndex <= currentIndex ||
      !definition)
  ) {
    throw new Error("The Manual J stage changed. Refresh and try again.");
  }
  if (
    current.installation_stage === MANUAL_J_STAGE_ID &&
    params.canManageRestricted !== undefined &&
    (targetIndex >= currentIndex || manualJ)
  ) {
    const demo = isManualJDriveEnabled() && isManualJTestLead(orgId, leadId);
    if (demo && !manualJ?.report) throw new Error(MANUAL_J_WAIT_MESSAGE);
    if (!manualJ) throw new Error("Record the Manual J report to complete this stage.");
  }
  if (manualJ) {
    evidence[MANUAL_J_STAGE_ID] = {
      reference: manualJ.report ? manualJ.report.fileName : manualJ.reference,
      recordedAt: now,
      ...(manualJ.report ? { manualJReport: manualJ.report } : {}),
    };
  }
  let installer = current.installer;
  const proposal = currentDefinition?.proposalStage
    ? savedProposalForLead(theme, leadId, current)
    : undefined;
  const skipCurrent = Boolean(stageCompletion?.skip);
  if (stageCompletion) {
    if (
      !currentDefinition ||
      stageCompletion.stageId !== current.installation_stage ||
      stageCompletion.stageUpdatedAt !== current.stage_updated_at ||
      current.completed_at ||
      (!nextStage && !currentDefinition.isTerminal)
    )
      throw new Error("The stage changed. Refresh before continuing.");
    const id = currentDefinition.id;
    if (skipCurrent) {
      if (!(
        id === SKIPPED_INSTALLATION_STAGE ||
        (currentDefinition.proposalStage && params.canManageRestricted)
      ))
        throw new Error("Only admins can skip proposal creation.");
    } else if (currentDefinition.proposalStage) {
      if (!proposal) throw new Error("Save a proposal for this lead before continuing.");
      evidence[id] = proposal;
    } else {
      const fields = fieldsForInstallationStage(currentDefinition);
      if (!fields) throw new Error("This stage does not accept these completion details.");
      const details = validateInstallationStageFields(fields, stageCompletion.fields);
      evidence[id] = {
        reference: fields
          .flatMap((field) => (details[field.id] ? [`${field.label}: ${details[field.id]}`] : []))
          .join("\n"),
        recordedAt: now,
        details,
      };
      if (id === "scheduling") {
        installer = {
          company: "",
          email: "",
          phone: "",
          license: "",
          scope: "",
          ...(current.installer?.name === details["installer"] ? current.installer : {}),
          name: details["installer"]!,
        };
      }
    }
  } else if (
    params.canManageRestricted !== undefined &&
    stageId &&
    (targetIndex > currentIndex || params.complete) &&
    (currentDefinition?.proposalStage ||
      fieldsForInstallationStage(currentDefinition) ||
      current.installation_stage === SKIPPED_INSTALLATION_STAGE)
  ) {
    throw new Error("Open the current step to complete it before advancing.");
  }
  if (params.canManageRestricted !== undefined && stageId) {
    if (
      completesInstallation &&
      (!definition?.isTerminal || stageId !== current.installation_stage)
    )
      throw new Error("Reach the final stage before completing the workflow.");
    if (
      assessmentDate &&
      (stageId !== ASSESSMENT_STAGE_ID || targetIndex < currentIndex || current.completed_at)
    )
      throw new Error("The lead is no longer at Assessment. Refresh and try again.");
    if (stageId === ASSESSMENT_STAGE_ID) {
      if (!assessmentDate) throw new Error("Enter the assessment date.");
      evidence[stageId] = { reference: assessmentDate, assessmentDate, recordedAt: now };
    }
    if (targetIndex > currentIndex + 1 && nextStage?.id !== stageId && !notes?.trim())
      throw new Error("Record why you are skipping stages.");
    for (const stage of workflowCompletionStages(
      stages,
      current.installation_stage,
      stageId,
      completesInstallation,
    )) {
      if (stage.id === MANUAL_J_STAGE_ID && manualJ) continue;
      if (stageCompletion && stage.id === current.installation_stage) continue;
      if (stage.id === ASSESSMENT_STAGE_ID) {
        if (!evidence[stage.id]) throw new Error("Save the assessment date before advancing.");
        continue;
      }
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
      if (
        !skipCurrent &&
        last &&
        !last.completedAt &&
        (!(manualJ || stageCompletion) || last.stageId === current.installation_stage)
      ) {
        nextHistory[lastIndex] = {
          ...last,
          completedAt: now,
        };
      }
    }
    if (
      stageCompletion &&
      !skipCurrent &&
      nextHistory.at(-1)?.stageId !== current.installation_stage
    ) {
      nextHistory.push({
        stageId: current.installation_stage,
        stageName: currentDefinition!.name,
        enteredAt: current.stage_updated_at,
        completedAt: now,
      });
    }
    if (manualJ && nextHistory.at(-1)?.stageId !== MANUAL_J_STAGE_ID) {
      nextHistory.push({
        stageId: MANUAL_J_STAGE_ID,
        stageName: stages[currentIndex]?.name ?? "Manual J",
        enteredAt: current.stage_updated_at,
        completedAt: now,
      });
    }
    if (manualJ?.report) {
      const index = nextHistory.length - 1;
      const entry = nextHistory[index]!;
      nextHistory[index] = {
        ...entry,
        notes: [
          entry.notes,
          `Report matched in ${manualJ.report.source === "google_drive" ? "Google Drive" : "test Drive"}: ${manualJ.report.fileName}`,
        ]
          .filter(Boolean)
          .join("\n"),
      };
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
  if (completesInstallation) {
    const index = nextHistory.length - 1;
    const entry = nextHistory[index];
    if (entry?.stageId === current.installation_stage && !entry.completedAt)
      nextHistory[index] = { ...entry, completedAt: now };
    else if (stageCompletion && entry?.stageId !== current.installation_stage)
      nextHistory.push({
        stageId: current.installation_stage,
        stageName: currentDefinition!.name,
        enteredAt: current.stage_updated_at,
        completedAt: now,
      });
  }
  if (assessmentDate && params.canManageRestricted !== undefined && definition) {
    const last = nextHistory.at(-1);
    if (last?.stageId === ASSESSMENT_STAGE_ID) {
      nextHistory[nextHistory.length - 1] = {
        ...last,
        completedAt: last.completedAt ?? now,
        ...(notes ? { notes } : {}),
      };
    } else {
      nextHistory.push({
        stageId: ASSESSMENT_STAGE_ID,
        stageName: definition.name,
        enteredAt: current.stage_updated_at,
        completedAt: now,
        ...(notes ? { notes } : {}),
      });
    }
  }

  const updatedRecord: LeadWorkflowRecord = {
    ...current,
    ...(installer !== undefined ? { installer } : {}),
    installation_stage: stageId ?? current.installation_stage,
    stage_updated_at:
      stageId && stageId !== current.installation_stage ? now : current.stage_updated_at,
    stage_due_date: stageDueDate !== undefined ? stageDueDate : current.stage_due_date,
    stage_history: nextHistory,
    ...(Object.keys(evidence).length ? { stage_evidence: evidence } : {}),
    ...(completesInstallation && !current.completed_at ? { completed_at: now } : {}),
  };

  const markWon =
    params.leadStatus !== "won" &&
    params.leadStatus !== "lost" &&
    stageId !== undefined &&
    stageId !== current.installation_stage &&
    isPastContractSigning(stages, stageId);

  if (completesInstallation || markWon) {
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
