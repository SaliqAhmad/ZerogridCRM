import { describe, expect, it } from "vitest";
import data from "@/data/household-income.json";
import {
  calculateEstimate,
  estimateInputsSchema,
  estimateItemsSchema,
  incomeReference,
  priceEstimateScope,
  resolveEstimateItems,
  validateHousehold,
} from "./household-estimates";
import { estimateHouseholdDefaults, unitKey } from "./properties/household";
import { defaultProposalSettings } from "./proposals.server";
import { tierTotals } from "./proposals/pricing";
import { normalizeParcelResponse } from "./parcels";

export const exampleInputs = {
  householdType: "single" as const,
  unit: "",
  householdSize: 2,
  currentAnnualCost: 3000,
  proposedAnnualCost: 1800,
  currentCostSource: "Heating bills Jan–Dec 2025",
  proposedCostSource: "Installer operating-cost model for same annual heating scope",
  incentiveMode: "verified" as const,
  incentiveAmount: 1000,
  incentiveEvidence: "Program confirmation dated 2026-11-10",
  scope: "Illustrative ductless installation",
  items: [{ kind: "equipment" as const, refId: "model", qty: 2, laborHours: 3 }],
};
it("explains what to add when an estimate has no priced items", () => {
  const result = estimateInputsSchema.safeParse({ ...exampleInputs, items: [] });
  expect(result.success).toBe(false);
  if (!result.success) {
    expect(result.error.issues[0]).toMatchObject({
      path: ["items"],
      message: "Select at least one equipment or add-on item for this estimate.",
    });
  }
});

describe("permanent PDF reference", () => {
  it("preserves every ZIP and all 864 ranges with provenance", () => {
    expect(data.rows).toHaveLength(108);
    expect(new Set(data.rows.map((r) => r.zip)).size).toBe(108);
    expect(data.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(data.effectiveYear).toBeNull();
    for (const r of data.rows) {
      expect(r.zip).toMatch(/^\d{5}$/);
      expect(r.ranges.map((v) => v.size)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      for (const range of r.ranges) expect(range.lower).toBeLessThanOrEqual(range.upper);
    }
  });
  it("matches a site ZIP+4 and returns the original unverified range", () => {
    expect(incomeReference("01801-1234", "Woburn", 2)).toMatchObject({
      verification: "unverified",
      status: "matched",
      sourcePage: 3,
      range: { lower: 70074, upper: 109700 },
    });
  });
  it("does not guess missing coverage, conflicting locations or unsupported sizes", () => {
    expect(incomeReference("01824", "Chelmsford", 2).status).toBe("unavailable");
    expect(incomeReference("01801", "Lowell", 2).range).toBeNull();
    expect(incomeReference("01054", "Everett", 2).status).toBe("review_required");
    expect(incomeReference("01089", "Springfield", 2).status).toBe("review_required");
    expect(incomeReference("01801", "Woburn", 9).status).toBe("unsupported_size");
    expect(incomeReference("1801", "Woburn", 2).status).toBe("unavailable");
  });
  it("cross-checks known Boston postal labels", () =>
    expect(incomeReference("02125", "Boston", 1).status).toBe("matched"));
  it("leaves the range blank when the household has not provided a resident count", () => {
    expect(incomeReference("01801", "Woburn")).toMatchObject({
      status: "missing_size",
      range: null,
    });
  });
});
describe("assessor-based household defaults", () => {
  const property = {
    address: "70 HORNBEAM HILL RD",
    useCode: "101",
    useDescription: "Single Family Residential",
    units: 0,
  };
  it("prefills single-family scope only when the classification supports it", () => {
    expect(estimateHouseholdDefaults(property)).toEqual({ householdType: "single", unit: "" });
    expect(estimateHouseholdDefaults({ ...property, useCode: "" })).toEqual({
      householdType: "",
      unit: "",
    });
  });
  it("prefills explicit site-address units and leaves unlisted multifamily units blank", () => {
    expect(
      estimateHouseholdDefaults({ ...property, address: "10 MAIN ST APT #2B", units: 3 }),
    ).toEqual({ householdType: "unit", unit: "2B" });
    expect(estimateHouseholdDefaults({ ...property, units: 2 })).toEqual({
      householdType: "unit",
      unit: "",
    });
    expect(estimateHouseholdDefaults({ ...property, address: "10 UNIT RD" })).toEqual({
      householdType: "single",
      unit: "",
    });
  });
});
describe("manual financial projections", () => {
  const settings = defaultProposalSettings();
  const items = [
    {
      uid: "one",
      kind: "equipment" as const,
      name: "Example",
      qty: 2,
      laborHours: 3,
      unitCost: 1000,
    },
  ];
  it("prices confirmed catalog items before annual costs and uses the same override when saved", () => {
    const catalog = {
      equipment: [
        {
          id: "model",
          brand: "Example",
          model: "Outdoor",
          category: "Outdoor",
          description: "",
          btu: 12000,
          list: 900,
          cost: 500,
        },
      ],
      costOverrides: { model: 625 },
      addons: [],
    };
    const item = { kind: "equipment" as const, refId: "model", qty: 2, laborHours: 3 };
    expect(estimateItemsSchema.safeParse([{ ...item, laborHours: undefined }]).success).toBe(false);
    const lines = resolveEstimateItems(estimateItemsSchema.parse([item]), catalog);
    expect(lines[0]?.unitCost).toBe(625);
    const price = priceEstimateScope(lines, settings);
    expect(price.subtotal).toBe(
      calculateEstimate({ ...exampleInputs, incentiveAmount: 0 }, lines, settings).installedPrice,
    );
    expect(price.labor).toBe(6 * settings.laborRate);
  });
  it("uses identical proposal equipment/labor pricing without automatic incentives", () => {
    const expected = tierTotals(
      { id: "tier", name: "test", tagline: "", items, massSave: "none", fed25c: false },
      settings,
    );
    const result = calculateEstimate(exampleInputs, items, settings);
    expect(result.installedPrice).toBe(expected.subtotal);
    expect(result.verifiedIncentives).toBe(1000);
    expect(result.netInvestment).toBeCloseTo(expected.subtotal - 1000, 2);
    expect(result.annualSavings).toBe(1200);
    expect(result.simplePaybackYears).toBe(Math.round((result.netInvestment / 1200) * 100) / 100);
  });
  it("calculates the same financials without a household size", () => {
    const inputs = estimateInputsSchema.parse({ ...exampleInputs, householdSize: undefined });
    expect(calculateEstimate(inputs, items, settings)).toEqual(
      calculateEstimate(exampleInputs, items, settings),
    );
  });
  it("retains negative savings and does not invent a payback", () => {
    const result = calculateEstimate(
      { ...exampleInputs, proposedAnnualCost: 4000 },
      items,
      settings,
    );
    expect(result.annualSavings).toBe(-1000);
    expect(result.simplePaybackYears).toBeNull();
    expect(
      calculateEstimate({ ...exampleInputs, proposedAnnualCost: 3000 }, items, settings)
        .simplePaybackYears,
    ).toBeNull();
  });
  it("rejects missing sources, missing labor, nonfinite costs, excess precision and unverified incentives", () => {
    for (const patch of [
      { currentCostSource: "" },
      { proposedCostSource: "" },
      { currentAnnualCost: Infinity },
      { householdSize: 0 },
      { incentiveMode: "none", incentiveAmount: 10 },
      { incentiveEvidence: "" },
      { proposedAnnualCost: 1.001 },
      { items: [] },
    ])
      expect(estimateInputsSchema.safeParse({ ...exampleInputs, ...patch }).success).toBe(false);
    expect(() =>
      calculateEstimate({ ...exampleInputs, incentiveAmount: 100000 }, items, settings),
    ).toThrow("exceed");
  });
  it("normalizes unit labels without merging distinct units", () => {
    expect(unitKey("unit", " Apt 2 ")).toBe(unitKey("unit", "#2"));
    expect(unitKey("unit", "Unit A")).toBe(unitKey("unit", " a "));
    expect(unitKey("unit", "B")).not.toBe(unitKey("unit", "A"));
    expect(
      estimateInputsSchema.safeParse({ ...exampleInputs, householdType: "unit", unit: "#" })
        .success,
    ).toBe(false);
  });
  it("requires individual units for multifamily records and rejects nonresidential estimates", () => {
    const p = normalizeParcelResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 0],
              ],
            ],
          },
          properties: {
            OBJECTID: 1,
            TOWN_ID: 1,
            LOC_ID: "loc",
            PROP_ID: "prop",
            USE_CODE: "101",
            UNITS: 2,
          },
        },
      ],
    }).collection.features[0]!.properties;
    expect(() => validateHousehold(p, exampleInputs)).toThrow("individual unit");
    expect(() =>
      validateHousehold(p, { ...exampleInputs, householdType: "unit", unit: "A" }),
    ).not.toThrow();
    expect(() => validateHousehold({ ...p, category: "commercial" }, exampleInputs)).toThrow(
      "residential",
    );
  });
});
