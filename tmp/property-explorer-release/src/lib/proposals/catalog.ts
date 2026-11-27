import { EQUIPMENT as RAW } from "./catalog-data";
import type { Addon, Equipment, LineItem } from "./types";

export const EQUIPMENT: Equipment[] = RAW.map((e) =>
  e.model.startsWith("BMS-") ? { ...e, category: "Bosch Accessories", btu: null } : e,
);

export const CATEGORY_ORDER = [
  "Fujitsu Wall Unit",
  "Fujitsu Outdoor",
  "Bosch Ductless Indoor",
  "Bosch Ductless Outdoor",
  "Bosch Central Heat Pump",
  "Bosch Cased Coil",
  "Bosch Gas Furnace",
  "Bosch Accessories",
];

export const DEFAULT_LABOR: Record<string, number> = {
  "Fujitsu Wall Unit": 4,
  "Fujitsu Outdoor": 6,
  "Bosch Ductless Indoor": 4,
  "Bosch Ductless Outdoor": 6,
  "Bosch Central Heat Pump": 8,
  "Bosch Cased Coil": 3,
  "Bosch Gas Furnace": 10,
  "Bosch Accessories": 0.5,
};

export const isOutdoor = (e: Equipment) => /Outdoor|Central Heat Pump/.test(e.category);

export const DEFAULT_ADDONS: [Addon, ...Addon[]] = [
  { id: "cpump", name: "Condensate pump", unit: "ea", cost: 85, laborHours: 1 },
  { id: "stand", name: "Outdoor stainless stand", unit: "ea", cost: 140, laborHours: 0.5 },
  { id: "lineset", name: "Extra line set", unit: "ft", cost: 4.5, laborHours: 0.05 },
  { id: "sleeve", name: "Wall core drill & sleeve", unit: "ea", cost: 25, laborHours: 0.5 },
  { id: "baffle", name: "Low-temp wind baffle", unit: "ea", cost: 180, laborHours: 0.5 },
  { id: "tstat", name: "Smart thermostat", unit: "ea", cost: 190, laborHours: 1 },
  { id: "disc", name: "Electrical disconnect & whip", unit: "ea", cost: 55, laborHours: 1 },
  { id: "linehide", name: "Line hide cover kit", unit: "ea", cost: 65, laborHours: 0.75 },
];

let seq = 0;
let randomIds = false;
/** Deterministic ids before hydration (SSR-safe), random afterwards. */
export const enableRandomIds = () => {
  randomIds = true;
};
export const uid = () => (randomIds ? Math.random().toString(36).slice(2, 10) : `s${++seq}`);

export function equipmentLine(
  e: Equipment,
  costOverrides: Record<string, number> = {},
  qty = 1,
): LineItem {
  return {
    uid: uid(),
    kind: "equipment",
    refId: e.id,
    name: `${e.brand} ${e.model}`,
    detail: e.description,
    qty,
    unitCost: costOverrides[e.id] ?? e.cost,
    laborHours: DEFAULT_LABOR[e.category] ?? 2,
    btu: e.btu,
    outdoor: isOutdoor(e),
  };
}

export function addonLine(a: Addon, qty = 1): LineItem {
  return {
    uid: uid(),
    kind: "addon",
    refId: a.id,
    name: a.name,
    detail: `per ${a.unit}`,
    qty,
    unitCost: a.cost,
    laborHours: a.laborHours,
  };
}

export const findEq = (id: string, list: Equipment[] = EQUIPMENT) =>
  list.find((e) => e.id === id) ?? EQUIPMENT.find((e) => e.id === id)!;
