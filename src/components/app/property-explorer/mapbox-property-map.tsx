import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import mapboxgl, { type FilterSpecification, type GeoJSONSource } from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import type { GeoJSON } from "geojson";
import { LocateFixed, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { MASSACHUSETTS_BOUNDS, mapBoundsCenter, type MapBounds } from "@/lib/parcel-map-view";
import {
  PARCEL_MARKER_BORDER,
  PARCEL_MARKER_FILL,
  parcelMarkerPosition,
} from "@/lib/parcel-map-marker";
import { PARCEL_MIN_ZOOM, type ParcelCollection, type ParcelEstimateState } from "@/lib/parcels";
import type { ScopePolygon } from "@/lib/parcel-scope";
import type { TownMapMarkers } from "@/lib/town-map-overview";

import { createBuildingMarkerMatcher, mapboxParcelOverlay } from "./mapbox-property-map-data";

const styles = {
  streets: "mapbox://styles/mapbox/streets-v12",
  satellite: "mapbox://styles/mapbox/satellite-streets-v12",
} as const;
type Basemap = keyof typeof styles;

const parcelsSource = "property-parcels";
const mapboxStreets = "mapbox.mapbox-streets-v8";
const buildingDot = "property-building-dot";
const markerLayer = "property-marker-circles";
const filteredMarkersSource = "property-filtered-markers";
const filteredMarkerLayer = "property-filtered-marker-circles";
const overviewSource = "property-town-overview";
const overviewLayer = "property-town-overview-dots";
const overviewCountLayer = "property-town-overview-count";
const BUILDING_MIN_ZOOM = 13;
const streetSource = "property-street-outline";
const parcelFill = "property-parcel-fill";
const selectionLine = "property-parcel-selected";
const empty: GeoJSON = { type: "FeatureCollection", features: [] };
const footprintFilter = (id: string): FilterSpecification => ["==", ["get", "footprint"], id];
const buildingFilter: FilterSpecification = [
  "all",
  ["==", ["geometry-type"], "Polygon"],
  ["!=", ["get", "type"], "building:part"],
  ["!=", ["get", "underground"], "true"],
];

type Props = {
  token: string;
  basemap: Basemap;
  onBasemapChange: (basemap: Basemap) => void;
  fitLabel?: string;
  onFit?: () => void;
  collection: ParcelCollection;
  matchingParcels: ParcelCollection | null;
  overviewMarkers: TownMapMarkers;
  stageColor: string | undefined;
  estimateStatus: Record<string, ParcelEstimateState>;
  parcelColors: Record<string, string> | undefined;
  townLoading: boolean;
  selectedFootprint: string | undefined;
  activeMatch: string | undefined;
  streetOutline: ScopePolygon | undefined;
  viewBounds: MapBounds | null;
  detailBounds: MapBounds | null;
  filterBounds: MapBounds | null;
  wholeTown: boolean;
  showParcelZoom: boolean;
  focusRequest: number;
  onViewport: (bounds: MapBounds, zoom: number, filterFit?: boolean) => void;
  onPoint: (longitude: number, latitude: number, footprint?: string) => void;
  onFallback: () => void;
};

function installLayers(map: mapboxgl.Map, overlay: GeoJSON, outline: GeoJSON) {
  map.addSource(parcelsSource, {
    type: "geojson",
    data: overlay,
    attribution: "Parcel data © MassGIS, Commonwealth of Massachusetts EOTSS",
  });
  map.addSource(streetSource, { type: "geojson", data: outline });
  map.addLayer({
    id: parcelFill,
    type: "fill",
    source: parcelsSource,
    paint: { "fill-color": ["get", "fill"], "fill-opacity": 0.36 },
  });
  map.addLayer({
    id: "property-parcel-boundaries",
    type: "line",
    source: parcelsSource,
    paint: { "line-color": "#37594b", "line-opacity": 0.85, "line-width": 1 },
  });
  map.addLayer({
    id: "property-existing-estimate",
    type: "line",
    source: parcelsSource,
    filter: ["!=", ["get", "estimateColor"], ""],
    paint: { "line-color": ["get", "estimateColor"], "line-width": 3, "line-dasharray": [2, 2] },
  });
  map.addLayer({
    id: "property-street-highlight",
    type: "line",
    source: streetSource,
    paint: { "line-color": "#229568", "line-width": 3, "line-dasharray": [2, 1] },
  });
  map.addLayer({
    id: selectionLine,
    type: "line",
    source: parcelsSource,
    filter: footprintFilter(""),
    paint: { "line-color": "#05663d", "line-width": 4 },
  });
}

function installBuildingMarkers(map: mapboxgl.Map) {
  // Both basemaps can already include Streets v8 in their composite tileset.
  const streetsSource = Object.entries(map.getStyle().sources).find(
    ([, source]) => source.type === "vector" && source.url?.includes(mapboxStreets),
  )?.[0];
  const source = streetsSource ?? "property-mapbox-buildings";
  if (!streetsSource) map.addSource(source, { type: "vector", url: `mapbox://${mapboxStreets}` });

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 36;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not draw the building marker");
  context.beginPath();
  context.arc(18, 18, 12, 0, 2 * Math.PI);
  context.fillStyle = PARCEL_MARKER_FILL;
  context.fill();
  context.lineWidth = 4;
  context.strokeStyle = PARCEL_MARKER_BORDER;
  context.stroke();
  map.addImage(buildingDot, context.getImageData(0, 0, 36, 36), { pixelRatio: 2 });
  map.addLayer({
    id: markerLayer,
    type: "symbol",
    source,
    "source-layer": "building",
    minzoom: BUILDING_MIN_ZOOM,
    filter: buildingFilter,
    layout: {
      "symbol-placement": "point",
      "icon-image": buildingDot,
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: { "icon-opacity-transition": { duration: 0, delay: 0 } },
  });
  map.addSource(filteredMarkersSource, { type: "geojson", data: empty });
  map.addLayer({
    id: filteredMarkerLayer,
    type: "circle",
    minzoom: PARCEL_MIN_ZOOM,
    source: filteredMarkersSource,
    layout: { visibility: "none" },
    paint: {
      "circle-radius": 6,
      "circle-color": ["get", "fill"],
      "circle-stroke-color": ["get", "outline"],
      "circle-stroke-width": 2,
    },
  });
  map.addSource(overviewSource, { type: "geojson", data: empty });
  map.addLayer({
    id: overviewLayer,
    type: "circle",
    source: overviewSource,
    maxzoom: PARCEL_MIN_ZOOM,
    paint: {
      "circle-radius": ["case", [">", ["get", "count"], 1], 13, 6],
      "circle-color": ["get", "fill"],
      "circle-stroke-color": ["get", "outline"],
      "circle-stroke-width": 2,
    },
  });
  map.addLayer({
    id: overviewCountLayer,
    type: "symbol",
    source: overviewSource,
    maxzoom: PARCEL_MIN_ZOOM,
    filter: [">", ["get", "count"], 1],
    layout: {
      "text-field": ["to-string", ["get", "count"]],
      "text-font": ["DIN Offc Pro Medium", "Arial Unicode MS Regular"],
      "text-size": 11,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: { "text-color": "#10281d", "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
  });
  return source;
}

const propertySheetInset = (map: mapboxgl.Map) =>
  window.matchMedia("(min-width: 64rem)").matches ? 0 : map.getContainer().clientHeight * 0.54;

function fitMap(
  map: mapboxgl.Map,
  bounds: MapBounds,
  wholeTown = false,
  filterFit = false,
  detail = false,
) {
  const padding = Math.min(
    32,
    Math.floor(Math.min(map.getContainer().clientWidth, map.getContainer().clientHeight) / 8),
  );
  const camera = map.cameraForBounds(bounds, {
    padding: detail
      ? { top: padding, right: padding, bottom: padding + propertySheetInset(map), left: padding }
      : padding,
    maxZoom: wholeTown ? 15 : filterFit ? 16.5 : 18,
  });
  if (!camera?.center || camera.zoom === undefined) return;
  map.jumpTo(
    {
      center: camera.center,
      zoom: wholeTown ? camera.zoom : Math.max(camera.zoom, PARCEL_MIN_ZOOM),
    },
    { filterFit },
  );
}

export default function MapboxPropertyMap(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const { basemap, onBasemapChange } = props;
  const overlay = useMemo(
    () => mapboxParcelOverlay(props.collection, props.estimateStatus, props.parcelColors),
    [props.collection, props.estimateStatus, props.parcelColors],
  );
  const current = useRef({ props, overlay });
  const refreshTimeout = useRef<number | undefined>(undefined);
  const styleReady = useRef(false);
  const selected = props.selectedFootprint ?? props.activeMatch ?? "";
  const syncMarkers = useRef<(() => void) | null>(null);
  const matchingOverlay = useMemo(
    () =>
      props.matchingParcels
        ? mapboxParcelOverlay(props.matchingParcels, props.estimateStatus, props.parcelColors)
        : null,
    [props.matchingParcels, props.estimateStatus, props.parcelColors],
  );
  const matchBuildings = useMemo(
    () =>
      matchingOverlay?.features.length
        ? createBuildingMarkerMatcher(matchingOverlay, props.stageColor)
        : null,
    [matchingOverlay, props.stageColor],
  );
  const markerInputs = useRef({ filtered: matchingOverlay !== null, matchBuildings });

  useLayoutEffect(() => {
    current.current = { props, overlay };
  }, [props, overlay]);

  useLayoutEffect(() => {
    markerInputs.current = { filtered: matchingOverlay !== null, matchBuildings };
    syncMarkers.current?.();
  }, [matchingOverlay, matchBuildings]);

  useEffect(() => {
    if (!container.current) return;
    let instance: mapboxgl.Map;
    try {
      instance = new mapboxgl.Map({
        accessToken: props.token,
        container: container.current,
        center: mapBoundsCenter(current.current.props.viewBounds ?? MASSACHUSETTS_BOUNDS),
        zoom: 10,
        maxBounds: MASSACHUSETTS_BOUNDS,
        maxZoom: 20,
        projection: "mercator",
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        renderWorldCopies: false,
      });
    } catch {
      current.current.props.onFallback();
      return;
    }
    map.current = instance;
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(container.current);
    instance.touchZoomRotate.disableRotation();
    instance
      .getCanvas()
      .setAttribute(
        "aria-label",
        "Massachusetts property map. Select a marker or open Results to view a property.",
      );

    const publishViewport = (event?: object) => {
      const bounds = instance.getBounds()?.toArray();
      if (bounds)
        current.current.props.onViewport(
          [bounds[0][0], bounds[0][1], bounds[1][0], bounds[1][1]],
          instance.getZoom(),
          Boolean(event && "filterFit" in event && event.filterFit),
        );
    };
    instance.on("moveend", publishViewport);
    instance.on("resize", publishViewport);
    let buildingSource: string | undefined;
    let filtered = false;
    let baseDotsHidden = false;
    let markerSignature = "";
    const updateMarkers = () => {
      if (!buildingSource || !instance.getLayer(filteredMarkerLayer)) return;
      const { filtered: hasFilter, matchBuildings: findMatchingBuildings } = markerInputs.current;
      const showingOverview =
        instance.getZoom() < PARCEL_MIN_ZOOM &&
        current.current.props.overviewMarkers.features.length > 0;
      const hideBase = hasFilter || showingOverview;
      if (hideBase !== baseDotsHidden) {
        baseDotsHidden = hideBase;
        instance.setPaintProperty(markerLayer, "icon-opacity", hideBase ? 0 : 1);
      }
      if (hasFilter !== filtered) {
        filtered = hasFilter;
        instance.setLayoutProperty(
          filteredMarkerLayer,
          "visibility",
          filtered ? "visible" : "none",
        );
      }
      if (!hasFilter) return;
      const data =
        instance.getZoom() >= PARCEL_MIN_ZOOM && findMatchingBuildings
          ? findMatchingBuildings(
              instance.querySourceFeatures(buildingSource, {
                sourceLayer: "building",
                filter: buildingFilter,
              }),
            )
          : empty;
      const signature = JSON.stringify(data);
      if (signature === markerSignature) return;
      markerSignature = signature;
      instance.getSource<GeoJSONSource>(filteredMarkersSource)?.setData(data);
    };
    syncMarkers.current = updateMarkers;
    instance.on("idle", updateMarkers);
    instance.on("moveend", updateMarkers);
    instance.on("style.load", () => {
      try {
        const active = current.current;
        if (!instance.getSource(parcelsSource))
          installLayers(instance, active.overlay, active.props.streetOutline ?? empty);
        if (!instance.getLayer(markerLayer)) {
          buildingSource = installBuildingMarkers(instance);
          markerSignature = "";
          filtered = false;
          baseDotsHidden = false;
        }
        instance.getSource<GeoJSONSource>(overviewSource)?.setData(active.props.overviewMarkers);
        updateMarkers();
        const filter = footprintFilter(
          active.props.selectedFootprint ?? active.props.activeMatch ?? "",
        );
        instance.setFilter(selectionLine, filter);
        styleReady.current = true;
        window.clearTimeout(refreshTimeout.current);
        publishViewport();
      } catch {
        current.current.props.onFallback();
      }
    });
    instance.on("error", ({ error }) => {
      const status = (error as Error & { status?: number }).status;
      if (!styleReady.current && (status === 401 || status === 403))
        current.current.props.onFallback();
    });

    const markerAt = ({ x, y }: mapboxgl.Point) => {
      const wideView = instance.getZoom() < PARCEL_MIN_ZOOM;
      const layer =
        wideView && current.current.props.overviewMarkers.features.length
          ? overviewLayer
          : markerInputs.current.filtered
            ? filteredMarkerLayer
            : markerLayer;
      if (!instance.getLayer(layer)) return undefined;
      const direct = instance.queryRenderedFeatures([x, y], { layers: [layer] })[0];
      return (
        direct ??
        instance.queryRenderedFeatures(
          [
            [x - 5, y - 5],
            [x + 5, y + 5],
          ],
          { layers: [layer] },
        )[0]
      );
    };
    const canvas = instance.getCanvas();
    instance.on("mousemove", ({ point }) => {
      if (!instance.isMoving()) canvas.style.cursor = markerAt(point) ? "pointer" : "";
    });
    instance.on("style.load", () => {
      canvas.style.cursor = "";
    });
    instance.on("click", ({ lngLat, point }) => {
      const marker = markerAt(point);
      const geometry = marker?.geometry;
      if (!geometry) return;
      const clicked: [number, number] = [lngLat.lng, lngLat.lat];
      const location =
        geometry.type === "Point"
          ? ([geometry.coordinates[0]!, geometry.coordinates[1]!] as const)
          : geometry.type === "Polygon" || geometry.type === "MultiPolygon"
            ? booleanPointInPolygon(clicked, geometry)
              ? clicked
              : parcelMarkerPosition(geometry)
            : null;
      if (!location) return;
      const footprint = marker.properties?.["footprint"];
      const cluster = geometry.type === "Point" && Number(marker.properties?.["count"]) > 1;
      if (!cluster)
        current.current.props.onPoint(
          location[0],
          location[1],
          typeof footprint === "string" ? footprint : undefined,
        );
      const zoom = instance.getZoom();
      instance.easeTo({
        center: [location[0], location[1]],
        zoom: cluster
          ? Math.max(zoom + 1.5, 15.5)
          : Math.max(16.25, zoom, Math.min(zoom + 0.45, 17.5)),
        duration: 250,
        offset: [0, cluster ? 0 : -propertySheetInset(instance) / 2],
      });
    });
    return () => {
      window.clearTimeout(refreshTimeout.current);
      resize.disconnect();
      syncMarkers.current = null;
      map.current = null;
      instance.remove();
    };
  }, [props.token]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    styleReady.current = false;
    refreshTimeout.current = window.setTimeout(() => current.current.props.onFallback(), 12_000);
    try {
      instance.setStyle(styles[basemap], {
        diff: false,
        localFontFamily: undefined,
        localIdeographFontFamily: undefined,
      });
    } catch {
      window.clearTimeout(refreshTimeout.current);
      current.current.props.onFallback();
    }
    return () => window.clearTimeout(refreshTimeout.current);
  }, [basemap, props.token]);

  useEffect(() => {
    map.current?.getSource<GeoJSONSource>(parcelsSource)?.setData(overlay);
  }, [overlay]);

  useEffect(() => {
    map.current?.getSource<GeoJSONSource>(streetSource)?.setData(props.streetOutline ?? empty);
  }, [props.streetOutline]);

  useEffect(() => {
    map.current?.getSource<GeoJSONSource>(overviewSource)?.setData(props.overviewMarkers);
    syncMarkers.current?.();
  }, [props.overviewMarkers]);

  useEffect(() => {
    const instance = map.current;
    if (!instance?.getLayer(selectionLine)) return;
    const filter = footprintFilter(selected);
    instance.setFilter(selectionLine, filter);
  }, [selected]);

  useEffect(() => {
    if (map.current && props.viewBounds) fitMap(map.current, props.viewBounds, props.wholeTown);
  }, [props.viewBounds, props.wholeTown, props.focusRequest]);

  useEffect(() => {
    if (map.current && props.detailBounds)
      fitMap(map.current, props.detailBounds, false, false, true);
  }, [props.detailBounds]);

  useEffect(() => {
    if (map.current && props.filterBounds) fitMap(map.current, props.filterBounds, false, true);
  }, [props.filterBounds]);

  return (
    <div className="relative h-full min-h-0 bg-muted">
      <div className="absolute inset-0 [&_.mapboxgl-ctrl-bottom-left]:bottom-[var(--property-map-inset,0px)] [&_.mapboxgl-ctrl-bottom-right]:bottom-[var(--property-map-inset,0px)]">
        <div ref={container} className="size-full" />
      </div>
      {props.townLoading && (
        <p
          role="status"
          className="pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-md border bg-card px-2 py-1 text-xs text-muted-foreground"
        >
          <LoadingSpinner className="size-3 motion-reduce:animate-none" />
          Loading nearby properties…
        </p>
      )}
      <div
        role="group"
        aria-label="Property map controls"
        className="absolute right-3 bottom-[calc(var(--property-map-inset,0px)+1.25rem)] flex items-center gap-0.5 rounded-xl border bg-card p-0.5 shadow-md sm:bottom-[calc(var(--property-map-inset,0px)+2rem)]"
      >
        <Button
          size="sm"
          className="h-9 px-2.5 shadow-none"
          variant={basemap === "streets" ? "secondary" : "ghost"}
          aria-pressed={basemap === "streets"}
          onClick={() => onBasemapChange("streets")}
        >
          Streets
        </Button>
        <Button
          size="sm"
          className="h-9 px-2.5 shadow-none"
          variant={basemap === "satellite" ? "secondary" : "ghost"}
          aria-pressed={basemap === "satellite"}
          onClick={() => onBasemapChange("satellite")}
        >
          Satellite
        </Button>
        <div className="ml-0.5 flex border-l pl-0.5">
          {props.onFit && (
            <Button
              size="icon"
              variant="ghost"
              className="size-11"
              aria-label={props.fitLabel}
              title={props.fitLabel}
              onClick={props.onFit}
            >
              <LocateFixed aria-hidden="true" />
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            className="size-9"
            aria-label="Zoom in"
            onClick={() => map.current?.zoomIn()}
          >
            <Plus aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="size-9"
            aria-label="Zoom out"
            onClick={() => map.current?.zoomOut()}
          >
            <Minus aria-hidden="true" />
          </Button>
        </div>
      </div>
      {props.showParcelZoom && (
        <Button
          size="sm"
          className="absolute bottom-[calc(var(--property-map-inset,0px)+5.25rem)] left-3 h-9"
          onClick={() => map.current?.easeTo({ zoom: PARCEL_MIN_ZOOM + 0.5 })}
        >
          Zoom to parcels
        </Button>
      )}
    </div>
  );
}
