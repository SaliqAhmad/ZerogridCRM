import type { MapBounds } from "./parcel-map-view";

// Integer grid coordinates keep adjacent requests aligned even at negative longitudes.
const density = 500;
export const MAX_VIEW_CELLS = 64;
export function parcelCells([w, s, e, n]: MapBounds): MapBounds[] {
  const left = Math.floor(w * density),
    bottom = Math.floor(s * density);
  const right = Math.ceil(e * density),
    top = Math.ceil(n * density);
  if ((right - left) * (top - bottom) > MAX_VIEW_CELLS) return [];
  const cells: MapBounds[] = [];
  for (let x = left; x < right; x++)
    for (let y = bottom; y < top; y++) {
      // Boundary fragments have their own coverage keys. Never mark an unseen edge complete.
      cells.push([
        Math.max(w, x / density),
        Math.max(s, y / density),
        Math.min(e, (x + 1) / density),
        Math.min(n, (y + 1) / density),
      ]);
    }
  return cells;
}
export function wholeCell([w, s, e, n]: MapBounds): MapBounds {
  const x = Math.floor(((w + e) / 2) * density);
  const y = Math.floor(((s + n) / 2) * density);
  return [x / density, y / density, (x + 1) / density, (y + 1) / density];
}

export function overlaps([w, s, e, n]: MapBounds, [a, b, c, d]: MapBounds) {
  return w <= c && s <= d && e >= a && n >= b;
}
export type Direction = "east" | "west" | "north" | "south";
export function adjacentStrip([w, s, e, n]: MapBounds, direction: Direction): MapBounds {
  const left = Math.floor(w * density),
    bottom = Math.floor(s * density);
  const right = Math.ceil(e * density),
    top = Math.ceil(n * density);
  switch (direction) {
    case "east":
      return [right / density, bottom / density, (right + 1) / density, top / density];
    case "west":
      return [(left - 1) / density, bottom / density, left / density, top / density];
    case "north":
      return [left / density, top / density, right / density, (top + 1) / density];
    case "south":
      return [left / density, (bottom - 1) / density, right / density, bottom / density];
  }
}

export function preloadBounds(
  previous: MapBounds,
  current: MapBounds,
  town: MapBounds,
): MapBounds | null {
  const dx = current[0] + current[2] - previous[0] - previous[2];
  const dy = current[1] + current[3] - previous[1] - previous[3];
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.0005 || !overlaps(previous, current)) return null;
  const strip = adjacentStrip(
    current,
    Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "east" : "west") : dy > 0 ? "north" : "south",
  );
  const count = parcelCells(strip).length;
  if (
    !count ||
    count > 8 ||
    strip[0] < town[0] ||
    strip[1] < town[1] ||
    strip[2] > town[2] ||
    strip[3] > town[3]
  )
    return null;
  return strip;
}
