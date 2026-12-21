import type { FeatureCollection, Point } from "geojson";
import type { HouseholdMarker } from "./household-sales";
import { parcelMarkerPosition } from "./parcel-map-marker.ts";
import type { ParcelCategory, ParcelFeature } from "./parcels";
import { combineParcelFuels, matchesParcelFuel, type ParcelFuel } from "./parcel-fuel.ts";
import { mapBoundsCenter, type MapBounds } from "./parcel-map-view.ts";

export type TownMapParcel = {
  location: [number, number];
  key: string | null;
  footprint: string;
  category: ParcelFeature["properties"]["category"];
};

export type TownMapPoint = Omit<TownMapParcel, "key"> & { fuel: ParcelFuel; count: number };
export type TownMapMarkers = FeatureCollection<
  Point,
  {
    footprint: string;
    fill: string;
    outline: string;
    count: number;
    shortCount?: string;
    status?: HouseholdMarker;
    label?: string;
  }
>;

export function townMapParcel({ geometry, properties }: ParcelFeature): TownMapParcel | null {
  const location = parcelMarkerPosition(geometry);
  const { key, footprint, category } = properties;
  return location ? { location, key, footprint, category } : null;
}

export function townMapOverviewPath(townId: number, version: string) {
  return `overview/v1/${townId}/${version}.json.gz`;
}

export function isMapPointInBounds(
  [x, y]: TownMapParcel["location"],
  [west, south, east, north]: MapBounds,
) {
  return x >= west && x <= east && y >= south && y <= north;
}

export function pickTownMapMatch(points: TownMapPoint[], bounds: MapBounds) {
  const [longitude, latitude] = mapBoundsCenter(bounds);
  const longitudeScale = Math.cos((latitude * Math.PI) / 180);
  let nearest: { point: TownMapPoint; distance: number } | undefined;
  for (const point of points) {
    const [x, y] = point.location;
    if (isMapPointInBounds(point.location, bounds)) return { point, visible: true };
    const distance = Math.hypot((x - longitude) * longitudeScale, y - latitude);
    if (!nearest || distance < nearest.distance) nearest = { point, distance };
  }
  return nearest ? { point: nearest.point, visible: false } : null;
}

export function collectTownMapMatches(
  parcels: TownMapParcel[],
  category: ParcelCategory,
  fuels: ParcelFuel[],
  recordedFuel: Map<string, ParcelFuel>,
  matchesCrm: (key: string | null) => boolean,
  groupByFuel = fuels.length > 0,
  bounds?: MapBounds,
) {
  const groups = new Map<string, { parcel: TownMapParcel; assessments: ParcelFuel[] }>();
  for (const parcel of parcels) {
    if ((category !== "all" && category !== parcel.category) || !matchesCrm(parcel.key)) continue;
    if (bounds && !isMapPointInBounds(parcel.location, bounds)) continue;
    const fuel = (parcel.key && recordedFuel.get(parcel.key)) || "unknown";
    const group = groups.get(parcel.footprint);
    if (group) group.assessments.push(fuel);
    else groups.set(parcel.footprint, { parcel, assessments: [fuel] });
  }

  const points: TownMapPoint[] = [];
  const selected = new Set(fuels);
  const needsKnownFuel = fuels.length > 0 && !selected.has("unknown");
  let fuelIncomplete = false;
  for (const { parcel, assessments } of groups.values()) {
    const combined = combineParcelFuels(assessments);
    const matches = fuels.length
      ? assessments.filter((fuel) => matchesParcelFuel(selected, fuel, combined))
      : assessments;
    if (!matches.length) {
      if (needsKnownFuel && assessments.includes("unknown")) fuelIncomplete = true;
      continue;
    }
    const { location, category, footprint } = parcel;
    points.push({ location, category, footprint, fuel: combineParcelFuels(matches), count: 1 });
  }
  return { points: groupTownMapPoints(points, groupByFuel), count: points.length, fuelIncomplete };
}

export function groupTownMapPoints(points: TownMapPoint[], groupByFuel: boolean, grid = 0) {
  if (!grid && points.length <= 1200) return points;
  // Keep dense town views compact while retaining a real matching location for each group.
  let size = grid || 0.003;
  while (true) {
    const cells = new Map<string, TownMapPoint>();
    for (const point of points) {
      const [x, y] = point.location;
      const key = `${Math.floor(x / size)}:${Math.floor(y / size)}:${groupByFuel ? point.fuel : point.category}`;
      const existing = cells.get(key);
      if (existing) existing.count += point.count;
      else cells.set(key, { ...point });
    }
    if (cells.size <= 1200) return [...cells.values()];
    size *= 2;
  }
}
