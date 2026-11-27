import type { ParcelFeature, ParcelProperties } from "./parcels";
import type { AssessorResult } from "./assessor";
import type { OrgCatalogData } from "./proposals.server";
import type { Settings } from "./proposals/types";
import type { HouseholdIncomeScreening } from "./household-income-screening";
import { defaultEquipmentLabor } from "./proposals/catalog";
import { priceEstimateScope, resolveEstimateItems } from "./household-estimates";
import { estimateHouseholdDefaults, unitKey } from "./properties/household";

export const AUTOMATIC_METHOD = "automatic-heating-screen-v1";
export type Range = { low: number; typical: number; high: number };
export type ReferenceHome = {
  id: number;
  weight: number;
  county: string;
  attached: boolean;
  area: number;
  vintage: string;
  fuel: string;
  system: string;
  distribution: string;
  heatKwh: number;
  peakBtu: number;
  electricKwh: number;
  natural_gas: number;
  fuel_oil: number;
  propane: number;
};
export type HeatingReference = {
  version: string;
  source: string;
  sha256: string;
  scope: string;
  rows: ReferenceHome[];
};
export type AutomaticOption = {
  strategy?: "retain" | "replace";
  equipmentPrice?: number;
  laborPrice?: number;
  components?: string[];
  id: string;
  name: string;
  applicability: string;
  nominalBtu: number;
  items: ReturnType<typeof resolveEstimateItems>;
  installedCost: Range;
  catalogSubtotal: number;
  allowance: Range;
  annualSavings: Range | null;
  annualBaseline: Range | null;
  annualProposed: Range | null;
  heatingCoverage: Range | null;
  payback: Range | null;
  performanceSource: string;
  assumptions: string[];
};
export type AutomaticPayload = {
  incomeScreening?: HouseholdIncomeScreening;
  corrections?: {
    area?: number | undefined;
    fuel?: "Gas" | "Oil" | "Propane" | "Electricity" | undefined;
    type?: string | undefined;
    source: string;
  };
  method: typeof AUTOMATIC_METHOD;
  inputs: { scope: string; householdType: "single" | "unit" | "building"; unit: string };
  property: ParcelFeature;
  propertyRetrievedAt: string;
  pricingVersion: string;
  status: "completed" | "needs_review";
  assessor: AssessorResult;
  area: { value: number; source: string } | null;
  reportedHeating: { fuel: string; type: string } | null;
  reference: {
    version: string;
    source: string;
    sha256: string;
    count: number;
    effectiveCount: number;
    geography: string;
    ids: number[];
  };
  pricing: { marginPct: number; laborRate: number };
  rates: typeof REFERENCE_RATES;
  options: AutomaticOption[];
  recommendedOptionId: string | null;
  selectedOptionId?: string | null;
  recommendationReason?: string;
  assumptions: string[];
  missing: string[];
};

// Dated public reference prices. Ranges below include rate sensitivity; these
// averages do not identify an individual customer's tariff or fixed charges.
export const REFERENCE_RATES = {
  version: "ma-reference-rates-2026-11-12",
  electricityKwh: 0.3041,
  gasInputKwh: 25.06 / (10.37 * 29.307),
  oilInputKwh: 6.176 / 40.6,
  propaneInputKwh: 3.812 / 26.8,
  electricitySource: "https://www.eia.gov/electricity/annual/html/epa_02_10.html",
  gasSource: "https://www.eia.gov/dnav/ng/NG_PRI_SUM_DCU_SMA_A.htm",
  oilPropaneSource: "https://www.eia.gov/dnav/pet/pet_pri_wfr_dcus_sma_w.htm",
  periods:
    "Electricity and gas: 2025 annual MA averages; gas conversion assumes 1,037 Btu/cu ft. Oil and propane: MA residential 2 Nov 2026, excluding taxes.",
};

const BOSCH_SOURCE =
  "https://www.bosch-homecomfort.com/us/media/country_pool/knowledge/manufacturers_certification_statement_cee_dry_454b.pdf";
const EDGE_SOURCE =
  "https://www.bosch-homecomfort.com/us/media/country_pool/documents/engineering-submittal-sheets/ids_edge_max_series-condensing_unit_product_specification_en_08.2026.pdf";
type Package = {
  id: string;
  name: string;
  btu: number;
  kind: "supplemental" | "multizone" | "dualfuel" | "retained-ducted";
  equipment: [string, number][];
  allowance: [number, number];
  source: string;
};
export const AUTOMATIC_PACKAGES: Package[] = [
  {
    id: "bosch-wall-12",
    name: "Bosch 12k supplemental heat pump",
    btu: 12000,
    kind: "supplemental",
    equipment: [
      ["BMS500-AAS012-1CSXHD", 1],
      ["BMS500-AAU012-1AHWXD", 1],
    ],
    allowance: [1500, 3500],
    source: BOSCH_SOURCE,
  },
  {
    id: "bosch-wall-18",
    name: "Bosch 18k supplemental heat pump",
    btu: 18000,
    kind: "supplemental",
    equipment: [
      ["BMS500-AAS018-1CSXHD", 1],
      ["BMS500-AAU018-1AHWXD", 1],
    ],
    allowance: [1500, 3500],
    source: BOSCH_SOURCE,
  },
  {
    id: "fujitsu-2-zone",
    name: "Fujitsu 18k two-zone scenario",
    btu: 18000,
    kind: "multizone",
    equipment: [
      ["AOUH18KWAH2", 1],
      ["ASUH09KPAS", 2],
    ],
    allowance: [2500, 5500],
    source: "https://www.airstagehvac.com/products/multi/r32-2-3-4rooms/",
  },
  {
    id: "fujitsu-3-zone",
    name: "Fujitsu 24k three-zone scenario",
    btu: 24000,
    kind: "multizone",
    equipment: [
      ["AOUH24KWAH3", 1],
      ["ASUH09KPAS", 2],
      ["ASUH07KPAS", 1],
    ],
    allowance: [3000, 6500],
    source: "https://www.airstagehvac.com/products/multi/r32-2-3-4rooms/",
  },
  {
    id: "fujitsu-4-zone",
    name: "Fujitsu 36k four-zone scenario",
    btu: 36000,
    kind: "multizone",
    equipment: [
      ["AOUH36KWAH4", 1],
      ["ASUH09KPAS", 4],
    ],
    allowance: [3500, 7500],
    source: "https://www.airstagehvac.com/products/multi/r32-2-3-4rooms/",
  },
  {
    id: "bosch-dualfuel-24",
    name: "Bosch 2-ton heat pump and new gas furnace",
    btu: 24000,
    kind: "dualfuel",
    equipment: [
      ["BOHA-24MTB-M18S", 1],
      ["BMAC2430BBTA", 1],
      ["BGH97M060B3A", 1],
    ],
    allowance: [3500, 7500],
    source: EDGE_SOURCE,
  },
  {
    id: "bosch-dualfuel-36",
    name: "Bosch 3-ton heat pump and new gas furnace",
    btu: 36000,
    kind: "dualfuel",
    equipment: [
      ["BOHA-36MTB-M18S", 1],
      ["BMAC3036BBTA", 1],
      ["BGH97M080B3A", 1],
    ],
    allowance: [3500, 7500],
    source: EDGE_SOURCE,
  },
];

// Existing furnace compatibility is conditional; no replacement furnace is
// charged or credited with a new-furnace efficiency in these scenarios.
for (const pack of [...AUTOMATIC_PACKAGES]) {
  if (pack.kind !== "dualfuel") continue;
  AUTOMATIC_PACKAGES.push({
    ...pack,
    id: pack.id.replace("dualfuel", "retain"),
    name: pack.name.replace("and new gas furnace", "with existing gas furnace retained"),
    kind: "retained-ducted",
    equipment: pack.equipment.filter(([id]) => !id.startsWith("BGH97")),
  });
}

export function effectivePropertyInputs(payload: AutomaticPayload) {
  return {
    area: payload.corrections?.area ?? payload.area?.value,
    fuel: payload.corrections?.fuel ?? fuelName(payload.reportedHeating?.fuel ?? ""),
    type: payload.corrections?.type ?? payload.reportedHeating?.type ?? "",
  };
}

export function savedOptionId(payload: AutomaticPayload) {
  const id = payload.selectedOptionId ?? payload.recommendedOptionId;
  return payload.options.some((option) => option.id === id) ? id! : "";
}

export function automaticHousehold(p: ParcelProperties) {
  const defaults = estimateHouseholdDefaults(p);
  if (defaults.householdType === "unit" && defaults.unit)
    return {
      type: "unit" as const,
      unit: defaults.unit,
      key: unitKey("unit", defaults.unit),
      label: defaults.unit,
    };
  if (defaults.householdType === "single")
    return { type: "single" as const, unit: "", key: "single", label: "Single household" };
  return {
    type: "building" as const,
    unit: "",
    key: "building",
    label: "Building screening · unit unconfirmed",
  };
}

export function weightedRange(values: { value: number; weight: number }[]): Range | null {
  const sorted = values
    .filter((v) => Number.isFinite(v.value) && Number.isFinite(v.weight) && v.weight > 0)
    .sort((a, b) => a.value - b.value);
  const total = sorted.reduce((sum, v) => sum + v.weight, 0);
  if (!total) return null;
  const percentile = (fraction: number) => {
    let sum = 0;
    for (const point of sorted) {
      sum += point.weight;
      if (sum >= fraction * total) return Math.round(point.value * 100) / 100;
    }
    return sorted[sorted.length - 1]!.value;
  };
  return { low: percentile(0.1), typical: percentile(0.5), high: percentile(0.9) };
}

function fuelName(value: string) {
  if (/natural gas|^gas$/i.test(value.trim())) return "Natural Gas";
  if (/oil/i.test(value)) return "Fuel Oil";
  if (/propane|^lp\b/i.test(value)) return "Propane";
  if (/electric/i.test(value)) return "Electricity";
  return null;
}

export function evaluationArea(p: ParcelProperties, assessor: AssessorResult) {
  if (assessor.status === "found") {
    const living = assessor.record.sections
      .flatMap((section) => section.rows)
      .flatMap((row) =>
        row.flatMap((cell, index) =>
          /^(?:living area|finished area)\s*:?$/i.test(cell.trim()) && row[index + 1]
            ? [Number(row[index + 1]!.replace(/[^\d.]/g, ""))]
            : [],
        ),
      )
      .filter((area) => area > 0 && area < 100000);
    if (living.length === 1)
      return { value: living[0]!, source: "Assessor living area; conditioned extent unverified" };
  }
  if (p.residentialArea && p.residentialArea > 0)
    return {
      value: p.residentialArea,
      source: "MassGIS residential area; conditioned extent unverified",
    };
  if (p.buildingArea && p.buildingArea > 0)
    return {
      value: p.buildingArea,
      source: "MassGIS building area used as a proxy; may include unconditioned space",
    };
  return null;
}

function decade(vintage: string) {
  const match = vintage.match(/\d{4}/);
  return match ? Number(match[0]) : 1930;
}

export function buildAutomaticEvaluation(
  property: ParcelFeature,
  assessor: AssessorResult,
  catalog: OrgCatalogData,
  settings: Settings,
  reference: HeatingReference,
  propertyRetrievedAt: string,
  confirmedHousehold?: ReturnType<typeof automaticHousehold>,
): Omit<AutomaticPayload, "pricingVersion"> {
  const p = property.properties;
  const household = confirmedHousehold ?? automaticHousehold(p);
  const area = evaluationArea(p, assessor);
  const heating =
    assessor.status === "found" &&
    assessor.record.heating.length === 1 &&
    household.type !== "building"
      ? assessor.record.heating[0]!
      : null;
  const fuel = heating ? fuelName(heating.fuel) : null;
  const missing: string[] = [];
  if (!area) missing.push("Residential floor area is unavailable.");
  if (!fuel) missing.push("The existing heating fuel is unconfirmed; savings are unavailable.");
  if (household.type === "building")
    missing.push("Unit-level scope is unconfirmed. This is a building screening.");
  if (household.type === "unit")
    missing.push("Unit-level energy reference is outside the single-family pilot.");
  if (![56, 160].includes(p.townId ?? 0))
    missing.push("Detailed automatic energy modeling currently covers Lowell and Chelmsford.");
  let homes: ReferenceHome[] = [];
  let geography = "Unavailable";
  if (area && fuel && household.type === "single" && [56, 160].includes(p.townId ?? 0)) {
    const candidates = reference.rows.filter(
      (home) =>
        home.fuel === fuel &&
        !home.attached &&
        home.area / area.value >= 0.65 &&
        home.area / area.value <= 1.5 &&
        (!p.yearBuilt || Math.abs(decade(home.vintage) - p.yearBuilt) <= 25) &&
        (!heating?.type ||
          !/forced[ -]?air|ducted/i.test(heating.type) ||
          home.distribution === "Ducted Heating") &&
        (!heating?.type ||
          !/heat pump/i.test(heating.type) ||
          /ASHP|MSHP|heat pump/i.test(home.system)) &&
        (!heating?.type ||
          !/baseboard|electric resistance/i.test(heating.type) ||
          !/ASHP|MSHP/i.test(home.system)) &&
        (!heating?.type ||
          !/hot water|steam|hydronic/i.test(heating.type) ||
          /boiler/i.test(home.system)),
    );
    const local = candidates.filter((home) => home.county === "Middlesex County");
    homes = local.length >= 50 ? local : candidates;
    geography =
      local.length >= 50 ? "Middlesex County" : "Massachusetts · expanded reference group";
    if (homes.length < 50) {
      homes = [];
      missing.push(
        "Fewer than 50 comparable simulated homes support this property. Savings are unavailable.",
      );
    }
  }
  const sumWeights = homes.reduce((sum, h) => sum + h.weight, 0);
  const effectiveCount = sumWeights
    ? sumWeights ** 2 / homes.reduce((sum, h) => sum + h.weight ** 2, 0)
    : 0;
  if (homes.length && effectiveCount < 50) {
    homes = [];
    missing.push("The effective reference sample is below 50 homes. Savings are unavailable.");
  }
  const forcedAir = /forced[ -]?air|ducted/i.test(heating?.type ?? "");
  const options: AutomaticOption[] = [];
  for (const pack of AUTOMATIC_PACKAGES) {
    if (
      (pack.kind === "dualfuel" || pack.kind === "retained-ducted") &&
      (fuel !== "Natural Gas" || !forcedAir)
    )
      continue;
    if (pack.equipment.some(([id]) => !catalog.equipment.some((e) => e.id === id))) continue;
    const items = resolveEstimateItems(
      pack.equipment.map(([refId, qty]) => ({
        kind: "equipment" as const,
        refId,
        qty,
        laborHours: defaultEquipmentLabor(catalog.equipment.find((e) => e.id === refId)!),
      })),
      catalog,
    );
    const price = priceEstimateScope(items, settings);
    const extraLabor = price.labor;
    const allowance = {
      low: pack.allowance[0],
      typical: (pack.allowance[0] + pack.allowance[1]) / 2 + extraLabor / 2,
      high: pack.allowance[1] + extraLabor,
    };
    const installedCost = {
      low: price.subtotal + allowance.low,
      typical: price.subtotal + allowance.typical,
      high: price.subtotal + allowance.high,
    };
    const samples = homes.flatMap((home) => {
      const scale = area!.value / home.area;
      const demand = home.heatKwh * scale;
      const baseline =
        (home.electricKwh * REFERENCE_RATES.electricityKwh +
          home.natural_gas * REFERENCE_RATES.gasInputKwh +
          home.fuel_oil * REFERENCE_RATES.oilInputKwh +
          home.propane * REFERENCE_RATES.propaneInputKwh) *
        scale;
      // Explicit seasonal screening scenarios, not temperature-bin simulation.
      // Fraction and COP uncertainty are retained in every saved option.
      const coverageScenarios = pack.kind === "supplemental" ? [0.25, 0.35, 0.5] : [0.5, 0.65, 0.8];
      return coverageScenarios.flatMap((share) =>
        [2, 2.5, 3].map((cop) => {
          const coverage = Math.min(share, pack.btu / (home.peakBtu * scale), 1);
          const electricity = (demand * coverage) / cop;
          const proposed =
            pack.kind === "dualfuel"
              ? electricity * REFERENCE_RATES.electricityKwh +
                ((demand * (1 - coverage)) / 0.97) * REFERENCE_RATES.gasInputKwh
              : baseline * (1 - coverage) + electricity * REFERENCE_RATES.electricityKwh;
          const savings = baseline - proposed;
          return { weight: home.weight / 9, baseline, proposed, savings, coverage: coverage * 100 };
        }),
      );
    });
    const range = (key: "baseline" | "proposed" | "savings" | "coverage") =>
      weightedRange(samples.map((s) => ({ value: s[key], weight: s.weight })));
    const savings = range("savings");
    options.push({
      id: pack.id,
      name: pack.name,
      strategy: pack.kind === "dualfuel" ? "replace" : "retain",
      equipmentPrice: price.equipment,
      laborPrice: price.labor,
      components: [
        "Included allowance: refrigerant lines, drainage, mounting, electrical connection, permits and commissioning; lengths and site scope unconfirmed.",
        ...(pack.kind === "retained-ducted" || pack.kind === "dualfuel"
          ? [
              "Conditional: duct modifications and integrated controls; furnace, coil and control compatibility require site confirmation.",
            ]
          : [
              "Conditional: condensate pump, additional line length and integrated controls where existing fossil-fuel heat remains.",
            ]),
        "Panel upgrade, water heater and oil-tank removal are excluded unless separately confirmed and priced.",
      ],
      nominalBtu: pack.btu,
      items,
      applicability:
        pack.kind === "retained-ducted"
          ? "Retain existing gas heat; reusable ducts, furnace, coil and controls must be compatible"
          : pack.kind === "dualfuel"
            ? "Includes a new gas furnace and assumes reusable ducts"
            : pack.kind === "multizone"
              ? "Conditional zone layout; exact matched combination requires confirmation"
              : "Selected-space heating with existing heat retained",
      installedCost,
      catalogSubtotal: price.subtotal,
      allowance,
      annualSavings: savings,
      annualBaseline: range("baseline"),
      annualProposed: range("proposed"),
      heatingCoverage: range("coverage"),
      payback:
        savings && savings.low > 0
          ? {
              low: Math.round((installedCost.low / savings.high) * 10) / 10,
              typical: Math.round((installedCost.typical / savings.typical) * 10) / 10,
              high: Math.round((installedCost.high / savings.low) * 10) / 10,
            }
          : null,
      performanceSource: pack.source,
      assumptions: [
        "Seasonal COP sensitivity 2.0 / 2.5 / 3.0 is a screening assumption, pending matched-system performance validation.",
        pack.kind === "supplemental"
          ? "Assumed heating coverage scenarios 25%, 35%, 50%, capped by nominal capacity / modeled peak load."
          : "Assumed heating coverage scenarios 50%, 65%, 80%, capped by nominal capacity / modeled peak load.",
        "Installation allowance covers electrical work, permits, materials and commissioning; upper estimate adds up to one additional set of catalog labor hours.",
        ...(pack.kind === "dualfuel"
          ? [
              "Backup furnace efficiency assumed 97%; actual installation and distribution losses require verification.",
            ]
          : []),
      ],
    });
  }
  if (!options.length)
    missing.push("Approved package items are unavailable in the current organization catalog.");
  const candidates = options.filter((option) =>
    forcedAir && fuel === "Natural Gas"
      ? option.id.startsWith("bosch-retain")
      : option.id.startsWith("bosch-wall"),
  );
  const recommended = candidates.sort(
    (a, b) =>
      (b.heatingCoverage?.typical ?? 0) - (a.heatingCoverage?.typical ?? 0) ||
      a.installedCost.typical - b.installedCost.typical,
  )[0];
  const recommendationReason =
    forcedAir && fuel === "Natural Gas"
      ? "Recorded gas forced-air heat supports a conditional ducted heat-pump addition while retaining the furnace. Existing ducts, coil and controls must be compatible."
      : "A supplemental ductless heat pump can retain existing heating without assuming reusable ducts. Room layout and equipment capacity require site confirmation.";
  const assumptions = [
    "Preliminary screening based on comparable simulated homes and scenario assumptions. Site assessment and Manual J are needed to finalize equipment sizing.",
    "Ranges are weighted 10th–90th percentile model scenarios, with a weighted median; they are not a calibrated confidence interval for this home.",
    "Heating costs only. Cooling, hot water, solar credits, incentives, discounts and financing are excluded from this screening.",
    "Energy demand is scaled by floor area. Insulation, air leakage, ducts, occupancy and thermostat settings are unverified.",
    "Reference averages are used for energy prices. The customer's actual tariff, taxes and fixed-charge changes may differ.",
    "Installation allowances are preliminary business assumptions, separate from current catalog equipment and labor pricing.",
  ];
  return {
    method: AUTOMATIC_METHOD,
    inputs: {
      householdType: household.type,
      unit: household.unit,
      scope: recommended
        ? `${recommended.name} · preliminary scenario`
        : "Automatic heat-pump screening",
    },
    property,
    propertyRetrievedAt,
    status: missing.length ? "needs_review" : "completed",
    assessor,
    area,
    reportedHeating: heating ? { fuel: heating.fuel, type: heating.type } : null,
    reference: {
      version: reference.version,
      source: reference.source,
      sha256: reference.sha256,
      count: homes.length,
      effectiveCount: Math.round(effectiveCount),
      geography,
      ids: homes.map((h) => h.id),
    },
    pricing: { marginPct: settings.marginPct, laborRate: settings.laborRate },
    rates: REFERENCE_RATES,
    options,
    recommendedOptionId: recommended?.id ?? null,
    selectedOptionId: recommended?.id ?? null,
    recommendationReason: `${recommendationReason} ${homes.length ? "Among these candidates, modeled coverage is prioritized, then lower installed cost." : "No supported energy cohort is available; this is a provisional budget option, not a sizing recommendation. Savings are withheld."} Whole-home replacement requires a load calculation and confirmed distribution design.`,
    assumptions,
    missing,
  };
}
