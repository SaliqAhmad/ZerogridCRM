import { describe, expect, it } from "vitest";
import { streetOrderedHouseholdPage, type HouseholdAddressKey } from "./household-street-order";

const home = (
  id: string,
  address: string | null,
  town?: number,
  unit: string | null = "single",
): HouseholdAddressKey => ({
  id,
  address,
  property_key: town ? JSON.stringify([town, "plot-" + id, "record-" + id]) : null,
  property_unit: unit,
});

describe("household street order", () => {
  it("groups known municipality and normalized street before sorting numeric house and unit numbers", () => {
    const rows = [
      home("lowell100", "100 CEDAR ST", 160),
      home("lowell10unit10", "10 Cedar Street Apt 10", 160, "unit:10"),
      home("boston", "2 Cedar Street", 35),
      home("lowell2", "2 CEDAR ST", 160),
      home("lowell10unit2", "10 CEDAR ST", 160, "unit:2"),
      home("lowell18", "18 Cedar Street, Lowell, MA 01852"),
      home("main", "24 MAIN ST", 160),
      home("lowell10unitA", "10 Cedar Street #A", 160, "unit:A"),
      home("missing", null),
    ];
    const result = streetOrderedHouseholdPage(rows, 1);
    expect(result.page.map((row) => row.id)).toEqual([
      "boston",
      "lowell2",
      "lowell10unit2",
      "lowell10unit10",
      "lowell10unitA",
      "lowell18",
      "lowell100",
      "main",
      "missing",
    ]);
    expect(result.page[0]?.streetGroup).toMatchObject({
      town: "Boston",
      street: "Cedar Street",
      total: 1,
    });
    expect(result.page[1]?.streetGroup).toMatchObject({
      town: "Lowell",
      street: "Cedar Street",
      total: 6,
    });
    expect(result.page[7]?.streetGroup).toMatchObject({
      town: "Lowell",
      street: "Main Street",
      total: 1,
    });
    expect(result.page[8]?.streetGroup).toMatchObject({
      town: "Town not recorded",
      street: "Address needs review",
    });
    expect(rows[0]?.id).toBe("lowell100");
  });
  it("uses the verified assessment town even if input locality differs and recognizes Boston postal localities", () => {
    const rows = [
      home("a", "10 Main St, Boston, MA", 160),
      home("b", "2 Main Street, Dorchester, MA 02122"),
      home("c", "5 Main Street, Lowell MA 01852"),
      home("d", "4 Main St Lowell MA 01852"),
      home("e", "3 Main Street"),
      { ...home("f", "9 Main Street"), property_key: "not-json" },
    ];
    const result = streetOrderedHouseholdPage(rows, 1);
    expect(result.page.map((row) => row.id)).toEqual(["b", "d", "c", "a", "e", "f"]);
    expect(result.page[0]?.streetGroup.town).toBe("Boston");
    expect(result.page[1]?.streetGroup).toMatchObject({ town: "Lowell", total: 3 });
    expect(result.page[4]?.streetGroup).toMatchObject({ town: "Town not recorded", total: 2 });
  });
  it("groups assessor house-number ranges by street and sorts start, end and units", () => {
    const rows = [
      home("20", "20 WYVERN ST, ROSLINDALE, MA 02131"),
      home("long-range", "10 - 20 WYVERN ST, ROSLINDALE, MA 02131"),
      home("10a", "10A WYVERN ST, ROSLINDALE, MA 02131"),
      home("range-u10", "10-10A WYVERN ST", 35, "unit:10"),
      home("2", "2 WYVERN ST", 35),
      home("range-u2", "10 - 10A WYVERN ST, ROSLINDALE, MA 02131", 35, "unit:2"),
      home("10", "10 WYVERN STREET", 35),
      home("range-dash", "10 \u2013 12 WYVERN ST", 35),
      home("range-slash", "10/14 WYVERN ST", 35),
      home("numeric-street", "10 1ST ST", 35),
      home("fraction", "10 1/2 WYVERN ST", 35),
    ];
    const result = streetOrderedHouseholdPage(rows, 1);
    expect(result.page.map((row) => row.id)).toEqual([
      "numeric-street",
      "2",
      "10",
      "range-u2",
      "range-u10",
      "range-dash",
      "range-slash",
      "long-range",
      "fraction",
      "10a",
      "20",
    ]);
    expect(result.page[0]?.streetGroup).toMatchObject({ street: "1st Street", total: 1 });
    for (const row of result.page.slice(1)) {
      expect(row.streetGroup).toMatchObject({ street: "Wyvern Street", town: "Boston", total: 10 });
    }
    expect(streetOrderedHouseholdPage([...rows].reverse(), 1)).toEqual(result);
  });
  it("retains distinct units and deterministic ties across a page boundary", () => {
    const rows = Array.from({ length: 61 }, (_, index) =>
      home("row-" + String(index + 1).padStart(3, "0"), index + 1 + " Main St", 160),
    ).reverse();
    const first = streetOrderedHouseholdPage(rows, 1);
    const second = streetOrderedHouseholdPage(rows, 2);
    const third = streetOrderedHouseholdPage(rows, 3);
    expect(first.total).toBe(61);
    expect(first.page.at(-1)?.id).toBe("row-025");
    expect(second.page[0]?.id).toBe("row-026");
    expect(second.page.at(-1)?.id).toBe("row-050");
    expect(third.page[0]?.id).toBe("row-051");
    expect(third.page.at(-1)?.id).toBe("row-061");
    expect(second.page[0]?.streetGroup.total).toBe(61);
    expect(streetOrderedHouseholdPage(rows, 4).page).toEqual([]);
    expect(
      streetOrderedHouseholdPage(
        [home("b", "1 Main Street", 160), home("a", "1 Main Street", 160)],
        1,
      ).page.map((row) => row.id),
    ).toEqual(["a", "b"]);
  });
});
