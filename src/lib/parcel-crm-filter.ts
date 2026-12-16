export const PARCEL_CRM_STAGES = ["all", "prelead", "lead"] as const;
export type ParcelCrmStage = (typeof PARCEL_CRM_STAGES)[number];

export function matchesParcelCrmFilter(
  records: { assigned_to: string | null; is_prelead: boolean }[],
  owner: string,
  stage: ParcelCrmStage,
) {
  if (!records.length) return owner === "unassigned" && stage === "all";
  return records.some(
    (row) =>
      (owner === "all" ||
        (owner === "unassigned" ? row.assigned_to === null : row.assigned_to === owner)) &&
      (stage === "all" || row.is_prelead === (stage === "prelead")),
  );
}

// Parcel keys are JSON. PostgREST's quoted list syntax requires escaped quotes and backslashes.
export function parcelKeyFilter(keys: string[]) {
  return `(${keys.map((key) => `"${key.replace(/[\\"]/g, "\\$&")}"`).join(",")})`;
}

// One authenticated browser request. Keep PostgREST URL sizes and parallelism bounded.
export const MAP_FILTER_LIMIT = 800;

export function mapFilterBatches(keys: string[]) {
  const batches: string[][] = [];
  let batch: string[] = [];
  let bytes = 0;
  for (const key of keys) {
    const length = new URLSearchParams({ k: parcelKeyFilter([key]) }).toString().length;
    if (batch.length && (bytes + length > 5500 || batch.length === 100)) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(key);
    bytes += length;
  }
  if (batch.length) batches.push(batch);
  return batches;
}
