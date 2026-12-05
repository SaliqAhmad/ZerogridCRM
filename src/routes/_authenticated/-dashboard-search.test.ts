import { expect, it } from "vitest";
import { Route } from "./dashboard";

const validateSearch = Route.options.validateSearch;
if (typeof validateSearch !== "function") throw new Error("Dashboard search validator is missing");

it("preserves calendar selections even when another Dashboard tab is active", () => {
  const selection = {
    tab: "today",
    calendarDay: "2028-02-29",
    calendarView: "month",
    calendarMember: "12345678-1234-4234-8234-123456789abc",
    calendarWork: "workflow",
  };
  expect(validateSearch(selection)).toEqual(selection);
});

it("ignores malformed calendar selections", () => {
  expect(
    validateSearch({
      calendarDay: "2026-02-29",
      calendarView: "year",
      calendarMember: "invalid",
      calendarWork: ["task"],
    }),
  ).toEqual({});
});
