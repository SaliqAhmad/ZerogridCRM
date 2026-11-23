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
import { addressSuggestSchema, parcelQuerySchema, type PropertyProspect } from "./parcels";
import {
  fetchAddressSuggestions,
  suggestParcelTowns,
  fetchMunicipalityOverview,
  fetchTownParcelPage,
  fetchParcels,
  isProspectSchemaMissing,
  requireParcelAccess,
} from "./parcels.server";
import { requireOrgMembership } from "./org.server";
import { assessorTown, type AssessorResult } from "./assessor";
import { fetchAssessorRecord } from "./assessor.server";
import { parcelFuelObservation, storeParcelFuels } from "./parcel-fuel.server";
import { readMapRoads } from "./parcel-scope.server";
import { readTownParcelSnapshot } from "./parcel-town-snapshot.server";
import { queryParcelPilot, readParcelPilot, suggestParcelPilot } from "./parcel-pilot.server";
import { parcelPilotTownId, type TownParcelSnapshot } from "./parcel-town-snapshot";

const orgInput = z.object({ orgId: crmUuid() });
const columns = "id,parcel_key,snapshot,retrieved_at,created_at,lead_id";
export const getParcelMunicipalities = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput.extend({ townId: z.number().int().min(1).max(351).optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    return fetchMunicipalityOverview(data.townId);
  });

export const getTownParcelPage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({
        townId: z.number().int().min(1).max(351),
        after: z.number().int().nonnegative(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    return fetchTownParcelPage(data.townId, data.after);
  });

export const getTownParcelSnapshot = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({
        townId: z.number().int().min(1).max(351),
        wholeTown: z.boolean().optional(),
        spatialOnly: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<TownParcelSnapshot | null> => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    const pilot = data.wholeTown ? null : await readParcelPilot(data.townId);
    if (pilot)
      return {
        spatial: true,
        urls: [],
        version: pilot.version,
        recordCount: pilot.recordCount,
        publishedAt: pilot.publishedAt,
        checkedAt: pilot.publishedAt,
        fiscalYearMin: null,
        fiscalYearMax: null,
      };
    return data.spatialOnly ? null : readTownParcelSnapshot(data.townId);
  });

export const getParcelMapRoads = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({
        bounds: z.tuple([
          z.number().min(-73.6).max(-69.8),
          z.number().min(41).max(43),
          z.number().min(-73.6).max(-69.8),
          z.number().min(41).max(43),
        ]),
        detail: z.boolean(),
      })
      .refine(
        ({ bounds: [w, s, e, n], detail }) =>
          e > w && n > s && e - w <= (detail ? 0.36 : 1.2) && n - s <= (detail ? 0.36 : 0.9),
      )
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    return readMapRoads(data.bounds, data.detail);
  });

export const suggestParcelAddresses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => orgInput.extend({ search: addressSuggestSchema }).parse(input))
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    await crmReadClient(context.supabase, context.userId, data.orgId);
    if (data.search.includeTowns) {
      const towns = await suggestParcelTowns(data.search.text).catch(() => []);
      if (towns.length) return towns;
    }
    return (
      (await suggestParcelPilot(data.search.town, data.search.text)) ??
      fetchAddressSuggestions(data.search)
    );
  });
export const getPropertyProspect = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => orgInput.extend({ key: z.string().min(1).max(250) }).parse(input))
  .handler(async ({ data, context }): Promise<{ prospect: PropertyProspect | null }> => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const { data: row, error } = await crm
      .from("property_prospects")
      .select(columns)
      .eq("org_id", data.orgId)
      .eq("parcel_key", data.key)
      .maybeSingle();
    if (error && !isProspectSchemaMissing(error)) throw new Error("Could not check saved property");
    return { prospect: (row as PropertyProspect | null) ?? null };
  });
export const queryParcels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({
        query: parcelQuerySchema,
        townId: z.number().int().min(1).max(351).optional(),
        fullAssessments: z.boolean().optional(),
        snapshotVersion: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    await crmReadClient(context.supabase, context.userId, data.orgId);
    const pilotTown =
      data.query.mode === "search" ? parcelPilotTownId(data.query.town) : data.townId;
    if (pilotTown) {
      const stored = await queryParcelPilot(
        pilotTown,
        data.query,
        data.fullAssessments,
        data.snapshotVersion,
      );
      if (stored) return stored;
    }
    if (data.snapshotVersion)
      throw new Error("The saved parcel map changed. Retry to reload its blocks.");
    return fetchParcels(data.query, data.townId);
  });

export const getParcelAssessorRecord = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({ objectId: z.number().int().positive(), expectedKey: z.string().min(1).max(250) })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<AssessorResult> => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const result = await fetchParcels({ mode: "detail", objectId: data.objectId });
    const parcel = result.collection.features[0]?.properties;
    if (!parcel || parcel.key !== data.expectedKey || !assessorTown(parcel.townId))
      return { status: "unmatched" };
    const assessor = await fetchAssessorRecord(parcel);
    const observation = parcelFuelObservation(parcel.key, assessor);
    if (observation && parcel.category === "residential")
      await storeParcelFuels([observation]).catch(() => undefined);
    return assessor;
  });

export const listPropertyProspects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput.extend({ page: z.number().int().min(1).default(1) }).parse(input),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ prospects: PropertyProspect[]; unavailable: boolean; total: number }> => {
      await requireParcelAccess(context.supabase, context.userId, data.orgId);
      const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
      const {
        data: rows,
        error,
        count,
      } = await crm
        .from("property_prospects")
        .select(columns, { count: "exact" })
        .eq("org_id", data.orgId)
        .order("created_at", { ascending: false })
        .range((data.page - 1) * 50, data.page * 50 - 1);
      if (error) {
        if (isProspectSchemaMissing(error)) return { prospects: [], unavailable: true, total: 0 };
        throw new Error("Could not load saved properties");
      }
      return {
        prospects: (rows ?? []) as PropertyProspect[],
        unavailable: false,
        total: count ?? 0,
      };
    },
  );

export const savePropertyProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({ objectId: z.number().int().positive(), expectedKey: z.string().min(1).max(250) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId, true);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    // Never trust browser-supplied ownership, values or geometry.
    const result = await fetchParcels({ mode: "detail", objectId: data.objectId });
    const feature = result.collection.features[0];
    if (!feature?.properties.key)
      throw new Error(
        "This record has no complete assessment identifier and cannot be saved safely",
      );
    if (feature.properties.key !== data.expectedKey)
      throw new Error("The source record changed. Refresh the map and select this property again.");
    await requireParcelAssignment(
      context.supabase,
      context.userId,
      data.orgId,
      feature.properties.key,
      "single",
    );
    const { error } = await getSupabaseAdmin().from("property_prospects").upsert(
      {
        org_id: data.orgId,
        parcel_key: feature.properties.key,
        snapshot: feature,
        retrieved_at: result.retrievedAt,
        created_by: context.userId,
      },
      { onConflict: "org_id,parcel_key", ignoreDuplicates: true },
    );
    if (error)
      throw new Error(
        isProspectSchemaMissing(error)
          ? "Saving properties is not set up in this workspace yet"
          : "Could not save this property",
      );
    return { ok: true };
  });

export const removePropertyProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => orgInput.extend({ id: crmUuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId, true);
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    const visible = await crm
      .from("property_prospects")
      .select("id")
      .eq("org_id", data.orgId)
      .eq("id", data.id)
      .maybeSingle();
    if (visible.error || !visible.data) throw new Error("Saved property unavailable.");
    const { data: row, error } = await getSupabaseAdmin()
      .from("property_prospects")
      .delete()
      .eq("org_id", data.orgId)
      .eq("id", data.id)
      .select("id")
      .maybeSingle();
    if (error || !row)
      throw new Error("Could not remove this saved property. Refresh and try again.");
    return { ok: true };
  });

export const linkPropertyLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput.extend({ id: crmUuid(), leadId: crmUuid().nullable() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId, true, "leads.edit");
    const crm = await crmReadClient(context.supabase, context.userId, data.orgId);
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "leads.edit");
    if (data.leadId) {
      const { data: lead, error } = await context.supabase
        .from("leads")
        .select("id")
        .eq("org_id", data.orgId)
        .eq("id", data.leadId)
        .is("deleted_at", null)
        .maybeSingle();
      if (error || !lead) throw new Error("Choose an active lead from this workspace");
    }
    const visible = await crm
      .from("property_prospects")
      .select("id")
      .eq("org_id", data.orgId)
      .eq("id", data.id)
      .maybeSingle();
    if (visible.error || !visible.data) throw new Error("Saved property unavailable.");
    const { data: row, error } = await getSupabaseAdmin()
      .from("property_prospects")
      .update({ lead_id: data.leadId })
      .eq("org_id", data.orgId)
      .eq("id", data.id)
      .select("id")
      .maybeSingle();
    if (error || !row) throw new Error("Could not link this property");
    return { ok: true };
  });
