import { z } from "zod";
import reference from "@/data/household-income.json";
import type { ParcelFeature, ParcelProperties } from "./parcels";
import type { LineItem, Settings, Tier } from "./proposals/types";
import { tierTotals } from "./proposals/pricing";
import { isOutdoor } from "./proposals/catalog";
import type { OrgCatalogData } from "./proposals.server";
import type { AutomaticPayload } from "./automatic-evaluation";

export const ESTIMATE_METHOD = "manual-operating-costs-v1";
export const INCOME_VERSION = reference.version;
const amount = z
  .number()
  .finite()
  .min(0)
  .max(100_000_000)
  .refine(
    (v) => Math.abs(v * 100 - Math.round(v * 100)) < 0.00001,
    "Use amounts with at most two decimal places",
  );
export const estimateItemsSchema = z
  .array(
    z.object({
      kind: z.enum(["equipment", "addon"]),
      refId: z.string().min(1).max(200),
      qty: z.number().finite().positive().max(10000),
      laborHours: z.number().finite().min(0).max(1000),
    }),
  )
  .min(1, "Select at least one equipment or add-on item for this estimate.")
  .max(50);

export const estimateInputsSchema = z
  .object({
    householdType: z.enum(["single", "unit"]),
    unit: z.string().trim().max(80),
    householdSize: z.number().int().min(1).max(50).optional(),
    currentAnnualCost: amount,
    proposedAnnualCost: amount,
    currentCostSource: z.string().trim().min(3).max(1000),
    proposedCostSource: z.string().trim().min(3).max(1000),
    incentiveMode: z.enum(["none", "verified"]),
    incentiveAmount: amount,
    incentiveEvidence: z.string().trim().max(2000),
    scope: z.string().trim().min(3).max(2000),
    existingHeating: z
      .object({
        fuel: z.string().trim().min(1).max(100),
        type: z.string().trim().min(1).max(100),
        source: z.string().trim().min(3).max(500),
      })
      .optional(),
    items: estimateItemsSchema,
  })
  .superRefine((v, ctx) => {
    if (v.householdType === "unit" && !canonicalUnit(v.unit))
      ctx.addIssue({ code: "custom", path: ["unit"], message: "Enter a unit identifier" });
    if (v.householdType === "single" && v.unit)
      ctx.addIssue({
        code: "custom",
        path: ["unit"],
        message: "Choose an individual unit to enter a unit identifier",
      });
    if (v.incentiveMode === "none" && v.incentiveAmount !== 0)
      ctx.addIssue({
        code: "custom",
        path: ["incentiveAmount"],
        message: "Choose verified incentives to include an amount",
      });
    if (
      v.incentiveMode === "verified" &&
      (v.incentiveAmount <= 0 || v.incentiveEvidence.length < 3)
    )
      ctx.addIssue({
        code: "custom",
        path: ["incentiveEvidence"],
        message: "Enter the verified amount and verification source/date",
      });
  });
export type EstimateInputs = z.infer<typeof estimateInputsSchema>;
function canonicalUnit(unit: string) {
  return unit
    .normalize("NFKC")
    .trim()
    .toUpperCase()
    .replace(/^(?:UNIT|APT|APARTMENT|SUITE)(?:\s+|#)\s*/, "")
    .replace(/^#\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}
export const unitKey = (type: EstimateInputs["householdType"], unit: string) =>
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
): { householdType: EstimateInputs["householdType"] | ""; unit: string } {
  const unit =
    /\s+(?:(?:APT|APARTMENT|UNIT)\s+#?\s*|#\s*)([A-Z]|[A-Z]*\d[A-Z0-9]*|[A-Z0-9]+-[A-Z0-9-]+)\s*$/i.exec(
      p.address,
    )?.[1] ?? "";
  if (unit || isMultifamily(p)) return { householdType: "unit", unit };
  return { householdType: p.useCode.trim() === "101" ? "single" : "", unit: "" };
}
export function validateHousehold(p: ParcelProperties, input: EstimateInputs) {
  if (p.category !== "residential")
    throw new Error("Household estimates require a residential property record");
  if (isMultifamily(p) && input.householdType !== "unit")
    throw new Error("Select an individual unit for this multifamily property");
}
export function incomeReference(zip: string, town: string, size?: number) {
  const match = /^(\d{5})(?:-\d{4})?$/.exec(zip.trim());
  const row = match ? reference.rows.find((r) => r.zip === match[1]) : undefined;
  const normalize = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const bostonLabels = [
    "ALLSTON",
    "BRIGHTON",
    "DORCHESTER",
    "DORCHESTERCENTER",
    "EASTBOSTON",
    "FENWAY",
    "HYDEPARK",
    "MATTAPAN",
    "MISSIONHILL",
    "ROXBURY",
  ];
  const compatible =
    row &&
    (normalize(town) === normalize(row.place) ||
      (normalize(town) === "BOSTON" && bostonLabels.includes(normalize(row.place))));
  const status =
    size === undefined
      ? "missing_size"
      : !row
        ? "unavailable"
        : row.reviewRequired || !compatible
          ? "review_required"
          : !Number.isInteger(size) || size < 1 || size > 8
            ? "unsupported_size"
            : "matched";
  return {
    version: INCOME_VERSION,
    verification: "unverified" as const,
    status,
    zip: row?.zip ?? zip,
    place: row?.place ?? town,
    sourcePage: row?.sourcePage ?? null,
    range: status === "matched" ? (row?.ranges.find((r) => r.size === size) ?? null) : null,
  };
}
export function resolveEstimateItems(
  items: EstimateInputs["items"],
  catalog: OrgCatalogData,
): LineItem[] {
  return items.map((item, index) => {
    const record =
      item.kind === "equipment"
        ? catalog.equipment.find((entry) => entry.id === item.refId)
        : catalog.addons.find((entry) => entry.id === item.refId);
    if (!record)
      throw new Error(
        "A selected catalog item was removed. Reload pricing and review the estimate.",
      );
    const cost =
      item.kind === "equipment" ? (catalog.costOverrides[item.refId] ?? record.cost) : record.cost;
    if (!Number.isFinite(cost) || cost < 0)
      throw new Error("A selected catalog item has invalid pricing");
    const base: LineItem = {
      uid: `estimate-${index}`,
      refId: record.id,
      kind: item.kind,
      name: "name" in record ? record.name : `${record.brand} ${record.model}`,
      qty: item.qty,
      laborHours: item.laborHours,
      unitCost: cost,
    };
    return "brand" in record
      ? { ...base, detail: record.description, btu: record.btu, outdoor: isOutdoor(record) }
      : base;
  });
}

export function priceEstimateScope(items: LineItem[], settings: Settings) {
  if (
    !Number.isFinite(settings.marginPct) ||
    settings.marginPct < 0 ||
    settings.marginPct > 95 ||
    !Number.isFinite(settings.laborRate) ||
    settings.laborRate < 0
  )
    throw new Error("Organization pricing settings are invalid");
  const tier: Tier = {
    id: "preliminary",
    name: "Preliminary estimate",
    tagline: "",
    items,
    massSave: "none",
    fed25c: false,
  };
  // Reuse proposal pricing; incentives are explicitly verified inputs, never legacy program defaults.
  const price = tierTotals(tier, settings);
  if (
    ![price.subtotal, price.equipment, price.labor, price.cost].every(Number.isFinite) ||
    price.subtotal <= 0
  )
    throw new Error("Current pricing is invalid or produces no installed price");
  return price;
}

export function calculateEstimate(input: EstimateInputs, items: LineItem[], settings: Settings) {
  const price = priceEstimateScope(items, settings);
  if (input.incentiveAmount > price.subtotal)
    throw new Error("Verified incentives cannot exceed the estimated installed price");
  const round = (v: number) => Math.round(v * 100) / 100;
  const netInvestment = round(price.subtotal - input.incentiveAmount);
  const annualSavings = round(input.currentAnnualCost - input.proposedAnnualCost);
  return {
    installedPrice: price.subtotal,
    equipment: round(price.equipment),
    labor: round(price.labor),
    laborHours: price.hours,
    verifiedIncentives: input.incentiveAmount,
    netInvestment,
    annualSavings,
    simplePaybackYears: annualSavings > 0 ? round(netInvestment / annualSavings) : null,
  };
}
export type EstimateResults = ReturnType<typeof calculateEstimate>;
export type EstimatePayload = {
  method: string;
  pricingVersion: string;
  incomeVersion: string;
  inputs: EstimateInputs;
  results: EstimateResults;
  reference: ReturnType<typeof incomeReference>;
  pricing: { items: LineItem[]; marginPct: number; laborRate: number };
  property: ParcelFeature;
  propertyRetrievedAt: string;
};
export type EstimateVersion = {
  id: string;
  household_id: string;
  version: number;
  created_at: string;
  created_by: string | null;
  author: string;
  authorAvatarPath?: string | null;
  payload: EstimatePayload;
};
export type SavedEvaluationVersion = Omit<EstimateVersion, "payload"> & {
  payload: EstimatePayload | AutomaticPayload;
};
export function isManualEstimate(version: SavedEvaluationVersion): version is EstimateVersion {
  return version.payload.method !== "automatic-heating-screen-v1";
}
export type TrackedHousehold = {
  id: string;
  parcel_key: string;
  footprint: string;
  unit_key: string;
  unit_label: string;
  latest_version: number;
  updated_at: string;
  parcel_snapshot: ParcelFeature;
};
