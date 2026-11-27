import { describe, expect, it } from "vitest";
import {
  csvToRecords,
  csvImportSource,
  leadImportIssue,
  normalizeEmail,
  normalizePhone,
  normalizeSource,
  parseCsv,
  parseLeadImportRow,
  readLeadImportCsv,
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
  it("accepts contact headers used by common Airtable views", () => {
    expect(
      readLeadImportCsv(
        "\nFirst Name,Last Name,Email Address,Full Address,Lead Source,Audit Status\n\nJane,Doe,jane@example.test,1 Main Street,Referral,Complete",
      ),
    ).toEqual([
      {
        rowNumber: 4,
        data: {
          name: "Jane Doe",
          email: "jane@example.test",
          address: "1 Main Street",
          source: "Referral",
        },
      },
    ]);
  });
  it("explains missing columns and does not expose validation enums as raw errors", () => {
    expect(() => readLeadImportCsv("First Name,Full Address\nJane,1 Main Street")).toThrow(
      "Add an Email or Phone column",
    );
    const invalid = parseLeadImportRow(
      { name: "Jane", email: "jane@example.test", service_type: "Heat Pump" },
      false,
    );
    if (invalid.success) throw new Error("Expected the service type to be rejected");
    expect(leadImportIssue(invalid)).toBe(
      "Choose a service type. Accepted values are solar, hvac, roofing.",
    );
  });
  it("honors the selected import destination when processing inquiry labels and status", () => {
    expect(csvImportSource("Website", "crm-import")).toBe("crm-import");
    expect(csvImportSource("Property Explorer", "crm-import")).toBe("crm-import");
    expect(csvImportSource("Partner", "crm-import")).toBe("partner");
    expect(csvImportSource("Partner", "pre-lead")).toBe("pre-lead");
    const row = { name: "Jane", email: "jane@example.test", status: "audit complete" };
    expect(parseLeadImportRow(row, true)).toMatchObject({ success: true, data: { status: "new" } });
    expect(parseLeadImportRow(row, false).success).toBe(false);
  });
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
