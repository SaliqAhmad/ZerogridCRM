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

export function searchPropertyCatalog(rows: PropertyCatalogRow[], input: string) {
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
  return text
    ? rows.filter((row) => normalize(row[2]).startsWith(text) || normalize(row[3]).startsWith(text))
    : rows;
}
