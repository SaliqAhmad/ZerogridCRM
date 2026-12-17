import { requirePreLeadEstimateGeneration } from "@/lib/prelead-estimates";
import { crmUuid } from "@/lib/validation";
import {
  crmReadClient,
  crmReadClientForMember,
  requireEstimateRecord,
  requireLeadRecord,
  requireParcelAssignment,
} from "./record-access.server";
import { canViewFinances } from "./financial-access.server";
import { customerSettings, customerCatalog, customerVersion } from "./financial-access";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { getOrgProposalCatalog, getOrgProposalSettings } from "./proposals.server";
import { loadActivityProfiles, activityActorProfile } from "./activity-actors.server";
import { requireParcelAccess } from "./parcels.server";
import {
  estimateInputsSchema,
  type SavedEvaluationVersion,
  isManualEstimate,
  type TrackedHousehold,
} from "./household-estimates";
import { unitKey } from "./properties/household";
import {
  estimateSchemaUnavailable,
  prepareEstimate,
  requireEstimateAccess,
} from "./household-estimates.server";

const org = z.object({ orgId: crmUuid() });
const page = z.number().int().min(1).max(100000).default(1);
const householdColumns =
  "id,parcel_key,footprint,unit_key,unit_label,latest_version,updated_at,parcel_snapshot";
export const getEstimateOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => org.parse(input))
  .handler(async ({ data, context }) => {
    await requireEstimateAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const admin = getSupabaseAdmin();
    const { error } = await crm
      .from("estimate_households")
      .select("id")
      .eq("org_id", data.orgId)
      .limit(1);
    if (estimateSchemaUnavailable(error))
      return { unavailable: true as const, catalog: null, settings: null };
    if (error) throw new Error("Could not check estimate storage");
    const [catalog, settings] = await Promise.all([
      getOrgProposalCatalog(admin, data.orgId, true),
      getOrgProposalSettings(admin, data.orgId, true),
    ]);
    const financial = await canViewFinances(context.supabase, context.userId, data.orgId);
    return {
      unavailable: false as const,
      catalog: financial ? catalog : customerCatalog(catalog, settings),
      settings: financial ? settings : customerSettings(settings),
    };
  });

export const listEvaluatedHouseholds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    org.extend({ page, parcelKey: z.string().min(1).max(250).optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    let query = crm
      .from("estimate_households")
      .select(householdColumns, { count: "exact" })
      .eq("org_id", data.orgId)
      .gt("latest_version", 0);
    if (data.parcelKey) query = query.eq("parcel_key", data.parcelKey);
    const {
      data: rows,
      count,
      error,
    } = await query
      .order("updated_at", { ascending: false })
      .order("id")
      .range((data.page - 1) * 20, data.page * 20 - 1);
    if (estimateSchemaUnavailable(error))
      return { households: [] as TrackedHousehold[], total: 0, unavailable: true };
    if (error) throw new Error("Could not load evaluated households");
    return {
      households: (rows ?? []) as TrackedHousehold[],
      total: count ?? 0,
      unavailable: false,
    };
  });

export type EstimateMapStatus = {
  footprint: string;
  household_count: number;
  recalculated: boolean;
};
export const getHouseholdEstimateTarget = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    org
      .extend({ parcelKey: z.string().min(1).max(250), unit: z.string().min(1).max(100) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireEstimateAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const { data: row, error } = await crm
      .from("estimate_households")
      .select(householdColumns)
      .eq("org_id", data.orgId)
      .eq("parcel_key", data.parcelKey)
      .eq("unit_key", data.unit)
      .maybeSingle();
    if (estimateSchemaUnavailable(error))
      return { household: null as TrackedHousehold | null, unavailable: true };
    if (error) throw new Error("Could not check this household's latest version");
    return { household: row as TrackedHousehold | null, unavailable: false };
  });
export const getEstimateMapStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    org.extend({ footprints: z.array(z.string().min(1).max(250)).max(5000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { access } = await requireParcelAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClientForMember(context.supabase, access);
    if (!data.footprints.length) return { statuses: [] as EstimateMapStatus[], unavailable: false };
    const { data: rows, error } = await crm.rpc("crm_estimate_map_status", {
      p_org: data.orgId,
      p_footprints: [...new Set(data.footprints)],
    });
    if (estimateSchemaUnavailable(error))
      return { statuses: [] as EstimateMapStatus[], unavailable: true };
    if (error) throw new Error("Could not load map estimate indicators");
    return { statuses: (rows ?? []) as EstimateMapStatus[], unavailable: false };
  });

export const getEstimateHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => org.extend({ householdId: crmUuid(), page }).parse(input))
  .handler(async ({ data, context }) => {
    await requireEstimateAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    let result = await loadSavedEvaluationHistory(crm, data.orgId, data.householdId, data.page);
    if (!(await canViewFinances(context.supabase, context.userId, data.orgId)))
      result = {
        ...result,
        latest: customerVersion(result.latest),
        versions: result.versions.map(customerVersion),
      };
    if (!isManualEstimate(result.latest))
      throw new Error("Open the property estimate page to review this automatic estimate.");
    return { ...result, latest: result.latest, versions: result.versions.filter(isManualEstimate) };
  });

export async function loadSavedEvaluationHistory(
  admin: import("@supabase/supabase-js").SupabaseClient,
  orgId: string,
  householdId: string,
  page = 1,
  pageSize = 20,
) {
  const { data: parent, error: parentError } = await admin
    .from("estimate_households")
    .select(householdColumns)
    .eq("org_id", orgId)
    .eq("id", householdId)
    .maybeSingle();
  if (parentError || !parent) throw new Error("Household history is unavailable in this workspace");
  const household = parent as TrackedHousehold;
  const columns = "id,household_id,version,created_at,created_by,payload";
  const [history, latestResult] = await Promise.all([
    admin
      .from("household_estimate_versions")
      .select(columns, { count: "exact" })
      .eq("org_id", orgId)
      .eq("household_id", household.id)
      .order("version", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1),
    admin
      .from("household_estimate_versions")
      .select(columns)
      .eq("org_id", orgId)
      .eq("household_id", household.id)
      .eq("version", household.latest_version)
      .single(),
  ]);
  if (history.error || latestResult.error) throw new Error("Could not load estimate versions");
  type StoredVersion = Omit<SavedEvaluationVersion, "author" | "authorAvatarPath">;
  const rows = [...(history.data ?? []), latestResult.data] as StoredVersion[];
  const actors = await loadActivityProfiles(
    admin,
    rows.map((r) => r.created_by),
  );
  const withAuthor = (r: StoredVersion): SavedEvaluationVersion => {
    const author = activityActorProfile(actors, r.created_by, "Former member");
    return { ...r, author: author.name, authorAvatarPath: author.avatarPath };
  };
  return {
    household,
    versions: rows.slice(0, -1).map(withAuthor),
    latest: withAuthor(rows[rows.length - 1]!),
    total: history.count ?? 0,
  };
}

export const generateHouseholdEstimate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    org
      .extend({
        objectId: z.number().int().positive(),
        expectedKey: z.string().min(1).max(250),
        requestId: crmUuid(),
        intakeId: crmUuid().optional(),
        expectedVersion: z.number().int().min(0),
        inputs: estimateInputsSchema,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    requirePreLeadEstimateGeneration();
    await requireEstimateAccess(context.supabase, context.userId, data.orgId, true);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const admin = getSupabaseAdmin();
    if (data.intakeId)
      await requireEstimateRecord(
        context.supabase,
        context.userId,
        data.orgId,
        "intake",
        data.intakeId,
      );
    else
      await requireParcelAssignment(
        context.supabase,
        context.userId,
        data.orgId,
        data.expectedKey,
        unitKey(data.inputs.householdType, data.inputs.unit),
      );
    const prepared = await prepareEstimate(admin, data);
    const args = {
      p_org_id: data.orgId,
      p_parcel_key: data.expectedKey,
      p_footprint: prepared.property.properties.footprint,
      p_unit_key: prepared.unit,
      p_unit_label: data.inputs.householdType === "unit" ? data.inputs.unit : "Single household",
      p_snapshot: prepared.property,
      p_payload: prepared.payload,
      p_actor: context.userId,
      p_request_id: data.requestId,
      p_expected_version: data.expectedVersion,
    };
    const { data: row, error } = data.intakeId
      ? await admin.rpc("finish_property_evaluation", { ...args, p_intake_id: data.intakeId })
      : await admin.rpc("append_household_estimate", args);
    if (error) {
      if (estimateSchemaUnavailable(error))
        throw new Error(
          data.intakeId
            ? "Estimate storage is not enabled. Apply migrations 0010 and 0017 before saving."
            : "Estimate storage is not enabled. Apply migration 0010 before generating estimates.",
        );
      if (error.message?.includes("Estimate changed"))
        throw new Error(
          "Another estimate was saved. Refresh household history and review the latest inputs before retrying.",
        );
      if (
        error.message?.includes("Evaluation property changed") ||
        error.message?.includes("Evaluation household changed")
      )
        throw new Error("The linked household changed. Reopen the estimate before saving.");
      throw new Error(
        "The estimate was not confirmed saved. Retry the same submission to check safely.",
      );
    }
    const result = (Array.isArray(row) ? row[0] : row) as {
      household_id: string;
      version: number;
    } | null;
    if (!result?.household_id)
      throw new Error("Estimate save could not be confirmed. Retry the same submission.");
    return { householdId: result.household_id, version: result.version };
  });
