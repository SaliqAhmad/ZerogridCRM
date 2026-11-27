import { requirePreLeadEstimateGeneration } from "@/lib/prelead-estimates";
import { crmUuid } from "@/lib/validation";
import {
  crmReadClient,
  requireEstimateRecord,
  requireLeadRecord,
  requireParcelAssignment,
} from "./record-access.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { estimateSchemaUnavailable, requireEstimateAccess } from "./household-estimates.server";
import { leadPlacementFilter, withLeadPlacement } from "./lead-placement";
import { fetchParcels } from "./parcels.server";
import type { ParcelFeature } from "./parcels";
import { automaticHousehold } from "./automatic-evaluation";

const org = z.object({ orgId: crmUuid() });
const id = crmUuid();
const parcelKey = z.string().min(1).max(250);
const objectId = z.number().int().positive();
const locator = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("intake"), id }),
  z.object({ kind: z.literal("household"), id }),
  z.object({ kind: z.literal("inquiry"), id }),
  z.object({ kind: z.literal("parcel"), objectId, key: parcelKey }),
]);
type Inquiry = {
  id: string;
  name: string;
  address: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  service_type: string;
  source: string;
};
export type EvaluationContext = {
  id: string | null;
  householdId: string | null;
  parcel: ParcelFeature | null;
  inquiry: Inquiry | null;
  unavailable: boolean;
};
type QueueRow = {
  id: string;
  status: "pending" | "completed" | "needs_review";
  address: string | null;
  town: string | null;
  label: string | null;
  system: string | null;
  updated_at: string;
};
type Intake = {
  id: string;
  lead_id: string | null;
  parcel_snapshot: ParcelFeature | null;
  household_id: string | null;
};
const intakeColumns = "id,lead_id,parcel_snapshot,household_id";
const inquiryColumns = "id,name,address,email,phone,notes,service_type,source";

async function verifiedParcel(objectId: number, expectedKey: string) {
  const result = await fetchParcels({ mode: "detail", objectId });
  const parcel = result.collection.features[0];
  if (!parcel || parcel.properties.key !== expectedKey)
    throw new Error("The parcel reference changed. Search again and confirm the property.");
  if (parcel.properties.category !== "residential")
    throw new Error("Select a residential assessment for household estimate.");
  return parcel;
}

export const openPropertyEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => org.extend({ locator }).parse(input))
  .handler(async ({ data, context }): Promise<EvaluationContext> => {
    const { orgId, locator } = data;
    if (locator.kind === "inquiry")
      await requireLeadRecord(context.supabase, context.userId, orgId, locator.id);
    if (locator.kind === "household" || locator.kind === "intake")
      await requireEstimateRecord(
        context.supabase,
        context.userId,
        orgId,
        locator.kind,
        locator.id,
      );

    await requireEstimateAccess(context.supabase, context.userId, orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const admin = getSupabaseAdmin();
    const unavailable = {
      id: null,
      householdId: null,
      parcel: null,
      inquiry: null,
      unavailable: true,
    };

    if (locator.kind === "household") {
      const result = await crm
        .from("estimate_households")
        .select("id,parcel_snapshot")
        .eq("org_id", orgId)
        .eq("id", locator.id)
        .gt("latest_version", 0)
        .maybeSingle();
      if (estimateSchemaUnavailable(result.error)) return unavailable;
      if (result.error || !result.data) throw new Error("This household estimate is unavailable.");
      const linked = await crm
        .from("property_evaluation_intakes")
        .select("id,lead_id")
        .eq("org_id", orgId)
        .eq("household_id", locator.id)
        .not("lead_id", "is", null)
        .order("created_at")
        .limit(1)
        .maybeSingle();
      if (linked.error && !estimateSchemaUnavailable(linked.error))
        throw new Error("Could not load the associated inquiry.");
      const inquiry = linked.data?.lead_id
        ? await loadInquiry(context.supabase, orgId, linked.data.lead_id, false)
        : null;
      return {
        id: linked.data?.id ?? null,
        householdId: locator.id,
        parcel: result.data.parcel_snapshot as ParcelFeature,
        inquiry,
        unavailable: false,
      };
    }

    const origin =
      locator.kind === "inquiry"
        ? `inquiry:${locator.id}`
        : locator.kind === "parcel"
          ? `parcel:${locator.key}`
          : null;
    let query = crm.from("property_evaluation_intakes").select(intakeColumns).eq("org_id", orgId);
    query =
      locator.kind === "intake" ? query.eq("id", locator.id) : query.eq("origin_key", origin!);
    const lookup = await query.maybeSingle();
    if (estimateSchemaUnavailable(lookup.error)) return unavailable;
    if (lookup.error) throw new Error("Could not open this property estimate.");
    let intake = lookup.data as Intake | null;
    let inquiry: Inquiry | null = null;
    if (!intake && locator.kind !== "intake") {
      inquiry =
        locator.kind === "inquiry"
          ? await loadInquiry(context.supabase, orgId, locator.id, true)
          : null;
      if (locator.kind === "inquiry" && !inquiry)
        throw new Error("This incoming inquiry is unavailable.");
      let parcel =
        locator.kind === "parcel" ? await verifiedParcel(locator.objectId, locator.key) : null;
      let assignedUnit: string | undefined;
      if (locator.kind === "inquiry") {
        const { data: linked } = await context.supabase
          .from("leads")
          .select("property_key,property_unit")
          .eq("org_id", orgId)
          .eq("id", locator.id)
          .maybeSingle();
        if (linked?.property_key) {
          const { data: source } = await admin
            .from("property_prospects")
            .select("snapshot")
            .eq("org_id", orgId)
            .eq("parcel_key", linked.property_key)
            .maybeSingle();
          parcel = (source?.snapshot as ParcelFeature | null) ?? null;
          if (
            parcel?.properties.key === linked.property_key &&
            linked.property_unit?.startsWith("unit:")
          )
            assignedUnit = linked.property_unit;
        }
      }
      if (parcel) {
        if (locator.kind === "parcel")
          await requireParcelAssignment(
            context.supabase,
            context.userId,
            orgId,
            parcel.properties.key!,
            automaticHousehold(parcel.properties).key,
          );
        const prior = await crm
          .from("estimate_households")
          .select("id")
          .eq("org_id", orgId)
          .eq("parcel_key", parcel.properties.key!)
          .eq("unit_key", assignedUnit ?? automaticHousehold(parcel.properties).key)
          .gt("latest_version", 0)
          .limit(2);
        if (prior.error) throw new Error("Could not check existing estimates.");
        if (prior.data?.length === 1)
          return {
            id: null,
            householdId: prior.data[0]!.id as string,
            parcel,
            inquiry,
            unavailable: false,
          };
      }
      requirePreLeadEstimateGeneration();
      const { data: assignedProperty } = parcel
        ? await context.supabase
            .from("leads")
            .select("id")
            .eq("org_id", orgId)
            .eq("property_key", parcel.properties.key!)
            .eq("property_unit", automaticHousehold(parcel.properties).key)
            .is("deleted_at", null)
            .maybeSingle()
        : { data: null };
      await requireEstimateAccess(context.supabase, context.userId, orgId, true);
      const created = await getSupabaseAdmin()
        .from("property_evaluation_intakes")
        .upsert(
          {
            org_id: orgId,
            origin_key: origin!,
            lead_id: inquiry?.id ?? assignedProperty?.id ?? null,
            parcel_key: parcel?.properties.key ?? null,
            parcel_snapshot: parcel,
          },
          { onConflict: "org_id,origin_key", ignoreDuplicates: true },
        );
      if (created.error) throw new Error("Could not start this property estimate.");
      const saved = await crm
        .from("property_evaluation_intakes")
        .select(intakeColumns)
        .eq("org_id", orgId)
        .eq("origin_key", origin!)
        .single();
      if (saved.error) throw new Error("Could not reopen the estimate. Try again.");
      intake = saved.data as Intake;
    }
    if (!intake) throw new Error("This property estimate is unavailable.");
    if (intake.lead_id && !inquiry) {
      inquiry = await loadInquiry(context.supabase, orgId, intake.lead_id, false);
      if (!inquiry) throw new Error("The associated inquiry is unavailable.");
    }
    return {
      id: intake.id,
      householdId: intake.household_id,
      parcel: intake.parcel_snapshot,
      inquiry,
      unavailable: false,
    };
  });

async function loadInquiry(
  admin: import("@supabase/supabase-js").SupabaseClient,
  orgId: string,
  id: string,
  intakeOnly: boolean,
): Promise<Inquiry | null> {
  const result = await withLeadPlacement((legacy) => {
    let query = admin
      .from("leads")
      .select(inquiryColumns)
      .eq("org_id", orgId)
      .eq("id", id)
      .is("deleted_at", null);
    if (intakeOnly) query = query.or(leadPlacementFilter("inbox", "pending", legacy));
    return query.maybeSingle();
  });
  if (result.error) throw new Error("Could not load the associated inquiry.");
  return result.data as Inquiry | null;
}

export const confirmEvaluationParcel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    org.extend({ id, objectId, key: parcelKey, previousKey: parcelKey.nullable() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    requirePreLeadEstimateGeneration();
    await requireEstimateAccess(context.supabase, context.userId, data.orgId, true);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    await requireEstimateRecord(context.supabase, context.userId, data.orgId, "intake", data.id);
    const parcel = await verifiedParcel(data.objectId, data.key);
    let query = getSupabaseAdmin()
      .from("property_evaluation_intakes")
      .update({
        parcel_key: data.key,
        parcel_snapshot: parcel,
        updated_at: new Date().toISOString(),
      })
      .eq("org_id", data.orgId)
      .eq("id", data.id)
      .is("household_id", null)
      .not("lead_id", "is", null);
    query = data.previousKey
      ? query.eq("parcel_key", data.previousKey)
      : query.is("parcel_key", null);
    const result = await query.select("id").maybeSingle();
    if (result.error || !result.data)
      throw new Error("The estimate changed. Reopen it before selecting a property.");
    return parcel;
  });

export const getActiveEvaluationCount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => org.parse(raw))
  .handler(async ({ data, context }): Promise<{ count: number | null }> => {
    await requireEstimateAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const load = () =>
      crm
        .from("property_evaluation_queue")
        .select("id", { count: "exact", head: true })
        .eq("org_id", data.orgId);
    let result = await load().is("archived_at", null);
    if (result.error?.code === "42703") result = await load();
    if (estimateSchemaUnavailable(result.error)) return { count: null };
    if (result.error) throw new Error("Could not count estimates.");
    return { count: result.count };
  });

export const listPropertyEvaluations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    org
      .extend({
        page: z.number().int().min(1).max(10_000).default(1),
        archived: z.boolean().default(false),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireEstimateAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const load = (legacy: boolean) => {
      const query = crm
        .from("property_evaluation_queue")
        .select("id,status,address,town,label,system,updated_at", { count: "exact" })
        .eq("org_id", data.orgId);
      if (!legacy) {
        if (data.archived) query.not("archived_at", "is", null);
        else query.is("archived_at", null);
      }
      return query
        .order("updated_at", { ascending: false })
        .order("id")
        .range((data.page - 1) * 20, data.page * 20 - 1);
    };
    let result = await load(false);
    if (result.error?.code === "42703") {
      if (data.archived) return { rows: [] as QueueRow[], total: 0, unavailable: true };
      result = await load(true);
    }
    const { data: rows, count, error } = result;
    if (estimateSchemaUnavailable(error))
      return { rows: [] as QueueRow[], total: 0, unavailable: true };
    if (error) throw new Error("Could not load property estimates.");
    return { rows: (rows ?? []) as QueueRow[], total: count ?? 0, unavailable: false };
  });

export const linkExistingPropertyEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => org.extend({ id, householdId: id }).parse(input))
  .handler(async ({ data, context }) => {
    await requireEstimateAccess(context.supabase, context.userId, data.orgId, true);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const admin = getSupabaseAdmin();
    const household = await crm
      .from("estimate_households")
      .select("parcel_key")
      .eq("org_id", data.orgId)
      .eq("id", data.householdId)
      .gt("latest_version", 0)
      .maybeSingle();
    if (household.error || !household.data)
      throw new Error("This household estimate is unavailable.");
    const linked = await getSupabaseAdmin()
      .from("property_evaluation_intakes")
      .update({ household_id: data.householdId, updated_at: new Date().toISOString() })
      .eq("org_id", data.orgId)
      .eq("id", data.id)
      .eq("parcel_key", household.data.parcel_key)
      .not("lead_id", "is", null)
      .or(`household_id.is.null,household_id.eq.${data.householdId}`)
      .select("id")
      .maybeSingle();
    if (linked.error || !linked.data)
      throw new Error("This estimate belongs to a different household or has changed.");
    return { householdId: data.householdId };
  });
