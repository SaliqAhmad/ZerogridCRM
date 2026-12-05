import { describe, expect, it } from "vitest";
import { Route } from "./index";

const validateSearch = Route.options.validateSearch;
if (typeof validateSearch !== "function") throw new Error("Leads search validator is missing");

describe("Leads installation stage search", () => {
  it.each([
    "general_rebates:assessment",
    "turnkey:assessment",
    "custom_heat_pumps:site_visit",
    "unassigned",
  ])("preserves the installation stage filter %s", (installationStage) => {
    expect(validateSearch({ installationStage })).toEqual({ installationStage });
  });

  it.each([
    undefined,
    "all",
    "assessment",
    "general_rebates:",
    "unknown:assessment",
    ["turnkey:assessment"],
  ])("ignores invalid or cleared values (%j)", (installationStage) => {
    expect(validateSearch({ installationStage })).toEqual({});
  });
});
