import { MAX_VIEW_CELLS } from "./parcel-cells";
import { packViewport } from "./parcel-viewport";
import { parcelKeyFilter } from "./parcel-crm-filter";
import { normalizeStreet } from "./parcel-scope";
import { crmUuid } from "@/lib/validation";
import {
  crmReadClient,
  crmReadClientForMember,
  requireAssignedCrmAccessReady,
  requireEstimateRecord,
  requireLeadRecord,
  requireParcelAssignment,
} from "./record-access.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  boundsSchema,
  addressSuggestSchema,
  parcelQuerySchema,
  searchLocation,
  type AddressSuggestion,
  type PropertyCardPage,
  type PropertyProspect,
} from "./parcels";
import { mapLabel } from "./parcel-map-view";
import {
  fetchAddressSuggestions,
  suggestParcelTowns,
  fetchMunicipalityOverview,
  fetchTownParcelPage,
  fetchParcelTownDirectory,
  fetchParcels,
  findMunicipalityByPoint,
  fetchUniqueParcelsByKeys,
  isProspectSchemaMissing,
  requireParcelAccess,
} from "./parcels.server";
import { requireOrgMembership } from "./org.server";
import { assessorTown, type AssessorResult } from "./assessor";
import { fetchAssessorRecord } from "./assessor.server";
import {
  parcelFuelObservation,
  storeParcelFuels,
  withPropertyCardDetails,
  withSavedParcelAssessment,
} from "./parcel-fuel.server";
import { readMapRoads } from "./parcel-scope.server";
import {
  readStoredStreet,
  readStoredPropertyCatalog,
  readStoredCardParcel,
  readStoredPropertyCardPage,
  readStoredExactProperty,
  readStoredAssessmentByKey,
  readTownParcelSnapshot,
} from "./parcel-town-snapshot.server";
import {
  queryParcelPilot,
  readParcelPilot,
  readParcelOutlines,
  snapshotPointWithFallback,
  suggestParcelPilot,
} from "./parcel-pilot.server";
import {
  LOWELL_PARCEL_TOWN_ID,
  parcelPilotTownId,
  type TownParcelSnapshot,
} from "./parcel-town-snapshot";

import { compressDirectory, cachedLiveViewport } from "./parcel-transfer.server";

const orgInput = z.object({ orgId: crmUuid() });
const townIdInput = z.number().int().min(1).max(351);
const snapshotVersionInput = z.string().regex(/^[a-f0-9]{64}$/);
const propertyCardPageInput = orgInput.extend({
  townId: townIdInput,
  text: z.string().trim().max(160),
  offset: z.number().int().nonnegative(),
  summaryOnly: z.boolean().optional(),
});
const columns = "id,parcel_key,snapshot,retrieved_at,created_at,lead_id";
export const getPropertyCardTowns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => orgInput.parse(input))
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    return fetchParcelTownDirectory();
  });

export const getPropertyCards = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => propertyCardPageInput.parse(input))
  .handler(async ({ data, context }): Promise<PropertyCardPage> => {
    const { access } = await requireParcelAccess(context.supabase, context.userId, data.orgId);
    if (data.summaryOnly) {
      if (access.role !== "admin") throw new Error("Administrator access required.");
      const page = await readStoredPropertyCardPage(data.townId, data.text, data.offset, true);
      if (!page) throw new Error("The saved property catalog is unavailable.");
      return page;
    }
    return withPropertyCardDetails(
      readStoredPropertyCardPage(data.townId, data.text, data.offset, true),
      data.townId,
    );
  });

export const getExactPropertyParcel = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput.extend({ townId: townIdInput, text: z.string().trim().min(3).max(160) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    return readStoredExactProperty(data.townId, data.text);
  });

export const getPropertyCardParcel = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({
        townId: townIdInput,
        objectId: z.number().int().positive(),
        version: snapshotVersionInput,
        chunk: z.number().int().nonnegative(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    const feature = await readStoredCardParcel(
      data.townId,
      data.version,
      data.chunk,
      data.objectId,
    );
    if (!feature)
      throw new Error("This saved parcel is unavailable. Try the property search again.");
    return withSavedParcelAssessment(feature, data.version, data.chunk);
  });

export const getSavedAssessmentParcel = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({
        townId: townIdInput,
        key: z.string().min(1).max(250),
        objectId: z.number().int().positive(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    const match = await readStoredAssessmentByKey(data.townId, data.key, data.objectId);
    if (match) return withSavedParcelAssessment(match.feature, match.version, match.chunk);
    // Restored cells omit owner information. Never substitute another unit or a recycled ObjectID.
    const pilot = await queryParcelPilot(data.townId, { mode: "detail", objectId: data.objectId });
    return (
      pilot?.collection.features.find(
        ({ properties: p }) =>
          p.objectId === data.objectId && p.key === data.key && p.townId === data.townId,
      ) ?? null
    );
  });

export const getCompactMunicipalities = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => orgInput.parse(input))
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    return compressDirectory(JSON.stringify(await fetchMunicipalityOverview()));
  });

export const getParcelMunicipalities = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => orgInput.extend({ townId: townIdInput.optional() }).parse(input))
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    return fetchMunicipalityOverview(data.townId);
  });

export const getTownParcelPage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({
        townId: townIdInput,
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
        townId: townIdInput,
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
  .handler(async ({ data, context }): Promise<AddressSuggestion[]> => {
    const { access } = await requireParcelAccess(context.supabase, context.userId, data.orgId);
    await requireAssignedCrmAccessReady(context.supabase, access);
    const location = searchLocation(data.search.text);
    const pointTown =
      !location?.town && data.search.center
        ? await findMunicipalityByPoint(data.search.center, AbortSignal.timeout(4_000)).catch(
            () => null,
          )
        : null;
    const resolvedTown = location?.town ?? pointTown?.name ?? data.search.town;
    if (data.search.includeTowns) {
      const towns = await suggestParcelTowns(data.search.text).catch(() => []);
      if (towns.length) return towns;
      if (resolvedTown) {
        const town =
          pointTown ??
          (resolvedTown.trim().toLowerCase() === "lowell"
            ? { id: LOWELL_PARCEL_TOWN_ID, name: "Lowell" }
            : (await fetchParcelTownDirectory().catch(() => [])).find(
                ({ name }) => name.toLowerCase() === resolvedTown.toLowerCase(),
              ));
        if (town) {
          const input = location?.query ?? data.search.text;
          if (!/^\d/.test(input.trim())) {
            const stored = await readStoredPropertyCatalog(town.id).catch(() => null);
            const streets = [
              ...new Set(
                (stored?.rows ?? [])
                  .map((row) => normalizeStreet(row[3]))
                  .filter((street) => street && street.startsWith(normalizeStreet(input))),
              ),
            ]
              .sort()
              .slice(0, 8);
            if (streets.length)
              return streets.map((street) => ({
                text: `${mapLabel(street)}, ${mapLabel(town.name)}, MA`,
                magicKey: `monthly-parcels:street:${street}`,
              }));
          }
          const catalog = await readStoredPropertyCardPage(
            town.id,
            location?.query ?? data.search.text,
            0,
            true,
          );
          if (catalog?.cards.length)
            return [...new Set(catalog.cards.map(({ properties }) => properties.address))]
              .slice(0, 8)
              .map((address) => ({
                text: `${mapLabel(address)}, ${mapLabel(town.name)}, MA`,
                magicKey: `monthly-parcels:${address}`,
              }));
        }
      }
    }
    const pilot = await suggestParcelPilot(resolvedTown, data.search.text);
    if (pilot?.length) return pilot;
    const townMatches = await fetchAddressSuggestions({
      town: resolvedTown,
      text: data.search.text,
    });
    if (townMatches.length || !resolvedTown || location?.town) return townMatches;
    return fetchAddressSuggestions({ town: "", text: data.search.text });
  });
export const getPropertyProspect = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => orgInput.extend({ key: z.string().min(1).max(250) }).parse(input))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ prospect: PropertyProspect | null; unavailable: boolean }> => {
      const { access } = await requireParcelAccess(context.supabase, context.userId, data.orgId);
      const crm = await crmReadClientForMember(context.supabase, access);
      const { data: row, error } = await crm
        .from("property_prospects")
        .select(columns)
        .eq("org_id", data.orgId)
        .eq("parcel_key", data.key)
        .maybeSingle();
      if (error) {
        if (isProspectSchemaMissing(error)) return { prospect: null, unavailable: true };
        throw new Error("Could not check saved property");
      }
      return { prospect: (row as PropertyProspect | null) ?? null, unavailable: false };
    },
  );
export const getNearbyParcels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({
        townId: townIdInput,
        bounds: boundsSchema,
        knownVersion: snapshotVersionInput.optional(),
        cached: z
          .array(
            z
              .number()
              .int()
              .min(0)
              .max(MAX_VIEW_CELLS - 1),
          )
          .max(MAX_VIEW_CELLS)
          .optional(),
        preload: z.boolean().optional(),
        outlines: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { access } = await requireParcelAccess(context.supabase, context.userId, data.orgId);
    await requireAssignedCrmAccessReady(context.supabase, access);
    const query = {
      mode: "viewport",
      bounds: data.bounds,
      category: "residential",
    } as const;
    const viewport = async () => {
      const stored = await queryParcelPilot(data.townId, query, true, undefined, {
        knownVersion: data.knownVersion,
        cached: data.cached,
      }).catch(() => null);
      if (!stored && data.preload) throw new Error("No snapshot available for preloading.");
      if (stored) return packViewport(stored);
      const key = JSON.stringify([data.orgId, context.userId, data.townId, data.bounds]);
      return cachedLiveViewport(key, async () => {
        const result = await fetchParcels(query, data.townId);
        return { payload: packViewport(result), complete: !result.truncated };
      });
    };
    if (
      data.townId === LOWELL_PARCEL_TOWN_ID &&
      data.outlines &&
      !data.preload &&
      !data.cached?.length &&
      process.env["PARCEL_VECTOR_TILES"] === "1"
    ) {
      // Let a warm viewport finish before starting any extra storage reads.
      const full = viewport();
      const outlines = Promise.race([
        full.then(
          () => false,
          () => false,
        ),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 75)),
      ])
        .then((pending) => (pending ? readParcelOutlines(data.townId, data.bounds) : []))
        .catch(() => []);
      return { outlines, viewport: full };
    }
    return viewport();
  });

export const queryParcels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({
        query: parcelQuerySchema,
        townId: townIdInput.optional(),
        pointTownHint: z.literal(LOWELL_PARCEL_TOWN_ID).optional(),
        fullAssessments: z.boolean().optional(),
        snapshotVersion: snapshotVersionInput.optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { access } = await requireParcelAccess(context.supabase, context.userId, data.orgId);
    await requireAssignedCrmAccessReady(context.supabase, access);
    if (
      data.query.mode === "point" &&
      (data.townId ?? data.pointTownHint) === LOWELL_PARCEL_TOWN_ID &&
      !data.snapshotVersion
    ) {
      // A hint selects a local snapshot. The live fallback retains statewide coverage.
      return snapshotPointWithFallback(
        () => queryParcelPilot(LOWELL_PARCEL_TOWN_ID, data.query),
        () => fetchParcels(data.query, data.townId),
      );
    }
    if (
      data.query.mode === "search" &&
      data.query.field === "address" &&
      !/^\d/.test(data.query.term.trim())
    ) {
      const townId =
        data.query.town.trim().toLowerCase() === "lowell"
          ? LOWELL_PARCEL_TOWN_ID
          : (parcelPilotTownId(data.query.town) ??
            (await fetchParcelTownDirectory().catch(() => [])).find(
              (town) =>
                town.name.toLowerCase() === (data.query as { town: string }).town.toLowerCase(),
            )?.id);
      if (townId) {
        const street = await readStoredStreet(townId, data.query.term).catch(() => null);
        if (street) return street;
      }
    }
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
      .extend({
        objectId: z.number().int().positive(),
        expectedKey: z.string().min(1).max(250),
        location: z
          .object({
            townId: townIdInput,
            address: z.string().trim().min(1).max(160),
          })
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<AssessorResult> => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    const snapshot = data.location
      ? await readStoredExactProperty(data.location.townId, data.location.address).catch(() => null)
      : null;
    const parcel =
      snapshot?.properties.key === data.expectedKey &&
      snapshot.properties.objectId === data.objectId
        ? snapshot.properties
        : (await fetchParcels({ mode: "detail", objectId: data.objectId })).collection.features[0]
            ?.properties;
    if (!parcel || parcel.key !== data.expectedKey || !assessorTown(parcel.townId))
      return { status: "unmatched" };
    const assessor = await fetchAssessorRecord(parcel);
    if (assessor.status === "found" && parcel.category === "residential") {
      const observation = parcelFuelObservation(parcel.key, assessor);
      if (observation && (await storeParcelFuels([observation]).catch(() => false)))
        return { ...assessor, savedFuel: observation };
    }
    return assessor;
  });

export const listPropertyProspects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    orgInput
      .extend({
        page: z.number().int().min(1).default(1),
        residentialOnly: z.boolean().optional(),
        mine: z.boolean().optional(),
        countOnly: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ prospects: PropertyProspect[]; unavailable: boolean; total: number }> => {
      const { access } = await requireParcelAccess(context.supabase, context.userId, data.orgId);
      const crm = await crmReadClientForMember(context.supabase, access);
      let query = crm
        .from("property_prospects")
        .select(columns, { count: "exact", head: data.countOnly === true })
        .eq("org_id", data.orgId);
      if (data.mine) {
        const keys: string[] = [];
        for (let offset = 0; ; offset += 500) {
          const page = await context.supabase
            .from("leads")
            .select("property_key")
            .eq("org_id", data.orgId)
            .eq("assigned_to", context.userId)
            .is("deleted_at", null)
            .not("property_key", "is", null)
            .order("id")
            .range(offset, offset + 499);
          if (page.error) throw new Error("Could not load your saved assignments.");
          keys.push(
            ...(page.data ?? []).flatMap((row) => (row.property_key ? [row.property_key] : [])),
          );
          if ((page.data?.length ?? 0) < 500) break;
        }
        if (!keys.length) return { prospects: [], unavailable: false, total: 0 };
        query = query.filter("parcel_key", "in", parcelKeyFilter([...new Set(keys)]));
      }
      if (data.residentialOnly) query = query.eq("snapshot->properties->>category", "residential");
      const {
        data: rows,
        error,
        count,
      } = await query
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
    // Never trust browser-supplied ownership, values or geometry.
    const [, currentParcels] = await Promise.all([
      requireParcelAssignment(
        context.supabase,
        context.userId,
        data.orgId,
        data.expectedKey,
        "single",
      ),
      fetchUniqueParcelsByKeys([data.expectedKey]),
    ]);
    const feature = currentParcels.get(data.expectedKey);
    if (!feature || feature.properties.key !== data.expectedKey)
      throw new Error("The source record changed. Refresh the map and select this property again.");
    const savedProperties = getSupabaseAdmin().from("property_prospects");
    const { data: inserted, error } = await savedProperties
      .upsert(
        {
          org_id: data.orgId,
          parcel_key: feature.properties.key,
          snapshot: feature,
          retrieved_at: new Date().toISOString(),
          created_by: context.userId,
        },
        { onConflict: "org_id,parcel_key", ignoreDuplicates: true },
      )
      .select(columns)
      .maybeSingle();
    if (error)
      throw new Error(
        isProspectSchemaMissing(error)
          ? "Saving properties is not set up in this workspace yet"
          : "Could not save this property",
      );
    if (inserted) return { ok: true, prospect: inserted as PropertyProspect };
    const { data: existing, error: lookupError } = await savedProperties
      .select(columns)
      .eq("org_id", data.orgId)
      .eq("parcel_key", data.expectedKey)
      .maybeSingle();
    if (lookupError || !existing)
      throw new Error("Could not confirm the saved property. Refresh the map and try again.");
    return { ok: true, prospect: existing as PropertyProspect };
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
