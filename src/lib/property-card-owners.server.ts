import { z } from "zod";
import { PARCEL_SERVICE } from "./parcels";
import type { CardSupplement } from "./property-card-supplements";

const ownerRow = z.object({
  attributes: z.object({
    OBJECTID: z.number().int().positive(),
    TOWN_ID: z.number(),
    LOC_ID: z.string().nullish(),
    PROP_ID: z.string().nullish(),
    OWNER1: z.string().nullish(),
  }),
});
const ownerResponse = z.object({
  features: z.array(ownerRow),
  exceededTransferLimit: z.boolean().optional(),
});
const pageSize = 150;

export async function readTownPropertyOwners(
  townId: number,
  assessments: ReadonlyMap<number, string>,
) {
  const updates: CardSupplement = {};
  if (!assessments.size) return updates;
  const checkedAt = new Date().toISOString();
  const ids = [...assessments.keys()].sort((a, b) => a - b);
  async function readBatch(batch: number[], split = true): Promise<void> {
    const expected = new Set(batch);
    const params = new URLSearchParams({
      f: "json",
      objectIds: batch.join(","),
      outFields: "OBJECTID,TOWN_ID,LOC_ID,PROP_ID,OWNER1",
      returnGeometry: "false",
      resultRecordCount: String(pageSize),
    });
    try {
      const response = await fetch(`${PARCEL_SERVICE}/query?${params}`, {
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) throw new Error(`MassGIS owner refresh returned ${response.status}.`);
      const page = ownerResponse.parse(await response.json());
      if (page.exceededTransferLimit) throw new Error("MassGIS truncated the owner batch.");
      for (const { attributes: row } of page.features) {
        if (!expected.has(row.OBJECTID) || row.TOWN_ID !== townId || row.OWNER1 === undefined)
          continue;
        const key = JSON.stringify([townId, row.LOC_ID?.trim(), row.PROP_ID?.trim()]);
        if (assessments.get(row.OBJECTID) !== key) continue;
        const value = row.OWNER1?.trim() || null;
        const previous = updates[key];
        if (previous && previous.value !== value)
          throw new Error("MassGIS returned conflicting owners for an assessment.");
        updates[key] = { value, checkedAt, sourceUrl: PARCEL_SERVICE };
      }
    } catch (error) {
      if (!split || batch.length < 2) throw error;
      const midpoint = Math.ceil(batch.length / 2);
      await readBatch(batch.slice(0, midpoint), false);
      await readBatch(batch.slice(midpoint), false);
    }
  }
  for (let index = 0; index < ids.length; index += pageSize * 3) {
    const batches = [0, 1, 2].map((page) =>
      ids.slice(index + page * pageSize, index + (page + 1) * pageSize),
    );
    const results = await Promise.allSettled(
      batches.filter((batch) => batch.length).map((batch) => readBatch(batch)),
    );
    if (results.every(({ status }) => status === "rejected") && !Object.keys(updates).length)
      throw new Error("MassGIS owner source is unavailable.");
  }
  if (!Object.keys(updates).length) throw new Error("MassGIS returned no matching owner records.");
  return updates;
}
