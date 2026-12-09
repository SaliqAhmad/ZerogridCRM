import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
export type ScreenPoint = [number, number];
export function isInsideLasso(point: ScreenPoint, path: ScreenPoint[]) {
  if (path.length < 3) return false;
  return booleanPointInPolygon(point, { type: "Polygon", coordinates: [[...path, path[0]!]] });
}
