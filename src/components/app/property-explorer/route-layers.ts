import type { GeoJSONSource, Map as MapboxMap } from "mapbox-gl";
import type { FeatureCollection, LineString, Point } from "geojson";
import { remainingRouteCoordinates, type MapRoute } from "@/lib/field-route";
import type { Position } from "@/lib/canvassing";

const LINE_SOURCE = "crm-field-route-line";
const CASING_LAYER = "crm-field-route-casing";
const PATH_LAYER = "crm-field-route-path";
const STOPS_SOURCE = "crm-field-route-stops";
const STOP_CIRCLES = "crm-field-route-stop-circles";
const STOP_LABELS = "crm-field-route-stop-labels";

export function syncFieldRoute(
  map: MapboxMap,
  route: MapRoute | null,
  position: Position | null = null,
) {
  if (!route && !map.getSource(LINE_SOURCE)) return;

  const lineData: FeatureCollection<LineString> = {
    type: "FeatureCollection",
    features:
      route && route.coordinates.length >= 2
        ? [
            {
              type: "Feature",
              properties: { mode: route.mode },
              geometry: {
                type: "LineString",
                coordinates: remainingRouteCoordinates(route.coordinates, position),
              },
            },
          ]
        : [],
  };

  const stopData: FeatureCollection<Point> = {
    type: "FeatureCollection",
    features: (route?.stops ?? []).map((stop, index) => ({
      type: "Feature",
      properties: { order: String(index + 1), due: stop.followupDue },
      geometry: { type: "Point", coordinates: stop.point },
    })),
  };

  if (!map.getSource(LINE_SOURCE)) {
    map.addSource(LINE_SOURCE, { type: "geojson", data: lineData });
    map.addSource(STOPS_SOURCE, { type: "geojson", data: stopData });
    map.addLayer({
      id: CASING_LAYER,
      type: "line",
      source: LINE_SOURCE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": 7, "line-opacity": 0.9 },
    });
    map.addLayer({
      id: PATH_LAYER,
      type: "line",
      source: LINE_SOURCE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#2563eb", "line-width": 4, "line-opacity": 0.92 },
    });
    map.addLayer({
      id: STOP_CIRCLES,
      type: "circle",
      source: STOPS_SOURCE,
      paint: {
        "circle-radius": 11,
        "circle-color": ["case", ["get", "due"], "#d97706", "#2563eb"],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
      },
    });
    map.addLayer({
      id: STOP_LABELS,
      type: "symbol",
      source: STOPS_SOURCE,
      layout: {
        "text-field": ["get", "order"],
        "text-size": 11,
        "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: { "text-color": "#ffffff" },
    });
  } else {
    map.getSource<GeoJSONSource>(LINE_SOURCE)?.setData(lineData);
    map.getSource<GeoJSONSource>(STOPS_SOURCE)?.setData(stopData);
  }

  if (map.getLayer(PATH_LAYER)) {
    map.setPaintProperty(
      PATH_LAYER,
      "line-dasharray",
      route?.mode === "fallback" ? [2, 2] : [1, 0],
    );
  }
}
