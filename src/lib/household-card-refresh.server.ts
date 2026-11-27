import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { TOWN_PARCEL_BUCKET } from "./parcel-town-snapshot";
import { readStoredPropertyCatalog } from "./parcel-town-snapshot.server";
import { readTownPropertyOwners } from "./property-card-owners.server";
import { saveCardSupplement } from "./property-card-supplements";
import { PROPERTY_CARD_PAGE_SIZE } from "./parcels";

export const WOBURN_HOUSEHOLD_TOWN_ID = 347;

export async function refreshHouseholdCardOwners(townId: number, initialPageCount?: number) {
  const catalog = await readStoredPropertyCatalog(townId);
  if (!catalog) throw new Error("Could not read the saved property catalog for owner refresh.");
  const rows =
    initialPageCount === undefined
      ? catalog.rows
      : catalog.rows.slice(0, initialPageCount * PROPERTY_CARD_PAGE_SIZE);
  const assessments = new Map(rows.flatMap(([id, key]) => (key ? [[id, key] as const] : [])));
  const updates = await readTownPropertyOwners(townId, assessments);
  const bucket = getSupabaseAdmin().storage.from(TOWN_PARCEL_BUCKET);
  await saveCardSupplement(bucket, "owners", townId, updates);
  return {
    owners: Object.values(updates).filter(({ value }) => value).length,
    unavailable: new Set(assessments.values()).size - Object.keys(updates).length,
  };
}
