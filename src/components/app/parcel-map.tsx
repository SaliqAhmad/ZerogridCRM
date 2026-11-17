import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useEffect, useRef, useState } from "react";
import type { Map as ParcelMap, GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import { FUEL_STYLES, type ParcelFuel } from "@/lib/parcel-fuel";
import "maplibre-gl/dist/maplibre-gl.css";
import mapWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import {
  MASSGIS_TILES,
  PARCEL_COLORS,
  PARCEL_ESTIMATE_STYLES,
  PARCEL_MIN_ZOOM,
  parcelBounds,
  type ParcelCollection,
  type ParcelFeature,
  type ParcelEstimateState,
  type ParcelProperties,
} from "@/lib/parcels";
import { scopeContains, scopeNavigationBounds, type ParcelScope } from "@/lib/parcel-scope";

const empty: ParcelCollection = { type: "FeatureCollection", features: [] };

function parcelFitPadding(instance: ParcelMap, panelOpen?: boolean) {
  const { clientWidth, clientHeight } = instance.getContainer();
  const inset = Math.round(Math.min(56, clientWidth / 8, clientHeight / 8));
  const narrow = window.matchMedia("(max-width: 1023px)").matches;
  const panelInset = narrow && panelOpen ? Math.round(clientHeight * 0.52) : 0;
  return { top: inset, bottom: inset + panelInset, left: inset, right: inset };
}
export type ParcelHoverTarget = { key: string; footprint: string };
type Props = {
  collection: ParcelCollection;
  estimateStatus: Record<string, ParcelEstimateState>;
  selected: ParcelFeature | null;
  focus: ParcelFeature | null;
  scope: ParcelScope | null;
  focusRequest: number;
  filterBounds?: [number, number, number, number] | null;
  panelOpen?: boolean;
  assignmentOverview?: boolean;
  showAllBoundaries: boolean;
  parcelColors?: Record<string, string>;
  parcelFuels?: Record<string, ParcelFuel>;
  restrictToVisible?: boolean;
  crmPreview?: ParcelHoverTarget & { lines: string[] };
  onHoverParcel?: (target: ParcelHoverTarget | null) => void;
  onViewport: (bounds: [number, number, number, number], zoom: number, filterFit?: boolean) => void;
  onPoint: (longitude: number, latitude: number) => void;
  onVisibleParcel?: (key: string) => void;
};

function applySearchView(
  instance: ParcelMap,
  scope: ParcelScope | null,
  assignmentOverview = false,
) {
  instance.stop();
  instance.setMinZoom(assignmentOverview ? 5 : 7);
  instance.setMaxBounds(
    assignmentOverview
      ? null
      : [
          [-74, 40.8],
          [-69.4, 43.3],
        ],
  );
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
  const refreshPreview = useRef<() => void>(undefined);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    callbacks.current = props;
  });
  useEffect(() => {
    refreshPreview.current?.();
  }, [props.crmPreview]);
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
                    "fill-color": ["coalesce", ["get", "displayColor"], PARCEL_COLORS.other],
                    "fill-opacity": 0.4,
                  },
                },
                {
                  id: "parcel-line",
                  type: "line",
                  source: "parcels",
                  paint: {
                    "line-color": ["coalesce", ["get", "displayColor"], "#456456"],
                    "line-width": 1.4,
                    "line-opacity": 0.9,
                  },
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
                      PARCEL_ESTIMATE_STYLES.updated.color,
                      PARCEL_ESTIMATE_STYLES.estimated.color,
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
          const publish = (filterFit = false) => {
            const b = instance.getBounds();
            callbacks.current.onViewport(
              [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
              instance.getZoom(),
              filterFit,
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
          instance.on("moveend", (event) =>
            publish("filterFit" in event && event.filterFit === true),
          );
          const outside = (longitude: number, latitude: number) =>
            Boolean(
              callbacks.current.scope &&
              !scopeContains(callbacks.current.scope, longitude, latitude),
            );
          const preview = new lib.Popup({
            className: "parcel-map-preview pointer-events-none",
            closeButton: false,
            closeOnClick: false,
            focusAfterOpen: false,
            maxWidth: "min(16rem, 78vw)",
            offset: 12,
          });
          let pointer: MapMouseEvent | undefined;
          let frame = 0;
          let currentContent = "";
          let hoverTimer: ReturnType<typeof setTimeout> | undefined;
          let hovered: ParcelHoverTarget | null = null;
          const hidePreview = (notify = true) => {
            cancelAnimationFrame(frame);
            frame = 0;
            clearTimeout(hoverTimer);
            if (hovered && notify) callbacks.current.onHoverParcel?.(null);
            hovered = null;
            currentContent = "";
            if (preview.isOpen()) preview.remove();
          };
          const updatePreview = () => {
            frame = 0;
            if (!pointer || !instance.getLayer("parcel-fill")) return;
            const { point, lngLat, originalEvent } = pointer;
            const outsideScope = outside(lngLat.lng, lngLat.lat);
            const moving = Boolean(originalEvent.buttons) || instance.isMoving();
            const hit =
              !moving && !outsideScope
                ? instance.queryRenderedFeatures(point, {
                    layers: [
                      "selection-line",
                      "selection-fill",
                      "estimate-indicator",
                      "parcel-fill",
                    ],
                  })[0]
                : undefined;
            instance.getCanvas().style.cursor = moving ? "grabbing" : hit ? "pointer" : "";
            if (!hit) {
              hidePreview();
              return;
            }
            const parcel = hit.properties as ParcelProperties;
            const current = callbacks.current;
            if (parcel.key !== hovered?.key || parcel.footprint !== hovered?.footprint) {
              clearTimeout(hoverTimer);
              hovered = parcel.key ? { key: parcel.key, footprint: parcel.footprint } : null;
              if (hovered) {
                const target = hovered;
                hoverTimer = setTimeout(() => callbacks.current.onHoverParcel?.(target), 240);
              } else {
                current.onHoverParcel?.(null);
              }
            }
            const crm = current.crmPreview;
            const fuel = current.parcelFuels?.[parcel.footprint] ?? "unknown";
            const estimate = current.estimateStatus[parcel.footprint];
            const estimateStyle = estimate ? PARCEL_ESTIMATE_STYLES[estimate] : undefined;
            const lines = [
              parcel.address || parcel.mapId || "Parcel",
              [parcel.town, parcel.useDescription].filter(Boolean).join(" · "),
              `Map fill: ${
                current.parcelColors?.[parcel.footprint]
                  ? FUEL_STYLES[fuel].label + " heating fuel"
                  : parcel.category + " property type"
              }`,
              current.parcelFuels && !current.parcelColors?.[parcel.footprint]
                ? `Heating fuel: ${FUEL_STYLES[fuel].label}`
                : "",
              estimateStyle ? `${estimateStyle.outline}: ${estimateStyle.label}` : "",
              hit.layer.id.startsWith("selection-") ? "Green highlight: Selected parcel" : "",
              ...(crm && crm.key === parcel.key && crm.footprint === parcel.footprint
                ? crm.lines
                : []),
            ].filter(Boolean);
            const contentKey = lines.join("\n");
            if (contentKey !== currentContent) {
              currentContent = contentKey;
              const content = document.createElement("div");
              content.setAttribute("aria-hidden", "true");
              content.className = "space-y-1 break-words text-xs";
              for (const [index, line] of lines.entries()) {
                const row = document.createElement(index ? "p" : "strong");
                row.textContent = line;
                content.append(row);
              }
              preview.setDOMContent(content);
            }
            preview.setLngLat(lngLat);
            if (!preview.isOpen()) preview.addTo(instance);
          };
          refreshPreview.current = () => {
            if (preview.isOpen() && !frame) frame = requestAnimationFrame(updatePreview);
          };
          const dismissPreview = (event: KeyboardEvent) => {
            if (event.key === "Escape") hidePreview();
          };
          document.addEventListener("keydown", dismissPreview);
          instance.on("mousemove", (event) => {
            pointer = event;
            if (!frame) frame = requestAnimationFrame(updatePreview);
          });
          instance.on("mouseout", () => {
            instance.getCanvas().style.cursor = "";
            hidePreview();
          });
          instance.on("movestart", () => hidePreview());
          instance.on("sourcedata", (event) => {
            if (event.sourceId === "parcels" && event.isSourceLoaded && preview.isOpen() && !frame)
              frame = requestAnimationFrame(updatePreview);
          });
          instance.on("click", (event) => {
            hidePreview();
            const onVisibleParcel = callbacks.current.onVisibleParcel;
            if (onVisibleParcel) {
              const hit = instance.queryRenderedFeatures(event.point, {
                layers: ["parcel-fill"],
              })[0];
              const key = hit?.properties?.["key"];
              if (typeof key === "string") onVisibleParcel(key);
              return;
            }
            if (
              callbacks.current.restrictToVisible &&
              !instance.queryRenderedFeatures(event.point, { layers: ["parcel-fill"] }).length
            )
              return;
            if (
              callbacks.current.scope &&
              !scopeContains(callbacks.current.scope, event.lngLat.lng, event.lngLat.lat)
            )
              return;
            if (callbacks.current.scope || instance.getZoom() >= PARCEL_MIN_ZOOM)
              callbacks.current.onPoint(event.lngLat.lng, event.lngLat.lat);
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
            document.removeEventListener("keydown", dismissPreview);
            refreshPreview.current = undefined;
            hidePreview(false);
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
          displayColor:
            props.parcelColors?.[f.properties.footprint] ?? PARCEL_COLORS[f.properties.category],
          ...(props.estimateStatus[f.properties.footprint]
            ? { estimateState: props.estimateStatus[f.properties.footprint] }
            : {}),
        },
      })),
    });
  }, [ready, props.collection, props.estimateStatus, props.parcelColors]);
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
    const instance = map.current;
    if (!ready || !instance || !props.focus) return;
    const [w, s, e, n] = parcelBounds(props.focus);
    instance.fitBounds(
      [
        [w, s],
        [e, n],
      ],
      {
        padding: callbacks.current.assignmentOverview
          ? parcelFitPadding(instance, callbacks.current.panelOpen)
          : 80,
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
    applySearchView(instance, props.scope, props.assignmentOverview);
  }, [ready, props.scope, props.focusRequest, props.assignmentOverview]);
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || !props.filterBounds) return;
    const [west, south, east, north] = props.filterBounds;
    instance.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      {
        padding: parcelFitPadding(instance, callbacks.current.panelOpen),
        maxZoom: 18,
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450,
      },
      { filterFit: true },
    );
  }, [ready, props.filterBounds]);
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
          <span className="flex items-center gap-2">
            <LoadingSpinner /> Loading property map…
          </span>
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
