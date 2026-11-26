/** Browser- and server-safe helpers shared by CSV import/export and the public lead API. */
import { LEAD_STATUSES, leadInputSchema, SERVICE_TYPES } from "./schemas";

export const CSV_MAX_ROWS = 500;

export const CSV_HEADERS = [
  "name",
  "email",
  "phone",
  "address",
  "service_type",
  "status",
  "source",
  "estimated_value",
  "notes",
  "owner_email",
  "installation_stage",
] as const;

export function normalizeEmail(email: string | null | undefined): string | null {
  const v = (email ?? "").trim().toLowerCase();
  return v ? v : null;
}

/** Digits only, so "(555) 012-3456" and "555.012.3456" match. */
export function normalizePhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 7 ? digits : null;
}

/** Lowercase, dash-separated source label, e.g. "Google Ads" -> "google-ads". */
export function normalizeSource(source: string | null | undefined, fallback: string): string {
  const v = (source ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return v || fallback;
}

const preLeadSources = new Set([
  "website",
  "csv-import",
  "pre-lead",
  "inquiry",
  "import",
  "property-explorer",
]);

export function csvImportSource(source: string | undefined, destination: string | undefined) {
  if (destination === "pre-lead") return "pre-lead";
  const normalized = normalizeSource(source, destination ?? "crm-import");
  // The placement trigger uses these values to route inquiries out of Leads.
  return destination === "crm-import" && preLeadSources.has(normalized) ? "crm-import" : normalized;
}

/** Minimal RFC 4180 parser: quoted fields, escaped quotes, CRLF. */
export function parseCsv(text: string, keepBlankRows = false): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return keepBlankRows ? rows : rows.filter(hasCsvValue);
}

const hasCsvValue = (row: string[]) => row.some((cell) => cell.trim() !== "");

function escapeCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: readonly string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(escapeCell).join(",")).join("\r\n");
}

/** Turns parsed CSV rows into header-keyed objects. Unknown columns are ignored. */
const csvHeader = (header: string) => header.trim().toLowerCase().replace(/\s+/g, "_");
const aliases = new Map([
  ["full_name", "name"],
  ["full_address", "address"],
  ["email_address", "email"],
  ["phone_number", "phone"],
  ["lead_source", "source"],
]);

export function csvToRecords(rows: string[][]): Record<string, string>[] {
  const [head, ...body] = rows;
  if (!head) return [];
  const keys = head.map(csvHeader);
  return body.map((r) => {
    const rec: Record<string, string> = {};
    keys.forEach((k, i) => {
      if ((CSV_HEADERS as readonly string[]).includes(k)) rec[k] = (r[i] ?? "").trim();
    });
    keys.forEach((k, i) => {
      const alias = aliases.get(k);
      if (alias && !rec[alias] && r[i]?.trim()) rec[alias] = r[i].trim();
    });
    if (!rec["name"]) {
      const name = ["first_name", "last_name"]
        .map((k) => r[keys.indexOf(k)]?.trim())
        .filter(Boolean)
        .join(" ");
      if (name) rec["name"] = name;
    }
    return rec;
  });
}

export function readLeadImportCsv(csv: string) {
  const allRows = parseCsv(csv, true);
  const headerIndex = allRows.findIndex(hasCsvValue);
  const rows = headerIndex < 0 ? [] : allRows.slice(headerIndex);
  const records = csvToRecords(rows)
    .map((data, index) => ({ data, rowNumber: headerIndex + index + 2 }))
    .filter((_, index) => hasCsvValue(rows[index + 1]!));
  if (!records.length)
    throw new Error("This CSV has no lead rows. Add at least one lead below the header.");
  if (records.length > CSV_MAX_ROWS)
    throw new Error(
      `This file has ${records.length} rows. Split it into CSV files of ${CSV_MAX_ROWS} rows or fewer.`,
    );
  const headers = new Set(rows[0]!.map(csvHeader).map((key) => aliases.get(key) ?? key));
  if (!headers.has("name") && !headers.has("first_name") && !headers.has("last_name"))
    throw new Error(
      "Add a Name column or First Name and Last Name columns, then upload the CSV again.",
    );
  if (!headers.has("email") && !headers.has("phone"))
    throw new Error("Add an Email or Phone column, then upload the CSV again.");
  return records;
}

export function parseLeadImportRow(record: Record<string, string>, intake: boolean) {
  return leadInputSchema.safeParse({
    name: record["name"] ?? "",
    email: record["email"] ?? "",
    phone: record["phone"] || undefined,
    address: record["address"] || undefined,
    service_type: (record["service_type"] || "solar").toLowerCase(),
    status: intake ? "new" : (record["status"] || "new").toLowerCase(),
    source: record["source"] || undefined,
    estimated_value: record["estimated_value"]
      ? record["estimated_value"].replace(/[$,\s]/g, "")
      : undefined,
    notes: record["notes"] || undefined,
  });
}

export function leadImportIssue(
  result: Extract<ReturnType<typeof parseLeadImportRow>, { success: false }>,
) {
  const issue = result.error.issues[0];
  switch (issue?.path[0]) {
    case "service_type":
      return `Choose a service type. Accepted values are ${SERVICE_TYPES.join(", ")}.`;
    case "status":
      return `Choose a lead status. Accepted values are ${LEAD_STATUSES.join(", ")}.`;
    case "name":
      return "Enter a lead name of up to 160 characters.";
    case "address":
      return "Shorten the address to 300 characters or fewer.";
    case "source":
      return "Shorten the lead source to 60 characters or fewer.";
    case "notes":
      return "Shorten the notes to 4,000 characters or fewer.";
    case "estimated_value":
      return "Enter an estimated value between $0 and $100,000,000.";
    case "email":
    case "phone":
      return issue.message;
    default:
      return "Check this row against the sample CSV and try again.";
  }
}
