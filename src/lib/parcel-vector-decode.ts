import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { OUTLINE_ZOOM, type OutlineTile } from "./parcel-vector";
import type { FeatureCollection } from "geojson";

export function decodeOutlines(tiles: OutlineTile[]): FeatureCollection {
  const result: FeatureCollection = { type: "FeatureCollection", features: [] };
  for (const { x, y, pbf } of tiles) {
    const bytes = Uint8Array.from(atob(pbf), (c) => c.charCodeAt(0));
    const layer = new VectorTile(new PbfReader(bytes)).layers["outlines"];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      if (feature.type === 2)
        result.features.push({
          type: "Feature",
          properties: {},
          geometry: feature.toGeoJSON(x, y, OUTLINE_ZOOM).geometry,
        });
    }
  }
  return result;
}
