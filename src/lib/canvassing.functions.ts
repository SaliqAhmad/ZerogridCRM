import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { crmUuid } from "./validation";
import { requireOrgMembership } from "./org.server";
import { requireParcelAccess, resolveHouseholdAssignmentParcels } from "./parcels.server";
import { assignmentUnitIdentity, householdAssignmentEligibility } from "./properties/household";
import { activityInputSchema } from "./lead-activity";
import { doorActions } from "./canvassing";

const org = z.object({ orgId: crmUuid() });
const parcel = org.extend({ key: z.string().min(1).max(250) });
const summary = z.object({
  offline: z.boolean().default(false),
  attempted: z.array(z.string()),
  blocked: z.array(z.string()),
  visited: z.array(z.string()),
  knocks: z.number(),
  conversations: z.number(),
  missed: z.number(),
  interested: z.number(),
  followups: z.number(),
});
export type FieldSummary = z.infer<typeof summary>;

export const getFieldSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => org.parse(input))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "inbox.view");
    const args = { p_org: data.orgId, p_actor: context.userId };
    const db = getSupabaseAdmin();
    const modern = await db.rpc("crm_field_summary_offline", args);
    const response =
      modern.error?.code === "PGRST202" ? await db.rpc("crm_field_summary", args) : modern;
    if (response.error?.code === "PGRST202") return null;
    if (response.error) throw new Error("Could not verify door restrictions.");
    return summary.parse(response.data);
  });

export const claimDoor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => parcel.extend({ unit: z.string().trim().max(80) }).parse(input))
  .handler(async ({ data, context: { supabase, userId } }) => {
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.create");
    if (
      access.role !== "sales" ||
      !access.permissions.includes("leads.edit") ||
      !access.permissions.includes("inbox.view")
    )
      throw new Error("Sales access required.");
    await requireParcelAccess(supabase, userId, data.orgId, true);
    const feature = (await resolveHouseholdAssignmentParcels([data.key])).get(data.key);
    if (
      !feature ||
      feature.properties.key !== data.key ||
      feature.properties.category !== "residential"
    )
      throw new Error("Select a residential property.");
    const kind = householdAssignmentEligibility(feature.properties);
    if (!kind) throw new Error("Select a residential household.");
    const unit = assignmentUnitIdentity(kind, kind === "unit" ? data.unit : "");
    const response = await getSupabaseAdmin().rpc("crm_claim_door", {
      p_org: data.orgId,
      p_actor: userId,
      p_key: data.key,
      p_unit: unit,
      p_snapshot: feature,
    });
    if (response.error)
      throw new Error(
        "Claim not confirmed. Refresh assignments or ask an administrator to check this property.",
      );
    return crmUuid().parse(response.data);
  });

const visit = parcel.extend({
  action: z.enum(doorActions),
  leadId: crmUuid(),
  note: z.string().trim().max(500),
  due: z.iso.date().optional(),
  request: crmUuid(),
});
export const recordDoor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.union([visit, parcel.extend({ action: z.literal("lift") })]).parse(input),
  )
  .handler(async ({ data, context: { supabase, userId } }) => {
    const access = await requireOrgMembership(
      supabase,
      userId,
      data.orgId,
      data.action === "lift" ? "admin" : "leads.edit",
    );
    if (!access.permissions.includes("inbox.view")) throw new Error("Household access required.");
    const payload = data.action === "lift" ? null : data;
    if (payload) validateVisit(payload);
    const { error } = await getSupabaseAdmin().rpc("crm_record_door", {
      p_org: data.orgId,
      p_actor: userId,
      p_lead: payload?.leadId ?? null,
      p_key: data.key,
      p_action: data.action,
      p_note: payload?.note ?? "",
      p_due: payload?.action === "follow_up" ? payload.due : null,
      p_request: payload?.request ?? null,
    });
    if (error)
      throw new Error(
        error.message === "Do Not Knock"
          ? "Do Not Knock is active."
          : "Visit change not confirmed. Check the assignment and visit history before retrying.",
      );
    return { ok: true };
  });

function validateVisit(payload: z.infer<typeof visit>) {
  if (payload.action === "follow_up" && !payload.due) throw new Error("Choose a follow-up date.");

  activityInputSchema.parse({
    type: "visit",
    note: payload.note,
    outcome:
      payload.action === "block" || payload.action === "flyer"
        ? undefined
        : payload.action === "missed"
          ? "No one home"
          : "Completed",
  });
}

const syncInput = visit.extend({
  actorId: crmUuid(),
  captured: z.iso.datetime(),
  expected: z.string().max(60),
});
export const syncDoorVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => syncInput.parse(input))
  .handler(async ({ data, context: { supabase, userId } }) => {
    if (data.actorId !== userId) return "access";
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    if (access.role !== "sales" || !access.permissions.includes("inbox.view")) return "access";
    validateVisit(data);
    const { data: result, error } = await getSupabaseAdmin().rpc("crm_sync_door", {
      p_org: data.orgId,
      p_actor: userId,
      p_lead: data.leadId,
      p_key: data.key,
      p_request: data.request,
      p_action: data.action,
      p_note: data.note,
      p_due: data.action === "follow_up" ? data.due : null,
      p_captured: data.captured,
      p_expected: data.expected,
    });
    if (error?.code === "PGRST202") return "migration";
    if (error?.code === "P0001") return "review";
    if (error) throw new Error("Sync interrupted.");
    return z.enum(["saved", "assignment", "changed", "blocked", "access", "clock"]).parse(result);
  });
