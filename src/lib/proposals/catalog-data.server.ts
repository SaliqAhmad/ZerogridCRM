import { EQUIPMENT as metadata } from "./catalog-data";
import { EQUIPMENT_COSTS } from "./catalog-costs.server";
import type { Equipment } from "./types";

/** Shared public specifications with private server-side wholesale prices. */
export const EQUIPMENT: Equipment[] = metadata.map((item) => {
  const cost = EQUIPMENT_COSTS[item.id];
  if (cost === undefined) throw new Error(`Missing private catalog price for ${item.id}`);
  return { ...item, cost };
});
