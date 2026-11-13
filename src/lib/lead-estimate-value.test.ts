import { expect, it } from "vitest";
import { estimateLeadValue } from "./lead-estimate-value";
import { leadUpdateSchema } from "./schemas";

it("carries the selected customer installation budget instead of savings or the recommended alternative", () => {
  const payload = {
    method: "automatic-heating-screen-v1",
    selectedOptionId: "selected",
    recommendedOptionId: "recommended",
    options: [
      { id: "recommended", installedCost: { low: 8000, typical: 10000, high: 12000 } },
      {
        id: "selected",
        installedCost: { low: 17000, typical: 22000.55, high: 28000 },
        annualSavings: { typical: 1000 },
      },
    ],
  };
  expect(estimateLeadValue(payload)).toBe(22000.55);
  expect(estimateLeadValue({ ...payload, selectedOptionId: null })).toBe(10000);
  expect(estimateLeadValue({ ...payload, selectedOptionId: "removed" })).toBeNull();
});
it("uses the manual installed price before incentives and does not fabricate missing values", () => {
  expect(
    estimateLeadValue({
      method: "manual",
      results: { installedPrice: 25000, netInvestment: 18000, annualSavings: 1000 },
    }),
  ).toBe(25000);
  for (const installedPrice of [undefined, null, "25000", -1, Infinity, 100_000_001])
    expect(estimateLeadValue({ results: { installedPrice } })).toBeNull();
  expect(estimateLeadValue(null)).toBeNull();
});
it("does not turn an empty lead value into zero when a contact is edited", () => {
  const input = {
    name: "Test",
    email: "test@example.com",
    service_type: "hvac",
    estimated_value: "",
  };
  expect(leadUpdateSchema.parse(input).estimated_value).toBeUndefined();
  expect(leadUpdateSchema.parse({ ...input, estimated_value: 0 }).estimated_value).toBe(0);
  expect(leadUpdateSchema.parse({ ...input, estimated_value: "23456.78" }).estimated_value).toBe(
    23456.78,
  );
});
