import { propertyAddress } from "./parcel-scope";
import type { PropertyCatalogRow } from "./property-card-catalog";

const unit = (address: string) =>
  address.match(/(?:#\s*|\s+(?:UNIT|APT|SUITE)\s+)([A-Z0-9-]+)\s*$/i)?.[1]?.toUpperCase();

export function exactPropertyAddress(rows: PropertyCatalogRow[], input: string) {
  const wanted = propertyAddress(input);
  if (!wanted) return null;
  const wantedUnit = unit(input);
  if (!wantedUnit && /#|\s(?:UNIT|APT|SUITE)\s*$/i.test(input)) return null;
  const matches = rows.filter((row) => {
    const parsed = propertyAddress(row[2]);
    if (!parsed || parsed.number !== wanted.number) return false;
    const rowUnit = unit(row[2]);
    if (wantedUnit) return parsed.street === wanted.street && rowUnit === wantedUnit;
    // Also consider suffixes such as unlabelled unit numbers when deciding whether to auto-open.
    return parsed.street === wanted.street || parsed.street.startsWith(wanted.street + " ");
  });
  const match = matches[0];
  if (
    matches.length !== 1 ||
    !match ||
    propertyAddress(match[2])?.street !== wanted.street ||
    unit(match[2]) !== wantedUnit
  )
    return null;
  return match;
}
