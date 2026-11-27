import { describe, expect, it } from "vitest";
import {
  AUTOMATIC_PACKAGES,
  automaticHousehold,
  buildAutomaticEvaluation,
  evaluationArea,
  weightedRange,
  effectivePropertyInputs,
  savedOptionId,
  type HeatingReference,
} from "./automatic-evaluation";
import { normalizeParcelResponse } from "./parcels";
import { EQUIPMENT } from "./proposals/catalog-data.server";
import { defaultProposalSettings } from "./proposals.server";
import type { AssessorResult } from "./assessor";
import actualReference from "@/data/ma-heating-reference.json";

const property = normalizeParcelResponse({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-71, 42],
            [-71, 42.01],
            [-70.99, 42],
            [-71, 42],
          ],
        ],
      },
      properties: {
        OBJECTID: 1,
        TOWN_ID: 56,
        LOC_ID: "loc",
        PROP_ID: "prop",
        USE_CODE: "101",
        SITE_ADDR: "1 EXAMPLE ST",
        CITY: "CHELMSFORD",
        YEAR_BUILT: 1975,
        BLD_AREA: 2500,
        RES_AREA: 2000,
      },
    },
  ],
}).collection.features[0]!;
const assessor: AssessorResult = {
  status: "found",
  record: {
    url: "https://gis.vgsi.com/ChelmsfordMA/Parcel.aspx?pid=1",
    retrievedAt: "2026-11-12T00:00:00Z",
    heating: [{ building: "1", fuel: "Gas", type: "Forced Air" }],
    sections: [],
    media: [],
  },
};
const reference: HeatingReference = {
  version: "test-simulations",
  source: "test",
  sha256: "test",
  scope: "test fixtures",
  rows: Array.from({ length: 60 }, (_, id) => ({
    id,
    weight: 10,
    county: "Middlesex County",
    attached: false,
    area: 2000,
    vintage: "1970s",
    fuel: "Natural Gas",
    system: "Fuel Furnace, 80% AFUE",
    distribution: "Ducted Heating",
    heatKwh: 16000,
    peakBtu: 40000,
    electricKwh: 300,
    natural_gas: 20000,
    fuel_oil: 0,
    propane: 0,
  })),
};
const catalog = { equipment: EQUIPMENT, addons: [], costOverrides: {} };
const settings = defaultProposalSettings();
const build = (p = property, source: AssessorResult = assessor, ref = reference, cat = catalog) =>
  buildAutomaticEvaluation(p, source, cat, settings, ref, "2026-11-12T00:00:00Z");

describe("automatic household screening", () => {
  it("retains an existing furnace by default without charging for a replacement", () => {
    const result = build();
    const option = result.options.find((o) => o.id === result.recommendedOptionId)!;
    expect(option.id).toMatch(/^bosch-retain/);
    expect(option.strategy).toBe("retain");
    expect(option.items.some((i) => i.refId?.startsWith("BGH97"))).toBe(false);
    expect(result.options.some((o) => o.strategy === "replace")).toBe(true);
    expect(option.catalogSubtotal).toBeLessThan(
      result.options.find((o) => o.id === option.id.replace("retain", "dualfuel"))!.catalogSubtotal,
    );
  });
  it("offers explainable provisional equipment guidance without fabricating savings", () => {
    const result = build(property, { status: "unavailable" });
    expect(result.recommendedOptionId).toMatch(/^bosch-wall/);
    expect(result.recommendationReason).toContain("provisional budget option");
    expect(result.options.every((o) => o.annualSavings === null)).toBe(true);
  });
  it("resolves corrections first and never selects an arbitrary first option for old estimates", () => {
    const payload = {
      ...build(),
      pricingVersion: "test",
      corrections: { area: 1700, type: "Hot Water", source: "Site visit" },
    };
    expect(effectivePropertyInputs(payload)).toMatchObject({
      area: 1700,
      type: "Hot Water",
      fuel: "Natural Gas",
    });
    expect(savedOptionId({ ...payload, recommendedOptionId: null, selectedOptionId: null })).toBe(
      "",
    );
    expect(savedOptionId({ ...payload, selectedOptionId: "deleted-option" })).toBe("");
  });
  it("ships valid simulated reference records and can match the pilot geography", () => {
    expect(actualReference.rows).toHaveLength(6656);
    expect(actualReference.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(new Set(actualReference.rows.map((row) => row.id)).size).toBe(
      actualReference.rows.length,
    );
    for (const row of actualReference.rows) {
      expect(row.area).toBeGreaterThan(0);
      expect(Number.isFinite(row.heatKwh)).toBe(true);
      expect(row.peakBtu).toBeGreaterThan(0);
      expect(row.weight).toBeGreaterThan(0);
    }
    expect(build(property, assessor, actualReference).reference.count).toBeGreaterThanOrEqual(50);
  });
  it("calculates seven reproducible ranges using complete packages and current proposal prices", () => {
    const result = build();
    expect(result.options).toHaveLength(AUTOMATIC_PACKAGES.length);
    expect(result.area?.value).toBe(2000);
    expect(result.reference.count).toBe(60);
    expect(result.status).toBe("completed");
    expect(result.options[0]?.catalogSubtotal).toBe(4817.28);
    for (const option of result.options) {
      expect(option.installedCost.low).toBeGreaterThan(option.catalogSubtotal);
      expect(option.installedCost.high).toBeGreaterThan(option.installedCost.low);
      expect(option.annualSavings?.low).toBeLessThanOrEqual(option.annualSavings!.high);
      expect(option.annualSavings?.typical).toBeLessThanOrEqual(option.annualSavings!.high);
      expect(option.items.length).toBeGreaterThanOrEqual(2);
    }
    expect(result.assumptions.join(" ")).toContain("solar credits, incentives");
  });
  it("preserves negative savings and withholds payback across mixed-cost scenarios", () => {
    const result = build();
    expect(result.options[0]!.annualSavings!.low).toBeLessThan(0);
    expect(result.options[0]!.payback).toBeNull();
  });
  it("uses catalog cost overrides and excludes a package with any deleted component", () => {
    const overridden = build(property, assessor, reference, {
      ...catalog,
      costOverrides: { "BMS500-AAS012-1CSXHD": 2000 },
    });
    expect(overridden.options[0]!.catalogSubtotal).toBeGreaterThan(
      build().options[0]!.catalogSubtotal,
    );
    const removed = build(property, assessor, reference, {
      ...catalog,
      equipment: EQUIPMENT.filter((e) => e.id !== "BMS500-AAU012-1AHWXD"),
    });
    expect(removed.options.some((p) => p.id === "bosch-wall-12")).toBe(false);
  });
  it("saves incomplete screening data with no invented operating costs when area, fuel or cohort is missing", () => {
    for (const result of [
      build(property, { status: "unavailable" }),
      build({
        ...property,
        properties: { ...property.properties, residentialArea: null, buildingArea: null },
      }),
      build(property, assessor, { ...reference, rows: reference.rows.slice(0, 49) }),
    ]) {
      expect(result.status).toBe("needs_review");
      expect(result.missing.length).toBeGreaterThan(0);
      expect(result.options.every((o) => o.annualSavings === null)).toBe(true);
    }
  });
  it("does not treat multifamily building area as a single household or silently select an apartment", () => {
    const multi = {
      ...property,
      properties: {
        ...property.properties,
        units: 3,
        useCode: "104",
        useDescription: "Three Family",
      },
    };
    expect(automaticHousehold(multi.properties).key).toBe("building");
    expect(build(multi).options.every((o) => o.annualSavings === null)).toBe(true);
    expect(automaticHousehold({ ...multi.properties, address: "12 PLUM ST #U-12" })).toMatchObject({
      type: "unit",
      key: "unit:U-12",
    });
  });
  it("prioritizes one assessor living area and keeps unknown/ambiguous areas explicit", () => {
    if (assessor.status !== "found") throw new Error("fixture");
    const source: AssessorResult = {
      ...assessor,
      record: {
        ...assessor.record,
        sections: [{ title: "Building", headers: [], rows: [["Living Area", "1,244"]] }],
      },
    };
    expect(evaluationArea(property.properties, source)).toMatchObject({ value: 1244 });
    expect(evaluationArea(property.properties, { status: "unavailable" })?.value).toBe(2000);
  });
  it("expands sparse county matches without replacing building type or heating fuel", () => {
    const result = build(property, assessor, {
      ...reference,
      rows: reference.rows.map((h) => ({ ...h, county: "Essex County" })),
    });
    expect(result.reference.geography).toContain("expanded");
    expect(result.reference.count).toBe(60);
    expect(
      build(property, assessor, {
        ...reference,
        rows: reference.rows.map((h) => ({ ...h, fuel: "Fuel Oil" })),
      }).reference.count,
    ).toBe(0);
  });
  it("respects survey weights and rejects empty distributions", () => {
    expect(
      weightedRange([
        { value: 10, weight: 99 },
        { value: 10000, weight: 1 },
      ]),
    ).toEqual({ low: 10, typical: 10, high: 10 });
    expect(weightedRange([])).toBeNull();
  });
});
