import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { z } from "zod";
import { assessorTown } from "./assessor";
import { fetchAssessorRecord } from "./assessor.server";
import { parcelFuelObservation, readTownParcelFuels, storeParcelFuels } from "./parcel-fuel.server";
import { TOWN_PARCEL_BUCKET } from "./parcel-town-snapshot";
import { readStoredPropertyCatalog } from "./parcel-town-snapshot.server";
import {
  readCardSupplement,
  saveCardSupplement,
  type CardSupplement,
} from "./property-card-supplements";
import { isUnbuiltParcel } from "./parcel-fuel";
import { saveMunicipalAssessment } from "./property-assessment-store.server";

const assessmentKey = z.tuple([z.number(), z.string().min(1), z.string().min(1)]);
export async function backfillTownAssessorFuel(
  townId: number,
  addresses?: readonly string[],
  batchLimit = 8,
) {
  if (!assessorTown(townId)) return { status: "no supported assessor source" } as const;
  const bucket = getSupabaseAdmin().storage.from(TOWN_PARCEL_BUCKET);
  const path = `fuel-progress/v1/${townId}.txt`;
  const [stored, fuel, progress, liveHeating, bulkHeating] = await Promise.all([
    readStoredPropertyCatalog(townId),
    readTownParcelFuels(townId),
    bucket.download(path),
    readCardSupplement(bucket, "heating", townId),
    readCardSupplement(bucket, "heating-bulk", townId),
  ]);
  if (!stored || fuel.unavailable) throw new Error("Saved parcel or fuel data is unavailable.");
  if (
    progress.error &&
    !/object not found|not_found/i.test(progress.error.message) &&
    !("statusCode" in progress.error && String(progress.error.statusCode) === "404")
  )
    throw new Error("Could not read the assessor verification progress.");

  const after = addresses ? "" : ((await progress.data?.text())?.trim() ?? "");
  const normalize = (address: string) => address.trim().toUpperCase().replace(/\s+/g, " ");
  const wanted = addresses ? new Set(addresses.map(normalize)) : null;
  const checkedRecently = Date.now() - 30 * 86_400_000;
  const excluded = new Set(
    fuel.rows
      .filter(
        ({ fuel, checked_at }) => fuel !== "unknown" || Date.parse(checked_at) >= checkedRecently,
      )
      .map(({ parcel_key }) => parcel_key),
  );
  const fuels = new Map(fuel.rows.map((row) => [row.parcel_key, row]));
  const candidates = new Map<string, { key: string; address: string }>();
  for (const [, key, address, , useDescription, category] of stored.rows) {
    if (
      !key ||
      category !== "residential" ||
      isUnbuiltParcel(useDescription) ||
      !/^\d/.test(address)
    )
      continue;
    const latestHeatingCheck = Math.max(
      Date.parse(liveHeating[key]?.checkedAt ?? "") || 0,
      Date.parse(bulkHeating[key]?.checkedAt ?? "") || 0,
    );
    if (
      wanted
        ? !wanted.has(normalize(address))
        : excluded.has(key) && latestHeatingCheck >= checkedRecently
    )
      continue;
    // Check explicit units first so a shared footprint never supplies a neighbor's fuel.
    const cursor = `${/(?:#|\b(?:UNIT|APT)\s+)\s*[A-Z0-9-]+\s*$/i.test(address) ? "0" : "1"}:${key}`;
    if (cursor > after) candidates.set(cursor, { key, address });
  }
  const batch = [...candidates.keys()].sort().slice(0, batchLimit);
  let verified = 0;
  let unavailable = 0;
  let lastCompleted = after;
  const systems: CardSupplement = {};
  const deadline = Date.now() + 35_000;
  let completed = 0;
  for (let offset = 0; offset < batch.length && Date.now() < deadline; offset += 2) {
    const cursors = batch.slice(offset, offset + 2);
    const results = await Promise.all(
      cursors.map(async (cursor) => {
        const { key, address } = candidates.get(cursor)!;
        const parsed = assessmentKey.safeParse(JSON.parse(key));
        if (!parsed.success || parsed.data[0] !== townId) return { status: "unmatched" } as const;
        const record = await fetchAssessorRecord(
          { townId, propertyId: parsed.data[2], address },
          fuels.get(key)?.source_url ?? bulkHeating[key]?.sourceUrl,
        );
        if (record.status === "found") await saveMunicipalAssessment(key, record.record);
        return { status: record.status, observation: parcelFuelObservation(key, record) };
      }),
    );
    const observations = results.flatMap((result) =>
      "observation" in result && result.observation ? [result.observation] : [],
    );
    if (!(await storeParcelFuels(observations, true)))
      throw new Error("Could not save verified assessor fuel.");
    for (const row of observations) {
      if (!row.heating_checked_at) continue;
      systems[row.parcel_key] = {
        value: row.heating_type ?? null,
        checkedAt: row.heating_checked_at,
        ...(row.source_url ? { sourceUrl: row.source_url } : {}),
      };
    }
    verified += observations.filter(({ fuel }) => fuel !== "unknown").length;
    unavailable += results.filter(({ status }) => status === "unavailable").length;
    if (results.every(({ status }) => status === "unavailable")) break;
    lastCompleted = cursors.at(-1)!;
    completed += cursors.length;
  }
  const systemsSaved = await saveCardSupplement(bucket, "heating", townId, systems);
  const next = unavailable || candidates.size > completed ? lastCompleted : "";
  if (!addresses && next !== after) {
    const { error } = await bucket.upload(path, next + "\n", {
      upsert: true,
      contentType: "text/plain",
    });
    if (error) throw new Error("Could not save the assessor verification progress.");
  }
  return {
    status: unavailable ? "source temporarily unavailable" : "checked",
    verified,
    systemsSaved,
    unavailable,
  };
}
