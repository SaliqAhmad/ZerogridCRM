import type { Map as MapboxMap, GeoJSONSource } from "mapbox-gl";
import type { FeatureCollection, Point, Polygon } from "geojson";
import { polygon, type TerritoryOverlay } from "@/lib/territories";

export function syncTerritories(map: MapboxMap, overlay: TerritoryOverlay | null) {
  const areas = "crm-territory-areas",
    density = "crm-territory-density";
  if (!overlay && !map.getSource(areas)) return;
  const shapes: FeatureCollection<Polygon> = {
    type: "FeatureCollection",
    features: (overlay?.paths ?? []).map((path) => ({
      type: "Feature",
      properties: {},
      geometry: polygon(path),
    })),
  };
  const points: FeatureCollection<Point> = {
    type: "FeatureCollection",
    features: (overlay?.points ?? []).map((coordinates) => ({
      type: "Feature",
      properties: {},
      geometry: { type: "Point", coordinates },
    })),
  };
  if (!map.getSource(areas)) {
    map.addSource(areas, { type: "geojson", data: shapes });
    map.addSource(density, { type: "geojson", data: points });
    map.addLayer(
      {
        id: areas,
        type: "fill",
        source: areas,
        paint: { "fill-color": "#006249", "fill-opacity": 0.08 },
      },
      "property-parcel-fill",
    );
    map.addLayer(
      {
        id: density,
        type: "heatmap",
        source: density,
        paint: {
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 12, 16, 42, 19, 65],
          "heatmap-opacity": 0.82,
        },
      },
      "property-parcel-fill",
    );
    map.addLayer({
      id: areas + "-line",
      type: "line",
      source: areas,
      paint: { "line-color": "#006249", "line-width": 3, "line-dasharray": [3, 1] },
    });
  } else {
    map.getSource<GeoJSONSource>(areas)?.setData(shapes);
    map.getSource<GeoJSONSource>(density)?.setData(points);
  }
  const done = overlay?.heat === "visited";
  map.setPaintProperty(density, "heatmap-color", [
    "interpolate",
    ["linear"],
    ["heatmap-density"],
    0,
    "rgba(0,0,0,0)",
    0.12,
    done ? "#d9f99d" : "#fef3c7",
    0.45,
    done ? "#65a30d" : "#f59e0b",
    1,
    done ? "#064e3b" : "#c2410c",
  ]);
}
