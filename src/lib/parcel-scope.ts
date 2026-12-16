import { union } from "@turf/union";
import { difference } from "@turf/difference";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import type { Feature, Polygon, MultiPolygon } from "geojson";
import {
  parcelBounds,
  parcelDisplayCollection,
  type ParcelCollection,
  type ParcelFeature,
} from "./parcels";

export type ScopePolygon = Feature<Polygon | MultiPolygon>;
export type ParcelScope = {
  kind: "address" | "street";
  label: string;
  geometry: ScopePolygon;
  mask: ScopePolygon;
  bounds: [number, number, number, number];
  footprints: string[];
};
const suffixes: Record<string, string> = {
  ST: "STREET",
  RD: "ROAD",
  AVE: "AVENUE",
  AV: "AVENUE",
  DR: "DRIVE",
  LN: "LANE",
  CT: "COURT",
  CIR: "CIRCLE",
  CR: "CIRCLE",
  PL: "PLACE",
  TE: "TERRACE",
  TER: "TERRACE",
  TRL: "TRAIL",
  PKWY: "PARKWAY",
  HWY: "HIGHWAY",
  WAY: "WAY",
  WY: "WAY",
  BLVD: "BOULEVARD",
};
const directions: Record<string, string> = {
  N: "NORTH",
  S: "SOUTH",
  E: "EAST",
  W: "WEST",
  NE: "NORTHEAST",
  NW: "NORTHWEST",
  SE: "SOUTHEAST",
  SW: "SOUTHWEST",
};
// Some town catalogs retain part of the house range or a unit number.
// Only merge these variants when the plain street exists in the same town.
const streetEndings = new Set(Object.values(suffixes));
export function catalogStreetName(value: string, recorded: ReadonlySet<string>) {
  const name = normalizeStreet(value);
  const stripped = name.replace(/^\d+(?:-\d+)*\s+/, "").replace(/\s+\d+(?:-\d+)*$/, "");
  if (stripped === name) return name;
  const candidate = normalizeStreet(stripped);
  const words = candidate.split(" ");
  return words.length > 1 && streetEndings.has(words.at(-1)!) && recorded.has(candidate)
    ? candidate
    : name;
}

export function normalizeStreet(value: string) {
  const words = value
    .split(",")[0]!
    .toUpperCase()
    .replace(/\s*#.*$/, "")
    .replace(/\s+(UNIT|APT|SUITE)\b.*$/, "")
    .replace(/[^A-Z0-9' -]/g, " ")
    .trim()
    .split(/\s+/);
  if (words.length > 2 && directions[words[0]!]) words[0] = directions[words[0]!]!;
  const last = words.length - 1;
  if (words.length > 2 && directions[words[last]!]) words[last] = directions[words[last]!]!;
  const suffixIndex = Object.values(directions).includes(words[last] ?? "") ? last - 1 : last;
  const tail = words[suffixIndex];
  if (tail && suffixes[tail]) words[suffixIndex] = suffixes[tail]!;
  return words.join(" ");
}
export function propertyAddress(value: string) {
  const first = value.split(",")[0]!.trim().toUpperCase();
  const match = first.match(/^(\d+[A-Z]?(?:[-/]\d+[A-Z]?)?)\s+(.+)$/);
  return match ? { number: match[1]!, street: normalizeStreet(match[2]!) } : null;
}
export function streetVariants(value: string) {
  const canonical = normalizeStreet(value);
  const words = canonical.split(" ");
  const suffixIndex = Object.values(directions).includes(words[words.length - 1] ?? "")
    ? words.length - 2
    : words.length - 1;
  let variants: string[][] = [[]];
  words.forEach((word, i) => {
    const options = [word];
    if (i === suffixIndex)
      options.push(
        ...Object.entries(suffixes)
          .filter(([, full]) => full === word)
          .map(([short]) => short),
      );
    if (i === 0 || i === words.length - 1)
      options.push(
        ...Object.entries(directions)
          .filter(([, full]) => full === word)
          .map(([short]) => short),
      );
    variants = variants.flatMap((prefix) => [...new Set(options)].map((part) => [...prefix, part]));
  });
  return [...new Set(variants.map((parts) => parts.join(" ")))];
}
export function matchedAddressFootprints(collection: ParcelCollection, address: string) {
  const wanted = propertyAddress(address);
  if (!wanted) return [];
  return [
    ...new Set(
      collection.features
        .filter((f) => {
          const actual = propertyAddress(f.properties.address);
          return actual?.number === wanted.number && actual.street === wanted.street;
        })
        .map((f) => f.properties.footprint),
    ),
  ];
}
export function scopeContains(scope: ParcelScope, longitude: number, latitude: number) {
  return booleanPointInPolygon([longitude, latitude], scope.geometry);
}
export function makeParcelScope(
  kind: ParcelScope["kind"],
  label: string,
  collection: ParcelCollection,
  corridor?: ScopePolygon,
): ParcelScope {
  const features: ScopePolygon[] = parcelDisplayCollection(collection).features.map((f) => ({
    type: "Feature",
    geometry: f.geometry,
    properties: {},
  }));
  if (corridor) features.push(corridor);
  if (!features.length) throw new Error("No geographic boundary was found for this search");
  const geometry =
    features.length === 1 ? features[0]! : union({ type: "FeatureCollection", features });
  if (!geometry) throw new Error("Could not build search boundary");
  const world: ScopePolygon = {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [-180, -85],
          [180, -85],
          [180, 85],
          [-180, 85],
          [-180, -85],
        ],
      ],
    },
  };
  const mask = difference({ type: "FeatureCollection", features: [world, geometry] });
  if (!mask) throw new Error("Could not build search mask");
  const bounds = parcelBounds({ geometry: geometry.geometry } as ParcelFeature);
  return {
    kind,
    label,
    geometry,
    mask,
    bounds,
    footprints: [...new Set(collection.features.map((f) => f.properties.footprint))],
  };
}

/** Aspect-aware camera envelope: padding is masked, never additional property access. */
export function scopeNavigationBounds(
  bounds: ParcelScope["bounds"],
  width: number,
  height: number,
): ParcelScope["bounds"] {
  const x = (lon: number) => (lon + 180) / 360;
  const y = (lat: number) =>
    (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
  const lon = (v: number) => v * 360 - 180;
  const lat = (v: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180) / Math.PI;
  const [w, s, e, n] = bounds;
  const cx = (x(w) + x(e)) / 2,
    cy = (y(s) + y(n)) / 2;
  const aspect = Math.max(1, width) / Math.max(1, height);
  let dx = Math.max((x(e) - x(w)) * 1.3, 0.000004),
    dy = Math.max((y(s) - y(n)) * 1.3, 0.000004);
  if (dx / dy < aspect) dx = dy * aspect;
  else dy = dx / aspect;
  return [lon(cx - dx / 2), lat(cy + dy / 2), lon(cx + dx / 2), lat(cy - dy / 2)];
}
