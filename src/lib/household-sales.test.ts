import { expect, it } from "vitest";
import { seesAllHouseholds, successfulContact } from "./household-sales";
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
