import type { ParcelProperties } from "../parcels";
import { isUnbuiltParcel } from "../parcel-fuel";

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

export function householdAssignmentEligibility(
  property: Pick<ParcelProperties, "category" | "useDescription" | "units"> & {
    residentialArea?: number | null;
  },
): "household" | "unit" | null {
  if (isUnbuiltParcel(property.useDescription)) return null;
  if (property.category === "residential") return isMultifamily(property) ? "unit" : "household";
  if (property.category === "industrial") return null;
  if (
    /\b(?:apartments?|apt|multi[-\s]?family|residential units?)\b/i.test(property.useDescription) ||
    (/\bmixed[-\s]?use\b/i.test(property.useDescription) && (property.residentialArea ?? 0) > 0)
  )
    return "unit";
  return null;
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

// Whole-building prospects must not collide with individual apartments.
export function assignmentUnitIdentity(
  eligibility: "household" | "unit",
  unit = "",
  wholeBuilding = false,
) {
  if (eligibility === "unit" && wholeBuilding) return "building";
  if (eligibility === "unit" && !canonicalUnit(unit)) throw new Error("Enter a unit identifier.");
  return unitKey(unit ? "unit" : "single", unit);
}
