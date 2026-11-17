import type { AssessorResult } from "./assessor";

export const FUEL_STYLES = {
  gas: { label: "Gas", color: "#1763aa" },
  oil: { label: "Oil", color: "#b64a17" },
  electricity: { label: "Electricity", color: "#13815c" },
  propane: { label: "Propane", color: "#8551a3" },
  other: { label: "Other fuel", color: "#8b7114" },
  mixed: { label: "Mixed fuels", color: "#aa336a" },
  unknown: { label: "Unknown", color: "#64748b" },
} as const;

export type ParcelFuel = keyof typeof FUEL_STYLES;
export type FuelObservation = {
  parcel_key: string;
  fuel: ParcelFuel;
  source_url: string | null;
  checked_at: string;
};

function normalizedFuel(raw: string): ParcelFuel {
  const value = raw.toLowerCase().trim().replace(/[.]+$/, "");
  if (/^(natural gas|gas|utility gas|gas utility|nat gas)$/.test(value)) return "gas";
  if (/^(fuel oil|heating oil|oil|kerosene|no\.? ?2 oil)$/.test(value)) return "oil";
  if (/^(electric|electrical|electricity|elec)$/.test(value)) return "electricity";
  if (/^(propane|lp|lp gas|lpg|bottled gas|tank gas|liquid propane)$/.test(value)) return "propane";
  if (/^(wood|coal|pellet(s)?|solar|steam|district steam|other)$/.test(value)) return "other";
  return "unknown";
}

export function combineParcelFuels(values: readonly ParcelFuel[]): ParcelFuel {
  const known = new Set(values.filter((value) => value !== "unknown"));
  if (known.size > 1 || known.has("mixed")) return "mixed";
  if (values.includes("unknown")) return "unknown";
  return [...known][0] ?? "unknown";
}

export function assessorFuel(result: AssessorResult): ParcelFuel {
  if (result.status !== "found") return "unknown";
  return combineParcelFuels(result.record.heating.map(({ fuel }) => normalizedFuel(fuel)));
}
