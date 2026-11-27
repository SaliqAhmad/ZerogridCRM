import type { ParcelProperties } from "../parcels";

export type HouseholdType = "single" | "unit";

export function canonicalUnit(unit: string) {
  return unit
    .normalize("NFKC")
    .trim()
    .toUpperCase()
    .replace(/^(?:UNIT|APT|APARTMENT|SUITE)(?:\s+|#)\s*/, "")
    .replace(/^#\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}
export const unitKey = (type: HouseholdType, unit: string) =>
  type === "single" ? "single" : `unit:${canonicalUnit(unit)}`;
export function isMultifamily(p: Pick<ParcelProperties, "units" | "useDescription">) {
  return (
    (p.units ?? 0) > 1 ||
    /two[-\s]?family|three[-\s]?family|multi[-\s]?family|apart|\bapt\b|4-8\s*fam/i.test(
      p.useDescription,
    )
  );
}
export function estimateHouseholdDefaults(
  p: Pick<ParcelProperties, "address" | "useCode" | "useDescription" | "units">,
): { householdType: HouseholdType | ""; unit: string } {
  const unit =
    /\s+(?:(?:APT|APARTMENT|UNIT)\s+#?\s*|#\s*)([A-Z]|[A-Z]*\d[A-Z0-9]*|[A-Z0-9]+-[A-Z0-9-]+)\s*$/i.exec(
      p.address,
    )?.[1] ?? "";
  if (unit || isMultifamily(p)) return { householdType: "unit", unit };
  return { householdType: p.useCode.trim() === "101" ? "single" : "", unit: "" };
}
