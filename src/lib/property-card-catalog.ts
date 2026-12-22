import { z } from "zod";
import { isUnbuiltParcel } from "./parcel-fuel.ts";

export const propertyCatalogRow = z.tuple([
  z.number().int().positive(), // Object ID
  z.string().nullable(), // Assessment key
  z.string().min(1), // Site address
  z.string(), // Street
  z.string(), // Use description
  z.enum(["residential", "commercial", "industrial", "other"]),
  z.number().int().nonnegative(), // Geometry chunk
]);
export type PropertyCatalogRow = z.infer<typeof propertyCatalogRow>;
export const propertyCatalogRows = z.array(propertyCatalogRow);

export function isResidentialPropertyCard([, , , , useDescription, category]: PropertyCatalogRow) {
  return (
    category === "residential" &&
    !isUnbuiltParcel(useDescription) &&
    !/\b(?:vacant|mixed[ -]+use|accessory land|residential land)\b/i.test(useDescription)
  );
}

export function propertyCatalogPath(townId: number, version: string) {
  return `catalog/v1/${townId}/${version}.json.gz`;
}

const streetFromAddress = (address: string) =>
  address.replace(/^\d+[a-z]?(?:\s*[-/]\s*\d+[a-z]?)?\s+/i, "").replace(/\s+#.*$/, "");
const compare = new Intl.Collator("en-US", { numeric: true, sensitivity: "base" }).compare;
export function sortPropertyCatalog(rows: PropertyCatalogRow[]) {
  return rows.sort((a, b) => compare(a[3], b[3]) || compare(a[2], b[2]) || a[0] - b[0]);
}

export function catalogStreet(street: string, address: string) {
  return street || streetFromAddress(address);
}

function catalogMatcher(input: string) {
  const normalize = (value: string) =>
    value
      .toUpperCase()
      .replace(/[.,]/g, "")
      .replace(/\s*(?:#|\s+(?:UNIT|APT|SUITE)\s+)\s*/g, " #")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/\bSTREET\b/g, "ST")
      .replace(/\bAVENUE\b/g, "AVE")
      .replace(/\bAV\b/g, "AVE")
      .replace(/\bROAD\b/g, "RD")
      .replace(/\b(?:TE|TER|TERRACE)(?=$|\s+#)/g, "TER")
      .replace(/\bDRIVE\b/g, "DR");
  const text = normalize(input);
  // Catalogs are sorted by street. Reuse the match for adjacent doors without
  // retaining a second normalized copy of the town in server memory.
  let lastStreet: string | undefined;
  let streetMatches = false;
  return (row: PropertyCatalogRow) => {
    if (!text) return true;
    if (row[3] !== lastStreet) {
      lastStreet = row[3];
      streetMatches = normalize(lastStreet).startsWith(text);
    }
    return streetMatches || normalize(row[2]).startsWith(text);
  };
}

export function searchPropertyCatalog(rows: PropertyCatalogRow[], input: string) {
  return rows.filter(catalogMatcher(input));
}

/** Skip nonmatching rows before counting the offset. One extra match proves a next page. */
export function propertyCatalogPage(
  rows: PropertyCatalogRow[],
  input: string,
  offset: number,
  size: number,
  residentialOnly: boolean,
) {
  const matches = catalogMatcher(input);
  const page: PropertyCatalogRow[] = [];
  let skipped = 0;
  for (const row of rows) {
    if (!matches(row) || (residentialOnly && !isResidentialPropertyCard(row))) continue;
    if (skipped++ < offset) continue;
    if (page.length === size) return { page, next: offset + size };
    page.push(row);
  }
  return { page, next: null };
}

/** One extra residential row preserves the exact next-page decision. */
export function catalogPreviewPath(townId: number, version: string, size: number) {
  return `catalog-preview/v1/${townId}/${version}-${size}.json.gz`;
}

export function readCatalogPreview(raw: unknown, townId: number, version: string, size: number) {
  const parsed = z
    .object({
      townId: z.literal(townId),
      version: z.literal(version),
      rows: propertyCatalogRows.max(size + 1),
      complete: z.boolean(),
    })
    .safeParse(raw);
  if (!parsed.success) return null;
  const { rows, complete } = parsed.data;
  if (complete !== rows.length <= size || !rows.every(isResidentialPropertyCard)) return null;
  return rows;
}
