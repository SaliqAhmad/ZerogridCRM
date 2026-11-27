import { requirePreLeadEstimateGeneration } from "@/lib/prelead-estimates";
import { crmUuid } from "@/lib/validation";
import {
  crmReadClient,
  requireEstimateRecord,
  requireLeadRecord,
  requireParcelAssignment,
} from "./record-access.server";
import { canViewFinances } from "./financial-access.server";
import { customerVersion } from "./financial-access";
import { createHash } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  AUTOMATIC_METHOD,
  automaticHousehold,
  buildAutomaticEvaluation,
  type AutomaticPayload,
} from "./automatic-evaluation";
import { fetchAssessorRecord } from "./assessor.server";
import { fetchParcels } from "./parcels.server";
import { getOrgProposalCatalog, getOrgProposalSettings } from "./proposals.server";
import { estimateSchemaUnavailable, requireEstimateAccess } from "./household-estimates.server";
import { loadSavedEvaluationHistory } from "./household-estimates.functions";
import { householdIncomeScreening } from "./household-income-screening";

const org = z.object({ orgId: crmUuid() });
export const getAutomaticEvaluationBrand = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => org.parse(raw))
  .handler(async ({ data, context }) => {
    await requireEstimateAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    return {
      company: (await getOrgProposalSettings(getSupabaseAdmin(), data.orgId, true)).company,
    };
  });
export const getAutomaticEvaluationHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        householdId: crmUuid(),
        page: z.number().int().min(1).max(100000).default(1),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    await requireEstimateAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const result = await loadSavedEvaluationHistory(
      crm,
      data.orgId,
      data.householdId,
      data.page,
      5,
    );
    return (await canViewFinances(context.supabase, context.userId, data.orgId))
      ? result
      : {
          ...result,
          latest: customerVersion(result.latest),
          versions: result.versions.map(customerVersion),
        };
  });

export const generateAutomaticEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        objectId: z.number().int().positive(),
        expectedKey: z.string().min(1).max(250),
        intakeId: crmUuid().optional(),
        householdId: crmUuid().optional(),
        requestId: crmUuid(),
        expectedVersion: z.number().int().min(0),
        recalculate: z.boolean().default(false),
        overrides: z
          .object({
            area: z.number().finite().positive().max(100000).optional(),
            fuel: z.enum(["Gas", "Oil", "Propane", "Electricity"]).optional(),
            type: z.string().trim().min(1).max(100).optional(),
            source: z.string().trim().min(3).max(500),
          })
          .optional(),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    requirePreLeadEstimateGeneration();
    await requireEstimateAccess(context.supabase, context.userId, data.orgId, true);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const admin = getSupabaseAdmin();
    if (data.householdId)
      await requireEstimateRecord(
        context.supabase,
        context.userId,
        data.orgId,
        "household",
        data.householdId,
      );
    else if (data.intakeId)
      await requireEstimateRecord(
        context.supabase,
        context.userId,
        data.orgId,
        "intake",
        data.intakeId,
      );

    // Source data, organization and prices are always resolved on the server.
    const source = await fetchParcels({ mode: "detail", objectId: data.objectId });
    const property = source.collection.features[0];
    if (
      !property ||
      property.properties.key !== data.expectedKey ||
      property.properties.category !== "residential"
    )
      throw new Error("The residential assessment changed. Reopen the estimate.");
    let identity = automaticHousehold(property.properties);
    if (data.intakeId) {
      const { data: intake, error } = await crm
        .from("property_evaluation_intakes")
        .select("lead_id")
        .eq("org_id", data.orgId)
        .eq("id", data.intakeId)
        .maybeSingle();
      if (error || !intake) throw new Error("This assigned inquiry is unavailable.");
      if (intake.lead_id) {
        const { data: linked } = await context.supabase
          .from("leads")
          .select("property_key,property_unit")
          .eq("org_id", data.orgId)
          .eq("id", intake.lead_id)
          .maybeSingle();
        if (linked?.property_key === data.expectedKey && linked.property_unit?.startsWith("unit:"))
          identity = {
            type: "unit",
            unit: linked.property_unit.slice(5),
            key: linked.property_unit,
            label: linked.property_unit.slice(5),
          };
      }
    }

    if (!data.householdId && !data.intakeId)
      await requireParcelAssignment(
        context.supabase,
        context.userId,
        data.orgId,
        data.expectedKey,
        identity.key,
      );
    let lookup = crm
      .from("estimate_households")
      .select("id,parcel_key,unit_key,unit_label,latest_version,archived_at")
      .eq("org_id", data.orgId);
    lookup = data.householdId
      ? lookup.eq("id", data.householdId)
      : lookup.eq("parcel_key", data.expectedKey).eq("unit_key", identity.key);
    const target = await lookup.maybeSingle();
    if (estimateSchemaUnavailable(target.error) || target.error?.code === "42703")
      throw new Error(
        "Estimate storage needs migrations 0010, 0017 and 0018 before automatic saving.",
      );
    if (target.error || (data.householdId && !target.data))
      throw new Error("Could not verify the estimate household.");
    if (target.data?.parcel_key && target.data.parcel_key !== data.expectedKey)
      throw new Error("This estimate belongs to another assessment.");
    if (target.data?.archived_at) throw new Error("Restore this estimate before recalculating.");
    if (data.householdId && target.data?.unit_key.startsWith("unit:")) {
      identity = {
        type: "unit",
        unit: target.data.unit_label,
        key: target.data.unit_key,
        label: target.data.unit_label,
      };
    }
    if (target.data && target.data.unit_key !== identity.key)
      throw new Error(
        "The household scope has changed. Review its unit identifier before automatic recalculation.",
      );
    if (data.intakeId) {
      const intake = await crm
        .from("property_evaluation_intakes")
        .select("parcel_key,household_id,archived_at")
        .eq("org_id", data.orgId)
        .eq("id", data.intakeId)
        .maybeSingle();
      if (
        intake.error ||
        !intake.data ||
        intake.data.parcel_key !== data.expectedKey ||
        intake.data.archived_at ||
        (intake.data.household_id && intake.data.household_id !== target.data?.id)
      )
        throw new Error("The inquiry association changed. Reopen this estimate.");
    }
    const reuse = async (householdId: string, requestId?: string) => {
      let savedQuery = crm
        .from("household_estimate_versions")
        .select("request_id,payload,version")
        .eq("org_id", data.orgId)
        .eq("household_id", householdId)
        .order("version", { ascending: false })
        .limit(1);
      if (requestId) savedQuery = savedQuery.eq("request_id", requestId);
      const saved = await savedQuery.single();
      if (saved.error) throw new Error("Could not reopen the saved estimate.");
      if (data.intakeId) {
        const linked = await admin.rpc("save_automatic_property_evaluation", {
          p_intake_id: data.intakeId,
          p_org_id: data.orgId,
          p_parcel_key: data.expectedKey,
          p_footprint: property.properties.footprint,
          p_unit_key: identity.key,
          p_unit_label: identity.label,
          p_snapshot: property,
          p_payload: saved.data.payload,
          p_actor: context.userId,
          p_request_id: saved.data.request_id,
          p_expected_version: saved.data.version,
        });
        if (estimateSchemaUnavailable(linked.error))
          throw new Error("Apply migration 0021 to enable automatic estimate saving.");
        if (linked.error)
          throw new Error(
            "Could not link the saved estimate to this inquiry. Retry to finish linking.",
          );
      }
      return { householdId, version: Number(saved.data.version), reused: true };
    };
    const replay = await crm
      .from("household_estimate_versions")
      .select("household_id")
      .eq("org_id", data.orgId)
      .eq("request_id", data.requestId)
      .maybeSingle();
    if (replay.error) throw new Error("Could not check whether this estimate was already saved.");
    if (replay.data) {
      if (replay.data.household_id !== target.data?.id)
        throw new Error("This save request belongs to a different household.");
      return reuse(replay.data.household_id, data.requestId);
    }
    if (data.recalculate && (target.data?.latest_version ?? 0) !== data.expectedVersion)
      throw new Error("Another estimate was saved. Refresh before recalculating.");
    if (!data.recalculate && target.data && target.data.latest_version > 0)
      return reuse(target.data.id);
    let previous: AutomaticPayload | undefined;
    if (data.recalculate && target.data) {
      const prior = await crm
        .from("household_estimate_versions")
        .select("payload")
        .eq("org_id", data.orgId)
        .eq("household_id", target.data.id)
        .eq("version", target.data.latest_version)
        .single();
      if (prior.error)
        throw new Error("Could not load prior corrections. Refresh before recalculating.");
      previous = prior.data?.payload as AutomaticPayload;
      const candidate = data.overrides
        ? { ...previous?.corrections, ...data.overrides }
        : previous?.corrections;
      if (candidate)
        data.overrides = z
          .object({
            area: z.number().finite().positive().max(100000).optional(),
            fuel: z.enum(["Gas", "Oil", "Propane", "Electricity"]).optional(),
            type: z.string().trim().min(1).max(100).optional(),
            source: z.string().trim().min(3).max(500),
          })
          .parse(candidate);
    }
    const [assessor, settings, catalog, { default: reference }] = await Promise.all([
      fetchAssessorRecord(property.properties),
      getOrgProposalSettings(admin, data.orgId, true),
      getOrgProposalCatalog(admin, data.orgId, true),
      import("@/data/ma-heating-reference.json"),
    ]);
    const result = buildAutomaticEvaluation(
      data.overrides?.area
        ? {
            ...property,
            properties: {
              ...property.properties,
              residentialArea: data.overrides.area,
              buildingArea: data.overrides.area,
            },
          }
        : property,
      data.overrides
        ? {
            status: "found",
            record: {
              url: assessor.status === "found" ? assessor.record.url : "",
              retrievedAt: new Date().toISOString(),
              sections: data.overrides.area
                ? []
                : assessor.status === "found"
                  ? assessor.record.sections
                  : [],
              media: [],
              heating: [
                {
                  building: "Manually reviewed",
                  fuel:
                    data.overrides.fuel ??
                    (assessor.status === "found" && assessor.record.heating.length === 1
                      ? assessor.record.heating[0]!.fuel
                      : ""),
                  type:
                    data.overrides.type ??
                    (assessor.status === "found" && assessor.record.heating.length === 1
                      ? assessor.record.heating[0]!.type
                      : ""),
                },
              ],
            },
          }
        : assessor,
      catalog,
      settings,
      reference,
      source.retrievedAt,
      identity,
    );
    if (data.overrides) {
      result.corrections = data.overrides;
      result.assessor = assessor;
      result.assumptions.unshift(
        `Manual corrections supplied by the reviewer. Source: ${data.overrides.source}`,
      );
      if (data.overrides.area)
        result.area = {
          value: data.overrides.area,
          source: `Reviewer correction / ${data.overrides.source}`,
        };
      result.property = property;
    }
    if (
      previous?.selectedOptionId &&
      result.options.some((o) => o.id === previous.selectedOptionId)
    ) {
      result.selectedOptionId = previous.selectedOptionId;
      result.inputs.scope = result.options.find((o) => o.id === previous.selectedOptionId)!.name;
    }
    const payload = {
      ...result,
      incomeScreening: householdIncomeScreening(
        property.properties.zip,
        property.properties.town,
        previous?.incomeScreening?.householdSize ?? undefined,
      ),
      pricingVersion: createHash("sha256")
        .update(
          JSON.stringify({
            pricing: result.pricing,
            options: result.options,
            method: result.method,
            reference: result.reference.version,
            rates: result.rates,
          }),
        )
        .digest("hex"),
    };
    const args = {
      p_org_id: data.orgId,
      p_parcel_key: data.expectedKey,
      p_footprint: property.properties.footprint,
      p_unit_key: identity.key,
      p_unit_label: identity.label,
      p_snapshot: property,
      p_payload: payload,
      p_actor: context.userId,
      p_request_id: data.requestId,
      p_expected_version: data.recalculate
        ? data.expectedVersion
        : (target.data?.latest_version ?? 0),
    };
    const saved = await admin.rpc("save_automatic_property_evaluation", {
      ...args,
      p_intake_id: data.intakeId ?? null,
    });
    if (saved.error) {
      if (estimateSchemaUnavailable(saved.error))
        throw new Error("Apply migrations through 0021 to enable automatic estimate saving.");
      if (saved.error.message?.includes("Estimate changed") && !data.recalculate) {
        const concurrent = await crm
          .from("estimate_households")
          .select("id")
          .eq("org_id", data.orgId)
          .eq("parcel_key", data.expectedKey)
          .eq("unit_key", identity.key)
          .gt("latest_version", 0)
          .maybeSingle();
        if (concurrent.data) return reuse(concurrent.data.id);
      }
      throw new Error(
        "Estimate save was not confirmed. Retry to check safely, or refresh if another version was saved.",
      );
    }
    const row = Array.isArray(saved.data) ? saved.data[0] : saved.data;
    if (!row?.household_id)
      throw new Error("Estimate save was not confirmed. Retry using the same request.");
    return { householdId: String(row.household_id), version: Number(row.version), reused: false };
  });

/** Save a choice against authoritative saved prices, without refetching GIS or
 * silently changing calculations. The RPC retains history and checks versions. */
export const selectEstimateOption = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        householdId: crmUuid(),
        optionId: z.string().min(1).max(200).optional(),
        householdSize: z.number().int().min(1).max(50).nullable().optional(),
        expectedVersion: z.number().int().positive(),
        requestId: crmUuid(),
      })
      .refine(
        (value) => value.optionId !== undefined || value.householdSize !== undefined,
        "Choose a system or update household size.",
      )
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    requirePreLeadEstimateGeneration();
    await requireEstimateAccess(context.supabase, context.userId, data.orgId, true);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const admin = getSupabaseAdmin();
    const household = await crm
      .from("estimate_households")
      .select(
        "id,parcel_key,footprint,unit_key,unit_label,parcel_snapshot,latest_version,archived_at",
      )
      .eq("org_id", data.orgId)
      .eq("id", data.householdId)
      .single();
    if (household.error || !household.data) throw new Error("Could not open this estimate.");
    const h = household.data;
    if (h.archived_at) throw new Error("Restore this estimate before updating it.");
    // Read the expected version so retries can replay their original request.
    const prior = await crm
      .from("household_estimate_versions")
      .select("payload")
      .eq("org_id", data.orgId)
      .eq("household_id", h.id)
      .eq("version", data.expectedVersion)
      .single();
    const payload = prior.data?.payload as AutomaticPayload | undefined;
    if (
      prior.error ||
      payload?.method !== AUTOMATIC_METHOD ||
      (data.optionId !== undefined && !payload.options.some((o) => o.id === data.optionId))
    )
      throw new Error("This option is unavailable in the saved estimate.");
    const option = payload.options.find((o) => o.id === data.optionId);
    const saved = await admin.rpc("save_automatic_property_evaluation", {
      p_org_id: data.orgId,
      p_parcel_key: h.parcel_key,
      p_footprint: h.footprint,
      p_unit_key: h.unit_key,
      p_unit_label: h.unit_label,
      p_snapshot: h.parcel_snapshot,
      p_payload: {
        ...payload,
        ...(option
          ? { selectedOptionId: option.id, inputs: { ...payload.inputs, scope: option.name } }
          : {}),
        ...(data.householdSize !== undefined
          ? {
              incomeScreening: householdIncomeScreening(
                payload.property.properties.zip,
                payload.property.properties.town,
                data.householdSize ?? undefined,
              ),
            }
          : {}),
      },
      p_actor: context.userId,
      p_request_id: data.requestId,
      p_expected_version: data.expectedVersion,
      p_intake_id: null,
    });
    if (saved.error)
      throw new Error("The estimate changed or was archived. Refresh before saving your choice.");
    const row = Array.isArray(saved.data) ? saved.data[0] : saved.data;
    if (!row?.household_id) throw new Error("Save was not confirmed. Retry the same request.");
    return { householdId: String(row.household_id), version: Number(row.version) };
  });
