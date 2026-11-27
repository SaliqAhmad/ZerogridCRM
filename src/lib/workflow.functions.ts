import { crmUuid } from "@/lib/validation";
import { requireLeadRecord } from "./record-access.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import { installationAssignmentSchema } from "./lead-installation";
import { leadPlacementFilter, withLeadPlacement } from "./lead-placement";
import {
  configuredWorkflow,
  stagesForWorkflow,
  DEFAULT_WORKFLOW_CONFIG,
  WORKFLOW_ID_PATTERN,
  type OrgWorkflowConfig,
} from "./workflow";
const workflowTypeSchema = z.string().regex(WORKFLOW_ID_PATTERN).max(80);
import {
  getOrgWorkflowConfig,
  saveOrgWorkflowConfig,
  getLeadWorkflow,
  updateLeadWorkflow,
  saveLeadInstallationAssignment,
  type LeadWorkflowRecord,
} from "./workflow.server";

export const updateLeadInstallationAssignment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        leadId: crmUuid(),
        assignment: installationAssignmentSchema,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    const { data: lead } = await withLeadPlacement((legacy) =>
      context.supabase
        .from("leads")
        .select("id")
        .eq("org_id", data.orgId)
        .eq("id", data.leadId)
        .is("deleted_at", null)
        .or(leadPlacementFilter("pipeline", "all", legacy))
        .maybeSingle(),
    );
    if (!lead) throw new Error("Lead not found");
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    return saveLeadInstallationAssignment(
      getSupabaseAdmin(),
      data.orgId,
      data.leadId,
      data.assignment,
    );
  });

const trackStages = z
  .array(
    z.object({
      id: z
        .string()
        .regex(/^[a-z0-9_]+$/)
        .max(80),
      name: z.string().trim().min(2).max(120),
      description: z.string().trim().max(500),
      defaultDurationDays: z.number().int().min(0).max(365),
      color: z.string().max(160),
      order: z.number().int(),
      adminOnly: z.boolean().optional(),
      required: z.boolean().optional(),
      proposalStage: z.boolean().optional(),
      isTerminal: z.boolean().optional(),
    }),
  )
  .min(1)
  .max(40)
  .refine(
    (stages) =>
      new Set(stages.map((stage) => stage.id)).size === stages.length &&
      stages.every((stage) => stage.id !== "not_started") &&
      !stages[0]?.adminOnly,
    "Stage IDs must be unique and the starting stage must be available to all converters.",
  );

export const getWorkflowSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<OrgWorkflowConfig> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    return getOrgWorkflowConfig(getSupabaseAdmin(), data.orgId);
  });

export const updateWorkflowSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        config: z.object({
          tracks: z.record(workflowTypeSchema, trackStages).optional(),
          workflowNames: z.record(workflowTypeSchema, z.string().trim().min(2).max(100)).optional(),
          stages: z
            .array(
              z.object({
                id: z.string(),
                name: z.string().trim().min(2),
                description: z.string().trim(),
                defaultDurationDays: z.number().int().min(0),
                color: z.string(),
                order: z.number().int(),
                isTerminal: z.boolean().optional(),
              }),
            )
            .optional(),
          leadStatuses: z
            .array(
              z.object({
                id: z.string(),
                name: z.string().trim().min(2),
                description: z.string().trim(),
                color: z.string(),
                isWon: z.boolean().optional(),
                isLost: z.boolean().optional(),
                isActive: z.boolean(),
              }),
            )
            .optional(),
          deadlines: z
            .object({
              enabled: z.boolean(),
              warningThresholdDays: z.number().int().min(0),
              severeThresholdDays: z.number().int().min(1),
              warningColor: z.string().optional(),
              overdueColor: z.string().optional(),
              severeColor: z.string().optional(),
              normalColor: z.string().optional(),
            })
            .optional(),
        }),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<OrgWorkflowConfig> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "admin");

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    return saveOrgWorkflowConfig(admin, data.orgId, data.config as Partial<OrgWorkflowConfig>);
  });

export const updateLeadInstallationStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        leadId: crmUuid(),
        stageId: z.string(),
        stageName: z.string().optional(),
        stageDueDate: z.string().date().nullable().optional(),
        notes: z.string().trim().optional(),
        evidence: z.record(z.string().max(80), z.string().trim().min(1).max(1000)).optional(),
        complete: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<LeadWorkflowRecord> => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    const { data: lead } = await supabase
      .from("leads")
      .select("status")
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!lead) throw new Error("Lead not found");

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();

    const result = await updateLeadWorkflow({
      admin,
      orgId: data.orgId,
      leadId: data.leadId,
      leadStatus: lead.status,
      canManageRestricted: access.role === "admin",
      stageId: data.stageId,
      ...(data.stageName !== undefined ? { stageName: data.stageName } : {}),
      ...(data.stageDueDate !== undefined ? { stageDueDate: data.stageDueDate } : {}),
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
      ...(data.evidence ? { evidence: data.evidence } : {}),
      ...(data.complete ? { complete: true } : {}),
    });

    // Log this stage change to lead activities timeline
    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: "installation_stage_changed",
      description: data.complete
        ? "Installation completed"
        : `Installation stage updated to "${result.stage_history.at(-1)?.stageName ?? data.stageId}"`,
      metadata: {
        stageId: data.stageId,
        stageName: result.stage_history.at(-1)?.stageName ?? data.stageId,
        notes: data.notes || undefined,
      },
    });

    return result;
  });

export const getLeadWorkflowDetails = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid(), leadId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<LeadWorkflowRecord> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "leads.view");
    await requireLeadRecord(supabase, userId, data.orgId, data.leadId);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    return getLeadWorkflow(getSupabaseAdmin(), data.orgId, data.leadId);
  });

export const assignLeadWorkflow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        leadId: crmUuid(),
        workflowType: workflowTypeSchema,
        stageId: z.string().min(1).max(80),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    throw new Error(
      "Choose the workflow when moving a pre-lead to Leads. Existing leads can update stages within their assigned workflow.",
    );
  });

export const qualifyLegacyDirectLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        leadId: crmUuid(),
        workflowType: workflowTypeSchema,
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const config = await getOrgWorkflowConfig(admin, data.orgId);
    if (!configuredWorkflow(config, data.workflowType))
      throw new Error("Choose a configured workflow.");
    const stage = stagesForWorkflow(config, data.workflowType)[0];
    if (!stage) throw new Error("The chosen workflow has no stages.");
    const { error } = await admin.rpc("qualify_legacy_direct_lead", {
      p_org: data.orgId,
      p_lead: data.leadId,
      p_actor: context.userId,
      p_workflow: data.workflowType,
      p_stage: stage,
    });
    if (error?.code === "PGRST202") throw new Error("Apply migration 0035 to correct this lead.");
    if (error)
      throw new Error(
        "This lead could not be corrected. Refresh and check its current status and workflow.",
      );
    return { ok: true };
  });
