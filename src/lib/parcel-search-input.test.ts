import { describe, expect, it } from "vitest";
import { isTownSearchInput } from "./parcel-search-input";

describe("map search routing", () => {
  it.each([
    "Gorham Street",
    "Gorham St.",
    "Main Ave",
    "River Rd",
    "Pine Grove Dr",
    "Main St W",
    "Central St, Lowell",
    "123 Central St",
  ])("routes %s to street/address search", (input) => {
    expect(isTownSearchInput(input)).toBe(false);
  });
  it.each(["Lowell", "North Andover", "Boston, MA"])("retains town lookup for %s", (input) => {
    expect(isTownSearchInput(input)).toBe(true);
  });
  it("honors a chosen locator result", () => {
    expect(isTownSearchInput("Lowell", undefined, true)).toBe(false);
    expect(isTownSearchInput("Lowell", "town", true)).toBe(true);
  });
});
