import { expect, it } from "vitest";
import {
  canMoveHouseholdToLeads,
  outreachRollback,
  householdOutcome,
  householdMarker,
  leadLifecycle,
  isInquiryLead,
  parseInquiryDetails,
  seesAllHouseholds,
  successfulContact,
} from "./household-sales";
it("allows repeated outcomes and flags earlier outreach stages including reopening a decline", () => {
  expect(outreachRollback("visited", "contacted")).toBe(true);
  expect(outreachRollback("not_interested", "interested")).toBe(true);
  expect(outreachRollback("follow_up", "follow_up")).toBe(false);
  expect(outreachRollback("visited", "interested")).toBe(false);
});
it("keeps outreach separate from proposal, delivery and won stages", () => {
  expect(leadLifecycle("qualified", "assessment")).toBe("lead");
  expect(leadLifecycle("quoted", "proposal")).toBe("lead");
  expect(leadLifecycle("quoted", "sign_proposal")).toBe("lead");
  expect(leadLifecycle("quoted", "send_to_hpc")).toBe("project");
  expect(leadLifecycle("qualified", "permits")).toBe("project");
  expect(leadLifecycle("won", "permits")).toBe("customer");
  expect(
    householdMarker({ is_prelead: true, outreach_status: "visited", lifecycle: "customer" }),
  ).toBe("visited");
});
import { householdAssignmentEligibility } from "./properties/household";
it("reserves all-household visibility for administrative roles", () => {
  expect(seesAllHouseholds({ role: "admin", customRoleId: "super_admin" })).toBe(true);
  expect(seesAllHouseholds({ role: "admin", customRoleId: "admin" })).toBe(true);
  for (const customRoleId of ["sales", "custom_sales"])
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

it("parses structured website inquiry tags and client notes", () => {
  expect(
    parseInquiryDetails(
      "[Inquiry Type: Heat Pump] [Average Monthly Bill: $300]\nClient Notes: Looking for 3 zones",
    ),
  ).toEqual({
    tags: ["Inquiry Type: Heat Pump", "Average Monthly Bill: $300"],
    text: "Looking for 3 zones",
  });
  expect(parseInquiryDetails(null)).toEqual({ tags: [], text: "" });
  expect(isInquiryLead("website")).toBe(true);
  expect(isInquiryLead("property-explorer")).toBe(false);
});

it("suggests statuses from successful contact without replacing a sales decision", async () => {
  const { suggestedOutreachStatus } = await import("./household-sales");
  expect(suggestedOutreachStatus("not_contacted", "call", "No answer")).toBe("not_contacted");
  expect(suggestedOutreachStatus("not_contacted", "text", "Sent")).toBe("not_contacted");
  expect(suggestedOutreachStatus("not_contacted", "call", "Answered")).toBe("contacted");
  expect(suggestedOutreachStatus("not_contacted", "text", "Replied")).toBe("contacted");
  expect(suggestedOutreachStatus("contacted", "visit", "Completed")).toBe("visited");
  for (const status of ["follow_up", "interested", "not_interested"] as const)
    expect(suggestedOutreachStatus(status, "visit", "Completed")).toBe(status);
});
