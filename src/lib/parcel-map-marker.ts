import type { MultiPolygon, Polygon } from "geojson";
import { mapGeometry, mapGeometryBounds } from "./parcel-map-view.ts";

export const PARCEL_MARKER_FILL = "#c6f279";
export const PARCEL_MARKER_BORDER = "#143829";

export const OUTREACH_MAP_STYLE = {
  fillOpacity: 0.32,
  outlineColor: "#fff",
  outlineWidth: 5,
  statusWidth: 2.5,
  markerRadius: 12,
  markerOutlineWidth: 2,
};

// A horizontal slice finds interior space even when the bounding-box center is in a hole.
export function parcelMarkerPosition(geometry: Polygon | MultiPolygon): [number, number] | null {
  let best: { point: [number, number]; width: number } | null = null;
  for (const rings of mapGeometry(geometry)) {
    const [, south, , north] = mapGeometryBounds({ type: "Polygon", coordinates: rings });
    if (!(north > south)) continue;
    for (const fraction of [0.5, 0.25, 0.75]) {
      const latitude = south + (north - south) * fraction;
      const crossings: number[] = [];
      for (const ring of rings) {
        for (let i = 1; i < ring.length; i++) {
          const [x1, y1] = ring[i - 1]!;
          const [x2, y2] = ring[i]!;
          if (y1! > latitude === y2! > latitude) continue;
          crossings.push(x1! + ((x2! - x1!) * (latitude - y1!)) / (y2! - y1!));
        }
      }
      crossings.sort((a, b) => a - b);
      for (let i = 1; i < crossings.length; i += 2) {
        const west = crossings[i - 1]!;
        const east = crossings[i]!;
        const width = east - west;
        if (width > (best?.width ?? 0)) best = { point: [(west + east) / 2, latitude], width };
      }
    }
  }
  return best?.point ?? null;
}
