import { crmUuid } from "@/lib/validation";
import {
  crmReadClient,
  requireConversionContact,
  requireEstimateRecord,
  requireLeadRecord,
} from "./record-access.server";
import { requireActiveLeadOwner } from "./lead-ownership.server";
import { estimateLeadValue } from "./lead-estimate-value";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { isMultifamily } from "./household-estimates";
import { estimateSchemaUnavailable, requireEstimateAccess } from "./household-estimates.server";
import { leadContactIdentity } from "./lead-dedupe";
import { requireOrgMembership } from "./org.server";
import { requireParcelAccess } from "./parcels.server";
import type { ParcelFeature } from "./parcels";
import { leadInputSchema } from "./schemas";
import { WORKFLOW_ID_PATTERN, configuredWorkflow, stagesForWorkflow } from "./workflow";
import { getOrgWorkflowConfig } from "./workflow.server";

const input = z.object({
  orgId: crmUuid(),
  target: z.object({ kind: z.enum(["intake", "household"]), id: crmUuid() }),
});
type Target = z.infer<typeof input>["target"];
const targetTable = (target: Target) =>
  target.kind === "intake" ? "property_evaluation_intakes" : "estimate_households";

async function readActions(
  orgId: string,
  target: Target,
  admin: import("@supabase/supabase-js").SupabaseClient,
) {
  const columns = [
    "archived_at",
    "evaluation_lead_id",
    "parcel_snapshot",
    ...(target.kind === "household" ? ["unit_key", "latest_version"] : []),
  ].join(",");
  let query = admin
    .from(targetTable(target))
    .select(columns)
    .eq("org_id", orgId)
    .eq("id", target.id);
  query = target.kind === "intake" ? query.is("household_id", null) : query.gt("latest_version", 0);
  const result = await query
    .returns<
      {
        archived_at: string | null;
        evaluation_lead_id: string | null;
        parcel_snapshot: ParcelFeature | null;
        unit_key?: string;
        latest_version?: number;
      }[]
    >()
    .maybeSingle();
  if (estimateSchemaUnavailable(result.error) || result.error?.code === "42703")
    return {
      unavailable: true,
      archived: false,
      leadId: null,
      inquiry: false,
      needsUnit: false,
      assignedTo: null,
      estimatedValue: null,
    };
  if (result.error || !result.data)
    throw new Error("This estimate changed. Reopen it and try again.");
  const intake = await admin
    .from("property_evaluation_intakes")
    .select(
      "lead_id,leads!property_evaluation_intakes_lead_id_fkey!inner(id,is_prelead,status,deleted_at,org_id,assigned_to,estimated_value)",
    )
    .eq("org_id", orgId)
    .eq("leads.org_id", orgId)
    .is("leads.deleted_at", null)
    .eq(target.kind === "intake" ? "id" : "household_id", target.id)
    .order("created_at")
    .order("id")
    .limit(1)
    .maybeSingle();
  if (intake.error) throw new Error("Could not check the original inquiry.");
  let original = intake.data?.leads as unknown as
    | {
        id: string;
        is_prelead: boolean;
        status: string;
        assigned_to: string | null;
        estimated_value: number | null;
      }
    | undefined;
  if (!original && target.kind === "household" && result.data.parcel_snapshot?.properties.key) {
    const assigned = await admin
      .from("leads")
      .select("id,is_prelead,status,assigned_to,estimated_value")
      .eq("org_id", orgId)
      .eq("property_key", result.data.parcel_snapshot.properties.key)
      .eq("property_unit", result.data.unit_key)
      .is("deleted_at", null)
      .maybeSingle();
    if (assigned.error && assigned.error.code !== "42703")
      throw new Error("Could not check the assigned household.");
    if (assigned.data) original = assigned.data;
  }
  let leadId = original && !original.is_prelead ? original.id : null;
  if (result.data.evaluation_lead_id) {
    const linked = await admin
      .from("leads")
      .select("id")
      .eq("org_id", orgId)
      .eq("id", result.data.evaluation_lead_id)
      .is("deleted_at", null)
      .eq("is_prelead", false)
      .maybeSingle();
    if (linked.error) throw new Error("Could not check the linked lead.");
    leadId = linked.data?.id ?? leadId;
  }
  const parcel = result.data.parcel_snapshot as ParcelFeature | null;
  let estimatedValue = original?.estimated_value ?? null;
  if (target.kind === "household") {
    const version = await admin
      .from("household_estimate_versions")
      .select("payload")
      .eq("org_id", orgId)
      .eq("household_id", target.id)
      .eq("version", result.data.latest_version!)
      .maybeSingle();
    if (version.error) throw new Error("Could not read the saved estimate value.");
    estimatedValue = estimateLeadValue(version.data?.payload) ?? estimatedValue;
  }

  return {
    unavailable: false,
    archived: Boolean(result.data.archived_at),
    assignedTo: original?.assigned_to ?? null,
    estimatedValue,
    leadId,
    inquiry: Boolean(original?.is_prelead),
    inquiryId: original?.id,
    inquiryArchived: Boolean(original?.is_prelead && original.status === "lost"),
    needsUnit:
      !original &&
      Boolean(parcel && isMultifamily(parcel.properties)) &&
      (target.kind === "intake" || result.data.unit_key === "building"),
  };
}

export const getEvaluationActions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => input.parse(raw))
  .handler(async ({ data, context }) => {
    await requireEstimateRecord(
      context.supabase,
      context.userId,
      data.orgId,
      data.target.kind,
      data.target.id,
    );
    await requireEstimateAccess(context.supabase, context.userId, data.orgId);
    return readActions(
      data.orgId,
      data.target,
      await crmReadClient(context.supabase, context.userId, data.orgId),
    );
  });

export const archiveEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => input.extend({ archived: z.boolean() }).parse(raw))
  .handler(async ({ data, context }) => {
    await requireEstimateRecord(
      context.supabase,
      context.userId,
      data.orgId,
      data.target.kind,
      data.target.id,
    );
    await requireParcelAccess(context.supabase, context.userId, data.orgId, true, "proposals.view");
    let query = getSupabaseAdmin()
      .from(targetTable(data.target))
      .update({ archived_at: data.archived ? new Date().toISOString() : null })
      .eq("org_id", data.orgId)
      .eq("id", data.target.id);
    query =
      data.target.kind === "intake"
        ? query.is("household_id", null)
        : query.gt("latest_version", 0);
    const result = await query.select("id").maybeSingle();
    if (result.error || !result.data)
      throw new Error("Could not change archive status. Reopen the estimate and retry.");
    return { archived: data.archived };
  });

export const deleteArchivedEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => input.parse(raw))
  .handler(async ({ data, context }) => {
    await requireEstimateRecord(
      context.supabase,
      context.userId,
      data.orgId,
      data.target.kind,
      data.target.id,
    );
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    await requireEstimateAccess(context.supabase, context.userId, data.orgId);
    const { data: deleted, error } = await getSupabaseAdmin().rpc("delete_archived_evaluation", {
      p_org: data.orgId,
      p_kind: data.target.kind,
      p_id: data.target.id,
    });
    if (estimateSchemaUnavailable(error))
      throw new Error("Apply migration 0019 to delete archived estimates.");
    if (error) throw new Error("Could not delete this estimate. Try again.");
    if (!deleted)
      throw new Error(
        "Only archived estimates can be deleted. Reopen the estimate to check its status.",
      );
    return { deleted: true };
  });

type Match = {
  id: string;
  name: string;
  address: string | null;
  isPrelead: boolean;
  archived: boolean;
};
export type EvaluationMoveResult = { leadId: string } | { matches: Match[] };

export const moveEvaluationToLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    input
      .extend({
        workflow: z.string().regex(WORKFLOW_ID_PATTERN).max(80).default("general_rebates"),
        contact: leadInputSchema.optional(),
        assignedTo: crmUuid("Assign an active team member before converting."),
        existingId: crmUuid().optional(),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }): Promise<EvaluationMoveResult> => {
    await requireEstimateRecord(
      context.supabase,
      context.userId,
      data.orgId,
      data.target.kind,
      data.target.id,
    );
    await requireParcelAccess(context.supabase, context.userId, data.orgId, true, "proposals.view");
    const membership = await requireOrgMembership(
      context.supabase,
      context.userId,
      data.orgId,
      data.existingId ? "leads.edit" : undefined,
    );
    if (data.existingId)
      await requireLeadRecord(context.supabase, context.userId, data.orgId, data.existingId);
    const state = await readActions(
      data.orgId,
      data.target,
      await crmReadClient(context.supabase, context.userId, data.orgId),
    );
    if (membership.role !== "admin" && data.assignedTo !== state.assignedTo)
      throw new Error("Only Admins can reassign households.");
    if (state.unavailable) throw new Error("Apply migration 0018 to move estimates to Leads.");
    if (state.archived) throw new Error("Restore this estimate before moving it to Leads.");
    if (state.leadId) return { leadId: state.leadId };
    if (state.inquiry && state.inquiryId)
      await requireConversionContact(context.supabase, data.orgId, state.inquiryId);
    if (state.needsUnit)
      throw new Error("Save an estimate for the specific unit before moving it to Leads.");
    await requireActiveLeadOwner(context.supabase, data.orgId, data.assignedTo);
    const config = await getOrgWorkflowConfig(getSupabaseAdmin(), data.orgId);
    if (!configuredWorkflow(config, data.workflow))
      throw new Error("Choose a configured workflow.");
    const contact = leadContactIdentity(data.contact?.email, data.contact?.phone);
    const { data: result, error } = await getSupabaseAdmin().rpc("move_estimate_to_leads", {
      p_org: data.orgId,
      p_kind: data.target.kind,
      p_id: data.target.id,
      p_actor: context.userId,
      p_owner: data.assignedTo,
      p_workflow: data.workflow,
      p_stage: stagesForWorkflow(config, data.workflow)[0],
      p_name: data.contact?.name ?? null,
      p_email: contact.email,
      p_phone: contact.phone,
      p_existing: data.existingId ?? null,
      p_allow_create: membership.permissions.includes("leads.create"),
    });
    if (error)
      throw new Error(
        error.code === "PGRST202"
          ? "Apply migration 0025 to assign owners and carry estimate values into Leads."
          : error.code === "P0001"
            ? error.message
            : "Could not move this estimate to Leads. Try again.",
      );
    return result as EvaluationMoveResult;
  });
