import type { Polygon, MultiPolygon } from "geojson";

type Point = [number, number];
export type MapBounds = [number, number, number, number];
export type MapSize = { width: number; height: number };
export type MapView = { center: Point; zoom: number };

export const MASSACHUSETTS_BOUNDS: MapBounds = [-73.55, 41.19, -69.84, 42.91];
const navigationBounds: MapBounds = [-74, 40.8, -69.4, 43.3];
const originY = 0.37;

export function roadViewport(bounds: MapBounds, zoom: number) {
  if (zoom < 10) return null;
  const [w, s, e, n] = bounds;
  const [west, south, east, north] = [
    Math.max(w, -73.6),
    Math.max(s, 41),
    Math.min(e, -69.8),
    Math.min(n, 43),
  ];
  if (east <= west || north <= south || east - west > 1.2 || north - south > 0.9) return null;
  return {
    bounds: [west, south, east, north] as MapBounds,
    detail: zoom >= 13 && east - west <= 0.36 && north - south <= 0.36,
  };
}

export function mapLabel(value: string) {
  return value === value.toUpperCase()
    ? value
        .toLowerCase()
        .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
        .replace(/\bUs\b/g, "US")
    : value;
}

export function mapBoundsCenter([west, south, east, north]: MapBounds): Point {
  return [(west + east) / 2, (south + north) / 2];
}

export function project(longitude: number, latitude: number): Point {
  return [
    (longitude + 72) / 360,
    (1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) / 2 - originY,
  ];
}

export function unproject(x: number, y: number): Point {
  return [x * 360 - 72, (Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + originY)))) * 180) / Math.PI];
}

export const mapScale = (zoom: number) => 512 * 2 ** zoom;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function constrainMapView(view: MapView): MapView {
  const [west, south, east, north] = navigationBounds;
  const [left, top] = project(west, north);
  const [right, bottom] = project(east, south);
  return {
    center: [clamp(view.center[0], left, right), clamp(view.center[1], top, bottom)],
    zoom: clamp(view.zoom, 5, 20),
  };
}

export function mapFit(
  [west, south, east, north]: MapBounds,
  { width, height }: MapSize,
  padding: number,
  maxZoom: number,
  bottomInset = 0,
): MapView {
  const [left, top] = project(west, north);
  const [right, bottom] = project(east, south);
  const usableHeight = Math.max(1, height - bottomInset);
  const scale = Math.min(
    Math.max(1, width - 2 * padding) / Math.max(right - left, 1e-10),
    Math.max(1, usableHeight - 2 * padding) / Math.max(bottom - top, 1e-10),
    mapScale(maxZoom),
  );
  return constrainMapView({
    center: [(left + right) / 2, (top + bottom) / 2 + bottomInset / 2 / scale],
    zoom: Math.log2(scale / 512),
  });
}

export function mapPoint(view: MapView, size: MapSize, [x, y]: Point): Point {
  const scale = mapScale(view.zoom);
  return [
    view.center[0] + (x - size.width / 2) / scale,
    view.center[1] + (y - size.height / 2) / scale,
  ];
}

export function mapGesture(view: MapView, size: MapSize, from: Point, to: Point, zoom: number) {
  const anchor = mapPoint(view, size, from);
  zoom = clamp(zoom, 5, 20);
  const scale = mapScale(zoom);
  return constrainMapView({
    zoom,
    center: [
      anchor[0] - (to[0] - size.width / 2) / scale,
      anchor[1] - (to[1] - size.height / 2) / scale,
    ],
  });
}

export function mapViewport(view: MapView, size: MapSize): MapBounds {
  const [west, north] = unproject(...mapPoint(view, size, [0, 0]));
  const [east, south] = unproject(...mapPoint(view, size, [size.width, size.height]));
  return [west, south, east, north];
}

export function mapGeometry(geometry: Polygon | MultiPolygon) {
  return geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
}

export function mapGeometryBounds(geometry: Polygon | MultiPolygon): MapBounds {
  const bounds: MapBounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const polygon of mapGeometry(geometry)) {
    for (const ring of polygon) {
      for (const [longitude, latitude] of ring) {
        bounds[0] = Math.min(bounds[0], longitude!);
        bounds[1] = Math.min(bounds[1], latitude!);
        bounds[2] = Math.max(bounds[2], longitude!);
        bounds[3] = Math.max(bounds[3], latitude!);
      }
    }
  }
  return bounds;
}
