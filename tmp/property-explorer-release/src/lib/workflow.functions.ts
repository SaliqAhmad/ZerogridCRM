import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import { DEFAULT_WORKFLOW_CONFIG, type OrgWorkflowConfig } from "./workflow";
import {
  getOrgWorkflowConfig,
  saveOrgWorkflowConfig,
  getLeadWorkflow,
  updateLeadWorkflow,
  type LeadWorkflowRecord,
} from "./workflow.server";

export const getWorkflowSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orgId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<OrgWorkflowConfig> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    return getOrgWorkflowConfig(supabase, data.orgId);
  });

export const updateWorkflowSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        config: z.object({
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
    await requireOrgMembership(supabase, userId, data.orgId, "settings.view");

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    return saveOrgWorkflowConfig(admin, data.orgId, data.config as Partial<OrgWorkflowConfig>);
  });

export const updateLeadInstallationStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        leadId: z.string().uuid(),
        stageId: z.string(),
        stageName: z.string().optional(),
        stageDueDate: z.string().nullable().optional(),
        notes: z.string().trim().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<LeadWorkflowRecord> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();

    const result = await updateLeadWorkflow({
      admin,
      orgId: data.orgId,
      leadId: data.leadId,
      stageId: data.stageId,
      ...(data.stageName !== undefined ? { stageName: data.stageName } : {}),
      ...(data.stageDueDate !== undefined ? { stageDueDate: data.stageDueDate } : {}),
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
    });

    // Log this stage change to lead activities timeline
    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: "installation_stage_changed",
      description: `Installation stage updated to "${data.stageName || data.stageId}"`,
      metadata: {
        stageId: data.stageId,
        stageName: data.stageName,
        notes: data.notes || undefined,
      },
    });

    return result;
  });

export const getLeadWorkflowDetails = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ orgId: z.string().uuid(), leadId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }): Promise<LeadWorkflowRecord> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "leads.view");
    return getLeadWorkflow(supabase, data.orgId, data.leadId);
  });
