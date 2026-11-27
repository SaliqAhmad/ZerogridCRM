import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { prepareEstimate, requireEstimateAccess } from "./household-estimates.server";
import { fetchParcels, requireParcelAccess } from "./parcels.server";
import {
  getOrgProposalCatalog,
  getOrgProposalSettings,
  defaultProposalSettings,
} from "./proposals.server";
import { normalizeParcelResponse } from "./parcels";

vi.mock("./parcels.server", () => ({ fetchParcels: vi.fn(), requireParcelAccess: vi.fn() }));
vi.mock("./proposals.server", async (original) => ({
  ...(await original<typeof import("./proposals.server")>()),
  getOrgProposalCatalog: vi.fn(),
  getOrgProposalSettings: vi.fn(),
}));
const inputs = {
  householdType: "single" as const,
  unit: "",
  householdSize: 2,
  currentAnnualCost: 3000,
  proposedAnnualCost: 2000,
  currentCostSource: "Annual bills",
  proposedCostSource: "Installer model",
  incentiveMode: "none" as const,
  incentiveAmount: 0,
  incentiveEvidence: "",
  scope: "Heating replacement",
  items: [{ kind: "equipment" as const, refId: "model", qty: 1, laborHours: 5 }],
};
const parcel = normalizeParcelResponse({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-71, 42],
            [-70.99, 42],
            [-70.99, 42.01],
            [-71, 42],
          ],
        ],
      },
      properties: {
        OBJECTID: 1,
        TOWN_ID: 1,
        LOC_ID: "loc",
        PROP_ID: "prop",
        USE_CODE: "101",
        ZIP: "01801",
        CITY: "Woburn",
      },
    },
  ],
});
const admin = {} as SupabaseClient;
const request = {
  orgId: "org",
  objectId: 1,
  expectedKey: parcel.collection.features[0]!.properties.key!,
  inputs,
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchParcels).mockResolvedValue(parcel);
  vi.mocked(getOrgProposalSettings).mockResolvedValue(defaultProposalSettings());
  vi.mocked(getOrgProposalCatalog).mockResolvedValue({
    equipment: [
      {
        id: "model",
        brand: "Test",
        model: "Heat pump",
        category: "Fujitsu Outdoor",
        btu: 24000,
        description: "test",
        list: 0,
        cost: 1000,
      },
    ],
    costOverrides: { model: 1200 },
    addons: [],
  });
});
it("revalidates the parcel and prices from current server catalog, retaining all inputs and versions", async () => {
  const result = await prepareEstimate(admin, request);
  expect(fetchParcels).toHaveBeenCalledWith({ mode: "detail", objectId: 1 });
  expect(getOrgProposalSettings).toHaveBeenCalledWith(admin, "org", true);
  expect(getOrgProposalCatalog).toHaveBeenCalledWith(admin, "org", true);
  expect(result.payload.pricing.items[0]?.unitCost).toBe(1200);
  expect(result.payload.results.annualSavings).toBe(1000);
  expect(result.payload.results.verifiedIncentives).toBe(0);
  expect(result.payload.reference.verification).toBe("unverified");
  expect(result.payload.inputs).toEqual(inputs);
  expect(result.payload.pricingVersion).toHaveLength(64);
  expect(result.payload.propertyRetrievedAt).toBe(parcel.retrievedAt);
});
it("changes the pricing fingerprint when organization pricing changes while retaining the older payload", async () => {
  const old = await prepareEstimate(admin, request);
  vi.mocked(getOrgProposalSettings).mockResolvedValue({
    ...defaultProposalSettings(),
    laborRate: 200,
  });
  const next = await prepareEstimate(admin, request);
  expect(next.payload.pricingVersion).not.toBe(old.payload.pricingVersion);
  expect(next.payload.results.installedPrice).toBeGreaterThan(old.payload.results.installedPrice);
  expect(old.payload.pricing.laborRate).toBe(125);
});
it("prepares a version without a resident count or income range", async () => {
  const { householdSize: _householdSize, ...requiredInputs } = inputs;
  const { payload } = await prepareEstimate(admin, { ...request, inputs: requiredInputs });
  expect(payload.inputs).not.toHaveProperty("householdSize");
  expect(payload.reference).toMatchObject({ status: "missing_size", range: null });
  expect(payload.results.annualSavings).toBe(1000);
});
it("rejects reassigned parcel identifiers and removed catalog items", async () => {
  await expect(prepareEstimate(admin, { ...request, expectedKey: "wrong" })).rejects.toThrow(
    "identifier changed",
  );
  await expect(
    prepareEstimate(admin, {
      ...request,
      inputs: { ...inputs, items: [{ ...inputs.items[0]!, refId: "removed" }] },
    }),
  ).rejects.toThrow("removed");
});
it("fails closed on current-pricing lookup failure", async () => {
  vi.mocked(getOrgProposalSettings).mockRejectedValue(new Error("pricing unavailable"));
  await expect(prepareEstimate(admin, request)).rejects.toThrow("pricing unavailable");
});
it("requires current membership and proposal access for reads and creation rights for writes", async () => {
  await requireEstimateAccess(admin, "user", "org");
  expect(requireParcelAccess).toHaveBeenLastCalledWith(
    admin,
    "user",
    "org",
    false,
    "proposals.view",
  );
  await requireEstimateAccess(admin, "user", "org", true);
  expect(requireParcelAccess).toHaveBeenLastCalledWith(
    admin,
    "user",
    "org",
    true,
    "proposals.create",
  );
});
