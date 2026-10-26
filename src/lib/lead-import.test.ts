import { describe, expect, it } from "vitest";
import {
  csvToRecords,
  normalizeEmail,
  normalizePhone,
  normalizeSource,
  parseCsv,
  toCsv,
} from "./lead-import";

describe("duplicate matching keys", () => {
  it("matches emails case-insensitively", () => {
    expect(normalizeEmail("  Jane@Example.COM ")).toBe("jane@example.com");
  });
  it("matches phones by digits only", () => {
    expect(normalizePhone("(555) 012-3456")).toBe(normalizePhone("555.012.3456"));
  });
  it("ignores phones with fewer than 7 digits", () => {
    expect(normalizePhone("12-34")).toBeNull();
  });
});

describe("source normalization", () => {
  it("turns labels into dash-separated lowercase", () => {
    expect(normalizeSource("Google Ads", "api")).toBe("google-ads");
  });
  it("falls back when empty", () => {
    expect(normalizeSource("  ", "api")).toBe("api");
  });
});

describe("csv", () => {
  it("parses quoted fields with commas and quotes", () => {
    expect(parseCsv('name,notes\r\n"Doe, Jane","said ""hi"""\r\n')).toEqual([
      ["name", "notes"],
      ["Doe, Jane", 'said "hi"'],
    ]);
  });
  it("drops unknown columns", () => {
    expect(
      csvToRecords([
        ["Name", "Secret"],
        ["Jane", "x"],
      ]),
    ).toEqual([{ name: "Jane" }]);
  });
  it("neutralises formula injection on export", () => {
    expect(toCsv(["name"], [["=HYPERLINK(1)"]])).toBe("name\r\n'=HYPERLINK(1)");
  });
});
