export const OUTLINE_ZOOM = 15;
export type OutlineTile = { x: number; y: number; pbf: string };
export function outlineTiles([west, south, east, north]: readonly number[]) {
  const scale = 2 ** OUTLINE_ZOOM;
  const x = (lng: number) => Math.floor(((lng + 180) / 360) * scale);
  const y = (lat: number) =>
    Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * scale);
  const left = x(west!),
    right = x(east!),
    top = y(north!),
    bottom = y(south!);
  if (
    ![left, right, top, bottom].every((v) => Number.isInteger(v) && v >= 0 && v < scale) ||
    (right - left + 1) * (bottom - top + 1) > 12
  )
    return [];
  const tiles = [];
  for (let i = left; i <= right; i++)
    for (let j = top; j <= bottom; j++) tiles.push({ x: i, y: j, key: i + "-" + j });
  return tiles;
}
