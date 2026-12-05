import { expect, it } from "vitest";
import {
  canMoveHouseholdToLeads,
  householdOutcome,
  seesAllHouseholds,
  successfulContact,
} from "./household-sales";
import { householdAssignmentEligibility } from "./properties/household";
it("reserves all-household visibility for administrative roles and Manager", () => {
  expect(seesAllHouseholds({ role: "admin", customRoleId: "super_admin" })).toBe(true);
  expect(seesAllHouseholds({ role: "sales", customRoleId: "manager" })).toBe(true);
  for (const customRoleId of ["sales", "viewer", "custom_sales"])
    expect(seesAllHouseholds({ role: "sales", customRoleId })).toBe(false);
});
it("distinguishes a reached household from attempts", () => {
  for (const [type, outcome] of [
    ["call", "Answered"],
    ["text", "Replied"],
    ["visit", "Completed"],
  ])
    expect(successfulContact(type!, outcome!)).toBe(true);
  for (const [type, outcome] of [
    ["call", "No answer"],
    ["call", "Left voicemail"],
    ["text", "Sent"],
    ["visit", "No one home"],
  ])
    expect(successfulContact(type!, outcome!)).toBe(false);
});

it("permits recorded apartment and mixed-use units without admitting standalone businesses", () => {
  expect(
    householdAssignmentEligibility({
      category: "commercial",
      useDescription: "Stores/Apt Com",
      units: null,
    }),
  ).toBe("unit");
  expect(
    householdAssignmentEligibility({
      category: "commercial",
      useDescription: "Mixed use",
      residentialArea: 900,
      units: null,
    }),
  ).toBe("unit");
  expect(
    householdAssignmentEligibility({ category: "commercial", useDescription: "Offices", units: 3 }),
  ).toBeNull();
  expect(
    householdAssignmentEligibility({
      category: "residential",
      useDescription: "Vacant, residential land",
      units: null,
    }),
  ).toBeNull();
});

it("marks conversion distinctly and enables household qualification only after interest", () => {
  expect(householdOutcome({ is_prelead: false, outreach_status: "interested" })).toBe("converted");
  expect(householdOutcome({ is_prelead: true, outreach_status: "visited" })).toBe("visited");
  expect(householdOutcome({ is_prelead: true })).toBe("not_contacted");
  expect(canMoveHouseholdToLeads("interested")).toBe(true);
  expect(canMoveHouseholdToLeads("follow_up")).toBe(false);
});
