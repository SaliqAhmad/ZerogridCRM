import { z } from "zod";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { MASSACHUSETTS_BOUNDS, mapGeometryBounds } from "./parcel-map-view";
import { isMapPointInBounds, type TownMapParcel } from "./town-map-overview";
import type { Position } from "./canvassing";
import type { Polygon } from "geojson";

export const coordinate = z.tuple([z.number(), z.number()]);
export function polygon(path: Position[]): Polygon {
  return { type: "Polygon", coordinates: [[...path, path[0]!]] };
}
function crosses(a: Position, b: Position, c: Position, d: Position) {
  const side = ([x, y]: Position, [u, v]: Position, [s, t]: Position) =>
    (u - x) * (t - y) - (v - y) * (s - x);
  return (
    Math.max(a[0], b[0]) >= Math.min(c[0], d[0]) &&
    Math.max(c[0], d[0]) >= Math.min(a[0], b[0]) &&
    Math.max(a[1], b[1]) >= Math.min(c[1], d[1]) &&
    Math.max(c[1], d[1]) >= Math.min(a[1], b[1]) &&
    side(a, b, c) * side(a, b, d) <= 0 &&
    side(c, d, a) * side(c, d, b) <= 0
  );
}
function edges(path: Position[]) {
  return path.map((p, i) => [p, path[(i + 1) % path.length]!] as const);
}
export const boundarySchema = z
  .array(coordinate)
  .min(3)
  .max(160)
  .refine((path) => {
    const segments = edges(path);
    const area = segments.reduce((sum, [[x, y], [u, v]]) => sum + x * v - y * u, 0);
    return (
      Math.abs(area) > 1e-9 &&
      path.every((p) => isMapPointInBounds(p, MASSACHUSETTS_BOUNDS)) &&
      new Set(path.map((p) => p.join(","))).size === path.length &&
      !segments.some(([a, b], i) =>
        segments.some(
          ([c, d], j) =>
            j > i + 1 && !(i === 0 && j === segments.length - 1) && crosses(a, b, c, d),
        ),
      )
    );
  }, "Draw a simple boundary in Massachusetts without crossing the line.");
export function overlaps(a: Position[], b: Position[]) {
  const other = edges(b);
  return (
    booleanPointInPolygon(a[0]!, polygon(b)) ||
    booleanPointInPolygon(b[0]!, polygon(a)) ||
    edges(a).some(([p, q]) => other.some(([r, s]) => crosses(p, q, r, s)))
  );
}
export function territoryParcels(path: Position[], points: TownMapParcel[]) {
  const shape = polygon(path),
    box = mapGeometryBounds(shape);
  const selected = new Map<string, Position>();
  for (const p of points) {
    if (
      p.category !== "residential" ||
      !isMapPointInBounds(p.location, box) ||
      !booleanPointInPolygon(p.location, shape)
    )
      continue;
    if (!p.key)
      throw new Error("A home is missing its assessment identifier. Draw a smaller area.");
    selected.set(p.key, p.location);
    if (selected.size > 100)
      throw new Error("More than 100 residential assessments. Draw a smaller area.");
  }
  if (!selected.size)
    throw new Error("No residential homes in this boundary for the selected town.");
  return selected;
}
export type TerritoryOverlay = {
  paths: Position[][];
  points: Position[];
  heat: "visited" | "remaining" | "off";
  focus: Position[] | null;
};
