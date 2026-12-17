import { expect, it } from "vitest";
import { mobileDeadlineLabel, mobileLeadLabel } from "./lead-mobile-labels";

it.each([
  ["Create a Proposal", "Proposal"],
  ["Mass Save Assessment Scheduled", "Assessment booked"],
  ["General Rebates", "Rebates"],
  ["Turnkey", "Turnkey"],
  ["Custom project review", "Custom project review"],
  ["", ""],
])("shortens %s while preserving custom labels", (label, expected) => {
  expect(mobileLeadLabel(label)).toBe(expected);
});
it.each([
  [null, "No deadline"],
  [-14, "14d overdue"],
  [-1, "1d overdue"],
  [0, "Due today"],
  [1, "Due in 1d"],
  [30, "Due in 30d"],
] as const)("formats deadline %s without repeating the stage", (daysRemaining, expected) => {
  expect(mobileDeadlineLabel({ daysRemaining })).toBe(expected);
});
