import { readSourceRevision } from "../../scripts/refresh-town-parcels.mjs";
import { refreshCambridgeFuel } from "./bulk-parcel-fuel.server";
import { backfillTownAssessorFuel } from "./assessor-fuel-backfill.server";
import { refreshMassGisAssessments } from "./massgis-assessment-import.server";
import { priorityTowns, refreshHouseholdParcels } from "./weekly-household-refresh.server";

const weeklyIds = new Set<number>(priorityTowns.map(({ id }) => id));
const monthlyIds = Array.from({ length: 351 }, (_, index) => index + 1).filter(
  (id) => !weeklyIds.has(id),
);

// Each invocation handles one town, so even the largest download has its own runtime budget.
export const monthlySlotsPerDay = 13;
export const monthlyRefreshDays = 27;

export function monthlyHouseholdTown(day: number, slot: number) {
  if (
    !Number.isInteger(day) ||
    !Number.isInteger(slot) ||
    day < 1 ||
    day > monthlyRefreshDays ||
    slot < 0 ||
    slot >= monthlySlotsPerDay
  )
    return undefined;
  return monthlyIds[(day - 1) * monthlySlotsPerDay + slot];
}

export async function refreshMonthlyHousehold(townId: number) {
  const revision = await readSourceRevision(fetch);
  const parcels = await refreshHouseholdParcels(townId, revision);
  const [assessment, fuel] = await Promise.all([
    refreshMassGisAssessments(townId),
    townId === 49 ? refreshCambridgeFuel({ apply: true }) : backfillTownAssessorFuel(townId),
  ]);
  return { townId, ...parcels, assessment, fuel };
}
