import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { publishPropertyCatalog } from "../../scripts/refresh-property-catalogs.mjs";
import { readSourceRevision, refreshTown } from "../../scripts/refresh-town-parcels.mjs";
import { refreshBostonElectricFuel } from "./bulk-parcel-fuel.server";
import { backfillTownAssessorFuel } from "./assessor-fuel-backfill.server";
import { readTownParcelFuels } from "./parcel-fuel.server";
import { TOWN_PARCEL_BUCKET } from "./parcel-town-snapshot";
import { refreshMassGisAssessments } from "./massgis-assessment-import.server";

export const priorityTowns = [
  { id: 160, name: "Lowell" },
  { id: 35, name: "Boston (including Dorchester)" },
  { id: 57, name: "Chelsea" },
  { id: 93, name: "Everett" },
] as const;

export async function refreshHouseholdParcels(townId: number, revision: number) {
  const admin = getSupabaseAdmin();
  const bucket = admin.storage.from(TOWN_PARCEL_BUCKET);
  let indexedVersion: string | undefined;
  const parcels = await refreshTown(
    admin,
    townId,
    fetch,
    revision,
    undefined,
    async (storage, manifest, chunks) => {
      const result = await publishPropertyCatalog(storage, manifest, chunks);
      indexedVersion = manifest.version;
      return result;
    },
  );
  const { data: manifest, error } = await admin
    .from("town_parcel_snapshots")
    .select("town_id,version,chunk_count,record_count")
    .eq("town_id", townId)
    .single();
  if (error || !manifest) throw new Error("Could not verify the active parcel snapshot.");
  if (manifest.version !== indexedVersion) await publishPropertyCatalog(bucket, manifest);
  return { parcels, recordCount: manifest.record_count as number };
}

export async function refreshWeeklyHouseholds() {
  const revision = await readSourceRevision(fetch);
  const towns = [];
  for (const { id, name } of priorityTowns) {
    try {
      const parcels = await refreshHouseholdParcels(id, revision);
      const [assessment, fuelSource] = await Promise.allSettled([
        refreshMassGisAssessments(id),
        id === 35 ? refreshBostonElectricFuel({ apply: true }) : backfillTownAssessorFuel(id),
      ]);
      const fuel = await readTownParcelFuels(id);
      if (fuel.unavailable) throw new Error("Could not verify stored fuel records.");
      towns.push({
        town: name,
        ...parcels,
        assessment:
          assessment.status === "fulfilled" ? assessment.value : { error: "Refresh failed" },
        knownFuel: fuel.rows.filter((row) => row.fuel !== "unknown").length,
        fuelRefresh: fuelSource.status === "fulfilled" ? fuelSource.value.status : "Refresh failed",
      });
    } catch (error) {
      console.error(`Weekly household refresh failed for ${name}`, error);
      towns.push({ town: name, error: "Refresh failed" });
    }
  }
  return {
    ok: towns.every(
      (town) =>
        !("error" in town) &&
        !("error" in town.assessment) &&
        town.fuelRefresh !== "Refresh failed",
    ),
    towns,
  };
}
