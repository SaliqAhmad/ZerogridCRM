import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_WORKFLOW_CONFIG,
  type OrgWorkflowConfig,
  type StageHistoryItem,
} from "./workflow";

export type LeadWorkflowRecord = {
  installation_stage: string;
  stage_updated_at: string;
  stage_due_date: string | null;
  stage_history: StageHistoryItem[];
};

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

  if (!config) return DEFAULT_WORKFLOW_CONFIG;

  return {
    stages: config.stages?.length ? config.stages : DEFAULT_WORKFLOW_CONFIG.stages,
    leadStatuses: config.leadStatuses?.length
      ? config.leadStatuses
      : DEFAULT_WORKFLOW_CONFIG.leadStatuses,
    deadlines: {
      ...DEFAULT_WORKFLOW_CONFIG.deadlines,
      ...(config.deadlines ?? {}),
    },
  };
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
  const currentConfig = (currentTheme["workflow_config"] as OrgWorkflowConfig | undefined) ?? DEFAULT_WORKFLOW_CONFIG;

  const nextConfig: OrgWorkflowConfig = {
    stages: config.stages ?? currentConfig.stages,
    leadStatuses: config.leadStatuses ?? currentConfig.leadStatuses,
    deadlines: config.deadlines ?? currentConfig.deadlines,
  };

  const nextTheme = {
    ...currentTheme,
    workflow_config: nextConfig,
  };

  const { error: updateError } = await admin
    .from("organizations")
    .update({ theme: nextTheme })
    .eq("id", orgId);

  if (updateError) {
    throw new Error(`Failed to save workflow settings: ${updateError.message}`);
  }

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
}): Promise<LeadWorkflowRecord> {
  const { admin, orgId, leadId, stageId, stageName, stageDueDate, notes } = params;

  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();

  if (error || !org) throw new Error("Organization not found");

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const workflows = (theme["lead_workflows"] as Record<string, LeadWorkflowRecord> | undefined) ?? {};
  const current = workflows[leadId] ?? {
    installation_stage: "not_started",
    stage_updated_at: new Date().toISOString(),
    stage_due_date: null,
    stage_history: [],
  };

  const now = new Date().toISOString();
  let nextHistory = [...current.stage_history];

  if (stageId && stageId !== current.installation_stage) {
    // Complete previous stage if applicable
    if (nextHistory.length > 0) {
      const lastIndex = nextHistory.length - 1;
      if (!nextHistory[lastIndex].completedAt) {
        nextHistory[lastIndex] = {
          ...nextHistory[lastIndex],
          completedAt: now,
        };
      }
    }

    // Add new stage to history
    nextHistory.push({
      stageId,
      stageName: stageName ?? stageId,
      enteredAt: now,
      notes: notes || undefined,
    });
  }

  const updatedRecord: LeadWorkflowRecord = {
    installation_stage: stageId ?? current.installation_stage,
    stage_updated_at: stageId && stageId !== current.installation_stage ? now : current.stage_updated_at,
    stage_due_date: stageDueDate !== undefined ? stageDueDate : current.stage_due_date,
    stage_history: nextHistory,
  };

  const nextTheme = {
    ...theme,
    lead_workflows: {
      ...workflows,
      [leadId]: updatedRecord,
    },
  };

  await admin.from("organizations").update({ theme: nextTheme }).eq("id", orgId);

  return updatedRecord;
}
