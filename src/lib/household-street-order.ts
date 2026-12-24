import { MASSGIS_TOWN_NAMES } from "./massgis-town-names";
import { normalizeStreet } from "./parcel-scope";
import { parcelMunicipality } from "./parcels";
import { mapLabel } from "./parcel-map-view";

export const HOUSEHOLD_LIST_PAGE_SIZE = 25;
export const HOUSEHOLD_LIST_ORDERS = ["street", "newest"] as const;
export type HouseholdListOrder = (typeof HOUSEHOLD_LIST_ORDERS)[number];

export type HouseholdAddressKey = {
  id: string;
  address: string | null;
  property_key: string | null;
  property_unit: string | null;
};

export type HouseholdStreetGroup = {
  key: string;
  street: string;
  town: string;
  total: number;
};

const compareText = new Intl.Collator("en-US", { numeric: true, sensitivity: "base" }).compare;
const townByName = new Map(
  Object.entries(MASSGIS_TOWN_NAMES).map(([id, name]) => [name.toUpperCase(), Number(id)]),
);
const townNamesByLength = [...townByName.keys()].sort((a, b) => b.length - a.length);

function knownTownId(key: string | null) {
  if (!key) return null;
  try {
    const parts: unknown = JSON.parse(key);
    if (
      Array.isArray(parts) &&
      parts.length === 3 &&
      typeof parts[0] === "number" &&
      Number.isInteger(parts[0]) &&
      MASSGIS_TOWN_NAMES[parts[0]] &&
      typeof parts[1] === "string" &&
      typeof parts[2] === "string" &&
      parts[1].length > 0 &&
      parts[2].length > 0
    )
      return parts[0];
  } catch {
    // Legacy imported household without a verified assessment identity.
  }
  return null;
}

function splitAddress(value: string) {
  const parts = value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  let street = parts[0] ?? "";
  const locality =
    parts
      .slice(1)
      .map((part) =>
        part
          .replace(/\s+(?:MA|MASSACHUSETTS)(?:\s+\d{5}(?:-\d{4})?)?$/i, "")
          .replace(/\s+\d{5}(?:-\d{4})?$/, "")
          .trim(),
      )
      .filter(
        (part) =>
          part &&
          !/^(?:MA|MASSACHUSETTS|\d{5}(?:-\d{4})?)$/i.test(part) &&
          !/^(?:UNIT|APT|APARTMENT|SUITE)\b|^#/i.test(part),
      )
      .at(-1) ?? "";
  let town = locality;
  // A recognized town followed by an explicit MA marker is also safe for unpunctuated imports.
  if (parts.length === 1) {
    const state = street.match(/\s+(?:MA|MASSACHUSETTS)(?:\s+\d{5}(?:-\d{4})?)?$/i);
    if (state?.index !== undefined) {
      const before = street.slice(0, state.index).trim();
      const upper = before.toUpperCase();
      const match = townNamesByLength.find((name) => upper.endsWith(" " + name));
      if (match) {
        town = match;
        street = before.slice(0, -match.length).trim();
      }
    }
  }
  const unit = [...parts, street]
    .map((part) =>
      part.match(
        /(?:\s+|^)(?:UNIT|APT|APARTMENT|SUITE)\s*#?\s*([A-Z0-9-]+)\s*$|#\s*([A-Z0-9-]+)\s*$/i,
      ),
    )
    .find((match) => Boolean(match));
  return { street, town, unit: unit?.[1] ?? unit?.[2] ?? "" };
}

function addressParts(row: HouseholdAddressKey) {
  const parsed = splitAddress(row.address?.trim() ?? "");
  const townId = knownTownId(row.property_key);
  const locality = parcelMunicipality(parsed.town).trim().toUpperCase();
  const addressTownId = townByName.get(locality);
  const town =
    townId !== null
      ? MASSGIS_TOWN_NAMES[townId]!
      : addressTownId !== undefined
        ? MASSGIS_TOWN_NAMES[addressTownId]!
        : locality;
  // A town ID, when present, is authoritative. Imported addresses are grouped only by recorded locality.
  const townKey = town.toUpperCase();
  // Parse a complete house-number prefix. A range must contain an explicit separator
  // and a second whole number/token, so an ordinary numeric street (e.g. 1ST ST) stays intact.
  const match = parsed.street.match(
    /^(\d+[A-Z]?)(?:(?:\s*[-\u2013\u2014]\s*|\/)(\d+[A-Z]?))?(\s+\d+\/\d+)?\s+(.+)$/i,
  );
  const streetKey = match
    ? normalizeStreet(match[4]!.replace(/\s+APARTMENT\b.*$/i, "")).trim()
    : "";
  const houseNumber = match ? (match[1]! + (match[3] ?? "")).toUpperCase() : "";
  const rangeEnd = match?.[2]?.toUpperCase() ?? "";
  const unit = row.property_unit?.startsWith("unit:") ? row.property_unit.slice(5) : parsed.unit;

  return {
    townKey,
    streetKey,
    houseNumber,
    rangeEnd,
    unit,
    address: parsed.street,
    group: {
      key: JSON.stringify([townKey, streetKey]),
      town: town ? mapLabel(town.toUpperCase()) : "Town not recorded",
      street: streetKey ? mapLabel(streetKey) : "Address needs review",
    },
  };
}

function compareKnown(a: string, b: string) {
  return a && b ? compareText(a, b) || (a < b ? -1 : a > b ? 1 : 0) : a ? -1 : b ? 1 : 0;
}

/** Sort the full authorized, filtered metadata set once, then select the requested page. */
export function streetOrderedHouseholdPage<T extends HouseholdAddressKey>(
  rows: readonly T[],
  page: number,
  pageSize = HOUSEHOLD_LIST_PAGE_SIZE,
) {
  const ordered = rows.map((row) => ({ row, parts: addressParts(row) }));
  ordered.sort(
    (a, b) =>
      compareKnown(a.parts.townKey, b.parts.townKey) ||
      compareKnown(a.parts.streetKey, b.parts.streetKey) ||
      compareKnown(a.parts.houseNumber, b.parts.houseNumber) ||
      compareText(a.parts.rangeEnd, b.parts.rangeEnd) ||
      compareText(a.parts.unit, b.parts.unit) ||
      compareText(a.parts.address, b.parts.address) ||
      a.row.id.localeCompare(b.row.id),
  );
  const counts = new Map<string, number>();
  for (const { parts } of ordered) {
    const key = parts.group.key;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const start = (page - 1) * pageSize;
  return {
    total: ordered.length,
    page: ordered.slice(start, start + pageSize).map(({ row, parts }) => ({
      id: row.id,
      streetGroup: { ...parts.group, total: counts.get(parts.group.key)! },
    })),
  };
}
