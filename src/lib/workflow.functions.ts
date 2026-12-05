import { crmUuid } from "@/lib/validation";
import { requireLeadRecord } from "./record-access.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import { installationAssignmentSchema } from "./lead-installation";
import { leadPlacementFilter, withLeadPlacement } from "./lead-placement";
import {
  checkManualJGoogleDrive,
  checkManualJTestDrive,
  manualJDriveSource,
  isManualJDriveEnabled,
  manualJTestMode,
} from "./manual-j-drive.server";
import {
  configuredWorkflow,
  stagesForWorkflow,
  COLOR_PRESETS,
  MANUAL_J_STAGE_ID,
  DEFAULT_DEADLINE_RULES,
  WORKFLOW_ID_PATTERN,
  type OrgWorkflowConfig,
} from "./workflow";
const workflowTypeSchema = z.string().regex(WORKFLOW_ID_PATTERN).max(80);
import {
  getOrgWorkflowConfig,
  saveOrgWorkflowConfig,
  getLeadWorkflow,
  updateLeadWorkflow,
  resetDemoLeadStage,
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
        config: z.strictObject({
          stagePreferences: z
            .array(
              z
                .strictObject({
                  workflowId: workflowTypeSchema,
                  stageId: z.string().min(1).max(80),
                  color: z
                    .string()
                    .refine((color) => COLOR_PRESETS.some((preset) => preset.badgeClass === color))
                    .optional(),
                  defaultDurationDays: z.number().int().min(0).max(365).optional(),
                })
                .refine(
                  (stage) => stage.color !== undefined || stage.defaultDurationDays !== undefined,
                ),
            )
            .max(1000)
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
              warningColor: z.string().default(DEFAULT_DEADLINE_RULES.warningColor),
              overdueColor: z.string().default(DEFAULT_DEADLINE_RULES.overdueColor),
              severeColor: z.string().default(DEFAULT_DEADLINE_RULES.severeColor),
              normalColor: z.string().default(DEFAULT_DEADLINE_RULES.normalColor),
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
    return saveOrgWorkflowConfig(admin, data.orgId, data.config);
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
        assessmentDate: z.string().date().optional(),
        stageCompletion: z
          .object({
            stageId: z.string().min(1).max(80),
            stageUpdatedAt: z.string().min(1).max(80),
            fields: z.record(z.string().max(32), z.string().max(1000)),
            skip: z.boolean().optional(),
          })
          .optional(),
        manualJCompletion: z
          .object({
            reference: z.string().trim().min(1).max(1000),
            stageUpdatedAt: z.string().min(1).max(80),
          })
          .optional(),
        notes: z.string().trim().optional(),
        evidence: z.record(z.string().max(80), z.string().trim().min(1).max(1000)).optional(),
        complete: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<LeadWorkflowRecord> => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    if (data.manualJCompletion || data.stageCompletion)
      await requireLeadRecord(supabase, userId, data.orgId, data.leadId);
    const { data: lead } = await supabase
      .from("leads")
      .select("status")
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!lead) throw new Error("Lead not found");
    if ((data.manualJCompletion || data.stageCompletion) && lead.status === "lost")
      throw new Error("Reopen this lead before completing an installation stage.");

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
      ...(data.assessmentDate ? { assessmentDate: data.assessmentDate } : {}),
      ...(data.manualJCompletion ? { manualJ: data.manualJCompletion } : {}),
      ...(data.stageCompletion ? { stageCompletion: data.stageCompletion } : {}),
      ...(data.complete ? { complete: true } : {}),
    });

    // Log this stage change to lead activities timeline
    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: "installation_stage_changed",
      description:
        result.completed_at && (data.complete || data.stageCompletion)
          ? "Installation completed"
          : data.assessmentDate
            ? "Assessment date recorded"
            : data.manualJCompletion
              ? `Manual J completed. Moved to "${result.stage_history.at(-1)?.stageName ?? result.installation_stage}".`
              : `Installation stage updated to "${result.stage_history.at(-1)?.stageName ?? data.stageId}"`,
      metadata: {
        stageId: result.installation_stage,
        stageName: result.stage_history.at(-1)?.stageName ?? data.stageId,
        notes: data.notes || undefined,
        ...(data.assessmentDate ? { assessmentDate: data.assessmentDate } : {}),
      },
    });

    return result;
  });

export const syncManualJTestDrive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({ orgId: crmUuid(), leadId: crmUuid(), simulateUpload: z.boolean().optional() })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { orgId, leadId } = data;
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, orgId, "leads.edit");
    const mode = manualJTestMode(orgId, leadId);
    if (!mode || !isManualJDriveEnabled()) return "disabled" as const;
    await requireLeadRecord(supabase, userId, orgId, leadId);
    const { data: lead, error } = await supabase
      .from("leads")
      .select("name,status,is_prelead")
      .eq("org_id", orgId)
      .eq("id", leadId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error || !lead) throw new Error("Could not check the lead for Manual J.");

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const workflow = await getLeadWorkflow(admin, orgId, leadId);
    if (
      lead.is_prelead ||
      lead.status === "lost" ||
      workflow.completed_at ||
      workflow.installation_stage !== MANUAL_J_STAGE_ID
    ) {
      return "inactive" as const;
    }

    const source = manualJDriveSource();
    if (source === "test_drive" && !data.simulateUpload) return "report_missing" as const;
    const fixturePath =
      mode === "local" ? process.env["MANUAL_J_TEST_DRIVE_FIXTURE"]?.trim() : undefined;
    const match = await (
      source === "google_drive"
        ? checkManualJGoogleDrive(lead.name)
        : checkManualJTestDrive(lead.name, fixturePath)
    ).catch(() => null);
    if (!match) return "unavailable" as const;
    if (match.status !== "matched") return match.status;
    await updateLeadWorkflow({
      admin,
      orgId,
      leadId,
      leadStatus: lead.status,
      canManageRestricted: access.role === "admin",
      stageDueDate: null,
      manualJ: { report: match.report, stageUpdatedAt: workflow.stage_updated_at },
    });
    return "advanced" as const;
  });

export const resetInstallationDemoStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        leadId: crmUuid(),
        stageId: z.string().min(1).max(80),
        expectedUpdatedAt: z.string().datetime({ offset: true }),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "admin");
    await requireLeadRecord(supabase, userId, data.orgId, data.leadId);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    await resetDemoLeadStage(
      getSupabaseAdmin(),
      data.orgId,
      data.leadId,
      data.stageId,
      data.expectedUpdatedAt,
    );
    return { ok: true };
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
