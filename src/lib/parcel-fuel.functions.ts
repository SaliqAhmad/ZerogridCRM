import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { crmUuid } from "./validation";
import { requireOrgMembership } from "./org.server";
import { requireParcelAccess } from "./parcels.server";
import { assessorTown } from "./assessor";
import { fetchAssessorRecord } from "./assessor.server";
import { normalizeParcelResponse, parcelQueryParams, PARCEL_SERVICE } from "./parcels";
import {
  parcelFuelObservation,
  readParcelFuels,
  readTownParcelFuels,
  storeParcelFuels,
} from "./parcel-fuel.server";

const input = z.object({ orgId: crmUuid() });
const parcelKey = z.string().min(1).max(250);

export const listParcelFuels = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => input.extend({ keys: z.array(parcelKey).max(500) }).parse(raw))
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    return readParcelFuels([...new Set(data.keys)]);
  });

export const listTownParcelFuels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    input.extend({ townId: z.number().int().min(1).max(351) }).parse(raw),
  )
  .handler(async ({ data, context }) => {
    await requireParcelAccess(context.supabase, context.userId, data.orgId);
    return readTownParcelFuels(data.townId);
  });

export const checkParcelFuels = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    input
      .extend({
        parcels: z
          .array(
            z.object({
              objectId: z.number().int().positive(),
              key: parcelKey,
            }),
          )
          .min(1)
          .max(4),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    const parcels = [...new Map(data.parcels.map((parcel) => [parcel.key, parcel])).values()];
    const existing = await readParcelFuels(parcels.map(({ key }) => key));
    if (existing.unavailable)
      throw new Error("Apply migration 0031 to check assessor heating fuel.");
    const checked = new Map(existing.rows.map((row) => [row.parcel_key, row]));
    const pending = parcels.filter(({ key }) => {
      const row = checked.get(key);
      const ttl = row?.fuel === "unknown" ? 1 : 30;
      return !row || Date.now() - Date.parse(row.checked_at) >= ttl * 86_400_000;
    });
    if (!pending.length) return { rows: existing.rows, unavailableCount: 0 };

    const params = parcelQueryParams();
    params.set("objectIds", [...new Set(pending.map(({ objectId }) => objectId))].join(","));
    const response = await fetch(`${PARCEL_SERVICE}/query?${params}`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("Could not verify the selected properties with MassGIS.");
    const verified = new Map(
      normalizeParcelResponse(await response.json()).collection.features.map(({ properties }) => [
        properties.objectId,
        properties,
      ]),
    );
    const observations = await Promise.all(
      pending.map(async ({ objectId, key }) => {
        const parcel = verified.get(objectId);
        if (
          parcel?.key !== key ||
          parcel.category !== "residential" ||
          !assessorTown(parcel.townId)
        )
          return null;
        return parcelFuelObservation(key, await fetchAssessorRecord(parcel));
      }),
    );
    const rows = observations.flatMap((row) => (row ? [row] : []));
    await storeParcelFuels(rows);
    for (const row of rows) {
      if (row.fuel !== "unknown" || !checked.has(row.parcel_key)) checked.set(row.parcel_key, row);
    }
    return { rows: [...checked.values()], unavailableCount: observations.length - rows.length };
  });
