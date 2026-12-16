import { GeoJSONVT } from "@maplibre/geojson-vt";
import { fromGeojsonVt } from "@maplibre/vt-pbf";
import { OUTLINE_ZOOM, outlineTiles } from "../src/lib/parcel-vector.ts";

// Clip lines instead of filled polygons so tile edges never become lot boundaries.
export function buildOutlineTiles(rows) {
  const features = [],
    seen = new Set(),
    keys = new Set();
  for (const { geometry, properties } of rows) {
    if (!String(properties.USE_CODE).startsWith("1")) continue;
    const rings = geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat();
    const id = JSON.stringify(rings);
    if (seen.has(id)) continue;
    seen.add(id);
    features.push({
      type: "Feature",
      properties: {},
      geometry: { type: "MultiLineString", coordinates: rings },
    });
    for (const ring of rings)
      for (let i = 1; i < ring.length; i++) {
        const [x, y] = ring[i - 1],
          [a, b] = ring[i];
        for (const tile of outlineTiles([
          Math.min(x, a),
          Math.min(y, b),
          Math.max(x, a),
          Math.max(y, b),
        ]))
          keys.add(tile.key);
      }
  }
  const index = new GeoJSONVT(
    { type: "FeatureCollection", features },
    { maxZoom: OUTLINE_ZOOM, tolerance: 1, buffer: 0, extent: 4096 },
  );
  const files = [];
  for (const key of keys) {
    const [x, y] = key.split("-").map(Number);
    const tile = index.getTile(OUTLINE_ZOOM, x, y);
    if (!tile?.features.length) continue;
    const bytes = fromGeojsonVt({ outlines: tile }, { version: 2, extent: 4096 });
    files.push(["outline-" + key, Buffer.from(bytes).toString("base64")]);
  }
  return files;
}
