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
  heating_type?: string | null;
  heating_checked_at?: string;
};

export function isUnbuiltParcel(useDescription: string) {
  return /^(?:vacant,|other, open space\b)|\b(?:undevelopable|developable|potentially developable)\b.*\bland\b/i.test(
    useDescription,
  );
}

export function parcelFuelLabel(
  fuel: ParcelFuel | null | undefined,
  state: { pending?: boolean; unavailable?: boolean | undefined } = {},
): string {
  if (fuel && fuel !== "unknown") return FUEL_STYLES[fuel].label;
  if (state.pending) return "Checking fuel…";
  if (state.unavailable) return "Fuel unavailable";
  return "Fuel unknown";
}

function normalizedFuel(raw: string): ParcelFuel {
  const value = raw.toLowerCase().trim().replace(/[.]+$/, "");
  if (/^(natural gas|gas|utility gas|gas utility|nat gas)$/.test(value)) return "gas";
  if (/^(fuel oil|heating oil|oil|kerosene|no\.? ?2 oil)$/.test(value)) return "oil";
  if (/^(electric|electrical|electricity|elec)$/.test(value)) return "electricity";
  if (/^(propane|lp|lp gas|lpg|bottled gas|tank gas|liquid propane)$/.test(value)) return "propane";
  if (/^(wood|coal|coal or wood|pellet(s)?|solar|steam|district steam|other)$/.test(value))
    return "other";
  return "unknown";
}

export function combineParcelFuels(values: readonly ParcelFuel[]): ParcelFuel {
  const known = new Set(values.filter((value) => value !== "unknown"));
  if (known.size > 1 || known.has("mixed")) return "mixed";
  if (values.includes("unknown")) return "unknown";
  return [...known][0] ?? "unknown";
}

export function matchesParcelFuel(
  selected: ReadonlySet<ParcelFuel>,
  assessment: ParcelFuel,
  footprint: ParcelFuel | undefined,
): boolean {
  return (
    selected.has(assessment) ||
    (assessment !== "unknown" && footprint === "mixed" && selected.has("mixed"))
  );
}

export function assessorFuel(result: AssessorResult): ParcelFuel {
  if (result.status !== "found") return "unknown";
  return combineParcelFuels(result.record.heating.map(({ fuel }) => normalizedFuel(fuel)));
}

export function assessorHeatingType(result: AssessorResult): string | null {
  if (result.status !== "found") return null;
  const types = new Map<string, string>();
  for (const { type } of result.record.heating) {
    const display = heatingSystemLabel(type);
    if (display) types.set(display.toLowerCase(), display);
  }
  return types.size > 1 ? "Multiple systems" : (types.values().next().value ?? null);
}

export function heatingSystemLabel(value: unknown) {
  if (typeof value !== "string") return null;
  const label = value.trim().replace(/\s+/g, " ");
  if (!label || /^(?:unknown|n\/?a|none|not recorded|not available|other|-)$/i.test(label))
    return null;
  return /^forced air\s*-\s*duc(?:t(?:ed|s)?)?$/i.test(label) ? "Ducted forced air" : label;
}
