import { useEffect, useRef, useState } from "react";
import type { Map as ParcelMap, GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import mapWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import {
  MASSGIS_TILES,
  PARCEL_COLORS,
  PARCEL_MIN_ZOOM,
  parcelBounds,
  type ParcelCollection,
  type ParcelFeature,
} from "@/lib/parcels";
import { scopeContains, scopeNavigationBounds, type ParcelScope } from "@/lib/parcel-scope";

const empty: ParcelCollection = { type: "FeatureCollection", features: [] };
type Props = {
  collection: ParcelCollection;
  estimateStatus: Record<string, string>;
  selected: ParcelFeature | null;
  focus: ParcelFeature | null;
  scope: ParcelScope | null;
  focusRequest: number;
  showAllBoundaries: boolean;
  onViewport: (bounds: [number, number, number, number], zoom: number) => void;
  onPoint: (longitude: number, latitude: number) => void;
};

function applySearchView(instance: ParcelMap, scope: ParcelScope | null) {
  instance.stop();
  instance.setMinZoom(7);
  instance.setMaxBounds([
    [-74, 40.8],
    [-69.4, 43.3],
  ]);
  if (!scope) {
    instance.getCanvas().style.cursor = "";
    instance.dragRotate.enable();
    instance.touchZoomRotate.enableRotation();
    instance.touchPitch.enable();
    return;
  }
  instance.dragRotate.disable();
  instance.touchZoomRotate.disableRotation();
  instance.touchPitch.disable();
  instance.setBearing(0);
  instance.setPitch(0);
  const container = instance.getContainer();
  const [w, s, e, n] = scopeNavigationBounds(
    scope.bounds,
    container.clientWidth,
    container.clientHeight,
  );
  const bounds: [[number, number], [number, number]] = [
    [w, s],
    [e, n],
  ];
  instance.fitBounds(bounds, { padding: 0, maxZoom: 20, duration: 0 });
}

export default function ParcelMapCanvas(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<ParcelMap | null>(null);
  const callbacks = useRef(props);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    callbacks.current = props;
  });
  useEffect(() => {
    setReady(false);
    setError(false);
    let cancelled = false;
    let cleanup = () => {};
    void import("maplibre-gl")
      .then((lib) => {
        if (cancelled || !container.current) return;
        try {
          // MapLibre 6 ships a separate ESM worker. Let Vite bundle its imports
          // rather than resolving a relative worker beside an optimized module.
          lib.setWorkerUrl(mapWorkerUrl);
          const instance = new lib.Map({
            container: container.current,
            center: [-71.35, 42.6],
            zoom: 15.2,
            minZoom: 7,
            maxZoom: 20,
            maxBounds: [
              [-74, 40.8],
              [-69.4, 43.3],
            ],
            attributionControl: { compact: true },
            style: {
              version: 8,
              sources: {
                base: {
                  type: "raster",
                  tiles: [`${MASSGIS_TILES}/MassGISBasemap/MapServer/tile/{z}/{y}/{x}`],
                  tileSize: 256,
                  maxzoom: 19,
                  attribution:
                    "Bureau of Geographic Information (MassGIS), Commonwealth of Massachusetts, Executive Office of Technology and Security Services",
                },
                boundaries: {
                  type: "raster",
                  tiles: [`${MASSGIS_TILES}/MassGIS_Level3_Parcels/MapServer/tile/{z}/{y}/{x}`],
                  tileSize: 256,
                  minzoom: 15,
                  maxzoom: 20,
                },
                parcels: { type: "geojson", data: empty },
                selected: { type: "geojson", data: empty },
                scope: { type: "geojson", data: empty },
                mask: { type: "geojson", data: empty },
              },
              layers: [
                {
                  id: "base",
                  type: "raster",
                  source: "base",
                  paint: { "raster-saturation": -0.7, "raster-opacity": 0.85 },
                },
                {
                  id: "boundaries",
                  type: "raster",
                  source: "boundaries",
                  minzoom: PARCEL_MIN_ZOOM,
                  paint: { "raster-opacity": 0.35 },
                },
                {
                  id: "parcel-fill",
                  type: "fill",
                  source: "parcels",
                  paint: {
                    "fill-color": [
                      "match",
                      ["get", "category"],
                      "residential",
                      PARCEL_COLORS.residential,
                      "commercial",
                      PARCEL_COLORS.commercial,
                      "industrial",
                      PARCEL_COLORS.industrial,
                      PARCEL_COLORS.other,
                    ],
                    "fill-opacity": 0.4,
                  },
                },
                {
                  id: "parcel-line",
                  type: "line",
                  source: "parcels",
                  paint: { "line-color": "#456456", "line-width": 1, "line-opacity": 0.8 },
                },
                {
                  id: "estimate-indicator",
                  type: "line",
                  source: "parcels",
                  filter: ["has", "estimateState"],
                  paint: {
                    "line-color": [
                      "match",
                      ["get", "estimateState"],
                      "updated",
                      "#8850b4",
                      "#167dad",
                    ],
                    "line-width": 3,
                    "line-dasharray": [2, 1],
                    "line-gap-width": 4,
                  },
                },
                {
                  id: "selection-fill",
                  type: "fill",
                  source: "selected",
                  paint: { "fill-color": "#c6f279", "fill-opacity": 0.5 },
                },
                {
                  id: "selection-line",
                  type: "line",
                  source: "selected",
                  paint: { "line-color": "#173c29", "line-width": 3 },
                },
                {
                  id: "outside-scope",
                  type: "fill",
                  source: "mask",
                  paint: { "fill-color": "#f4f3ec", "fill-opacity": 0.28, "fill-antialias": false },
                },
                {
                  id: "scope-outline",
                  type: "line",
                  source: "scope",
                  paint: { "line-color": "#315b3e", "line-width": 2 },
                },
              ],
            },
          });
          map.current = instance;
          const publish = () => {
            const b = instance.getBounds();
            callbacks.current.onViewport(
              [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
              instance.getZoom(),
            );
          };
          instance.addControl(new lib.NavigationControl({ showCompass: false }), "top-right");
          instance.addControl(new lib.ScaleControl(), "bottom-left");
          instance.on("load", () => {
            if (!cancelled) {
              setReady(true);
              publish();
            }
          });
          instance.on("moveend", publish);
          const outside = (longitude: number, latitude: number) =>
            Boolean(
              callbacks.current.scope &&
              !scopeContains(callbacks.current.scope, longitude, latitude),
            );
          instance.on("mousemove", (event) => {
            if (callbacks.current.scope)
              instance.getCanvas().style.cursor = event.originalEvent.buttons
                ? "grabbing"
                : outside(event.lngLat.lng, event.lngLat.lat)
                  ? "grab"
                  : "pointer";
          });
          instance.on("click", (event) => {
            if (
              callbacks.current.scope &&
              !scopeContains(callbacks.current.scope, event.lngLat.lng, event.lngLat.lat)
            )
              return;
            if (callbacks.current.scope || instance.getZoom() >= PARCEL_MIN_ZOOM)
              callbacks.current.onPoint(event.lngLat.lng, event.lngLat.lat);
          });
          instance.on("mouseenter", "parcel-fill", () => {
            instance.getCanvas().style.cursor = "pointer";
          });
          instance.on("mouseleave", "parcel-fill", () => {
            instance.getCanvas().style.cursor = "";
          });
          instance.on("error", () => {
            if (!cancelled) setError(true);
          });
          const resize = new ResizeObserver(() => {
            instance.resize();
          });
          resize.observe(container.current);
          cleanup = () => {
            resize.disconnect();
            instance.remove();
            map.current = null;
          };
        } catch {
          setError(true);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    (map.current?.getSource("parcels") as GeoJSONSource | undefined)?.setData({
      ...props.collection,
      features: props.collection.features.map((f) => ({
        ...f,
        properties: {
          ...f.properties,
          ...(props.estimateStatus[f.properties.footprint]
            ? { estimateState: props.estimateStatus[f.properties.footprint] }
            : {}),
        },
      })),
    });
  }, [ready, props.collection, props.estimateStatus]);
  useEffect(() => {
    if (!ready) return;
    (map.current?.getSource("selected") as GeoJSONSource | undefined)?.setData(
      props.selected ? { type: "FeatureCollection", features: [props.selected] } : empty,
    );
  }, [ready, props.selected]);
  useEffect(() => {
    if (ready)
      map.current?.setLayoutProperty(
        "boundaries",
        "visibility",
        props.showAllBoundaries ? "visible" : "none",
      );
  }, [ready, props.showAllBoundaries]);
  useEffect(() => {
    if (!ready || !props.focus) return;
    const [w, s, e, n] = parcelBounds(props.focus);
    map.current?.fitBounds(
      [
        [w, s],
        [e, n],
      ],
      {
        padding: 80,
        maxZoom: 18,
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650,
      },
    );
  }, [ready, props.focus]);
  useEffect(() => {
    if (!ready || !map.current) return;
    const instance = map.current;
    (instance.getSource("scope") as GeoJSONSource).setData(
      props.scope ? { type: "FeatureCollection", features: [props.scope.geometry] } : empty,
    );
    (instance.getSource("mask") as GeoJSONSource).setData(
      props.scope ? { type: "FeatureCollection", features: [props.scope.mask] } : empty,
    );
    const color = getComputedStyle(
      instance.getContainer().closest(".workspace-light") ?? instance.getContainer(),
    )
      .getPropertyValue("--background")
      .trim();
    if (color.startsWith("#")) instance.setPaintProperty("outside-scope", "fill-color", color);
    applySearchView(instance, props.scope);
  }, [ready, props.scope, props.focusRequest]);
  return (
    <div className="relative h-full min-h-0 bg-muted">
      <div
        ref={container}
        className="h-full w-full"
        aria-label="Massachusetts property parcel map. Use the results list to select properties without the map."
      />
      {!ready && !error && (
        <div
          className="absolute inset-0 grid place-items-center bg-muted/80 text-sm text-muted-foreground"
          role="status"
        >
          Loading property map…
        </div>
      )}
      {error && (
        <div
          role="status"
          className="absolute left-4 right-16 top-4 rounded-xl border border-border bg-card p-3 text-xs shadow-sm"
        >
          Some map tiles could not load. You can still search and select properties from the results
          list. Reload the page to retry the map.
        </div>
      )}
    </div>
  );
}
