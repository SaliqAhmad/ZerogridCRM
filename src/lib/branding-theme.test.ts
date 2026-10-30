import { expect, it } from "vitest";
import { mergeBrandingTheme } from "./branding-theme";

const businessData = {
  member_roles: { user: "viewer" },
  proposal_access: { user: true },
  custom_roles: [{ id: "custom" }],
  proposals: { quote: { number: "ZG-1" } },
  lead_workflows: { lead: { installation_stage: "completed" } },
  workflow_config: { stages: [] },
};

it("preserves all business data when saving branding", () => {
  expect(
    mergeBrandingTheme(
      { ...businessData, primary: "old", logo_url: "old-logo" },
      { primary: "new" },
    ),
  ).toEqual({ ...businessData, primary: "new" });
});
it("clears only branding when resetting the theme", () => {
  expect(mergeBrandingTheme({ ...businessData, primary: "old" }, null)).toEqual(businessData);
});
it("ignores operational keys even if called with an unparsed object", () => {
  const incoming = { primary: "new", member_roles: { attacker: "admin" } };
  expect(mergeBrandingTheme(businessData, incoming)).toEqual({ ...businessData, primary: "new" });
});
