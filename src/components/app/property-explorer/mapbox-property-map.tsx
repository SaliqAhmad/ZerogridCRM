import { createPropertyReveal } from "./property-reveal";
import {
  compactMobileOverview,
  groupStreetMapPoints,
  mobileOverviewZoom,
  resolveMobileTap,
} from "./mobile-map-markers";
import { decodeOutlines } from "@/lib/parcel-vector-decode";
import type { OutlineTile } from "@/lib/parcel-vector";
import type { LiveLocation } from "./live-locations";
import { HOUSEHOLD_MAP_STATUS, type HouseholdMarker } from "@/lib/household-sales";
import { drawStatusGlyph } from "./status-glyph";
import { StatusLabel } from "./status-marker";
import { syncTerritories } from "./territory-layers";
import { syncFieldRoute } from "./route-layers";
import type { TerritoryOverlay } from "@/lib/territories";
import type { MapRoute } from "@/lib/field-route";
import { MapSelection } from "./map-selection";
import type { ParcelFeature } from "@/lib/parcels";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import mapboxgl, { type FilterSpecification, type GeoJSONSource } from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import type { FeatureCollection, GeoJSON } from "geojson";
import { LocateFixed, Map as MapIcon, Minus, Plus, Satellite } from "lucide-react";
import { MobilePinSpread, type HouseholdChoice, type PinSpread } from "./mobile-pin-spread";
import { Button } from "@/components/ui/button";
import { MASSACHUSETTS_BOUNDS, mapBoundsCenter, type MapBounds } from "@/lib/parcel-map-view";
import { OUTREACH_MAP_STYLE, parcelMarkerPosition } from "@/lib/parcel-map-marker";
import {
  PARCEL_MIN_ZOOM,
  type ParcelCollection,
  type ParcelEstimateState,
  type ParcelProperties,
} from "@/lib/parcels";
import type { ScopePolygon } from "@/lib/parcel-scope";
import type { TownMapMarkers } from "@/lib/town-map-overview";

import { createBuildingMarkerMatcher, mapboxParcelOverlay } from "./mapbox-property-map-data";
import {
  ParcelHoverCard,
  ParcelHoverDetails,
  type ParcelHoverLocation,
  type ParcelHoverTarget,
  type ParcelPreview,
} from "./parcel-hover-details";

import { mapStyles as styles } from "./map-styles";
type Basemap = keyof typeof styles;

const parcelsSource = "property-parcels";
const mapboxStreets = "mapbox.mapbox-streets-v8";
const markerLayer = "property-marker-circles";
const filteredMarkersSource = "property-filtered-markers";
const filteredMarkerLayer = "property-filtered-marker-circles";
const overviewSource = "property-town-overview";
const overviewLayer = "property-town-overview-dots";
const outreachLayer = "property-outreach-dots";
const overviewCountLayer = "property-town-overview-count";
const mobileOverviewLayer = "property-mobile-overview-dots";
const mobileCountLayer = "property-mobile-overview-count";
const BUILDING_MIN_ZOOM = 13;
const isMobileMap = () => window.matchMedia("(max-width: 639px)").matches;
const streetSource = "property-street-outline";
const parcelFill = "property-parcel-fill";
const selectionLine = "property-parcel-selected";
const mobileFocusSource = "property-mobile-focus";
const mobileFocusLine = "property-mobile-focus-outline";
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
const footprintFilter = (id: string): FilterSpecification => ["==", ["get", "footprint"], id];
const buildingFilter: FilterSpecification = [
  "all",
  ["==", ["geometry-type"], "Polygon"],
  ["!=", ["get", "type"], "building:part"],
  ["!=", ["get", "underground"], "true"],
];

type Props = {
  territory: TerritoryOverlay | null;
  fieldRoute: MapRoute | null;
  fitRoute?: boolean;
  routePosition?: [number, number] | null;
  drawTerritory: ((points: [number, number][] | null) => void) | undefined;
  teamLocations?: LiveLocation[];
  onSelectSalesperson?: (id: string) => void;
  fieldActive: boolean;
  position: [number, number] | null;
  selection?:
    | {
        features: ParcelFeature[];
        selected: string[];
        lasso: boolean;
        onSelect: (features: ParcelFeature[], toggle: boolean) => void;
        onFinish: () => void;
      }
    | undefined;
  outlines?: OutlineTile[] | undefined;
  token: string;
  basemap: Basemap;
  onBasemapChange?: ((value: Basemap) => void) | undefined;
  fitLabel?: string;
  onFit?: () => void;
  collection: ParcelCollection;
  matchingParcels: ParcelCollection;
  overviewMarkers: TownMapMarkers;
  outreachMarkers: TownMapMarkers;
  outreachColors: Record<string, string>;
  stageColor: string | undefined;
  estimateStatus: Record<string, ParcelEstimateState>;
  parcelColors: Record<string, string> | undefined;
  selectedFootprint: string | undefined;
  activeMatch: string | undefined;
  streetOutline: ScopePolygon | undefined;
  viewBounds: MapBounds | null;
  detailBounds: MapBounds | null;
  filterBounds: MapBounds | null;
  wholeTown: boolean;
  showParcelZoom: boolean;
  panelOpen?: boolean;
  mobileMarkerPreview?: boolean;
  mobileHouseholdFocus?: { footprint: string; position: [number, number] } | null;
  preservePanelCamera?: boolean;
  trackingPanelOpen?: boolean;
  focusRequest: number;
  onUserMove?: (() => void) | undefined;
  onViewport: (bounds: MapBounds, zoom: number, filterFit?: boolean) => void;
  onPoint: (longitude: number, latitude: number, footprint?: string) => void;
  onHoverParcel: (target: ParcelHoverTarget | ParcelHoverLocation | null) => void;
  crmPreview: ParcelPreview | undefined;
  hoverPointProperty: ParcelProperties | undefined;
  hoverPointPending: boolean;
  onUnavailable: () => void;
};

const hasOutreach = ["!=", ["get", "outreachColor"], ""] as const;

function syncOutlines(map: mapboxgl.Map, tiles: OutlineTile[] | undefined) {
  const id = "property-outline-preview";
  const existing = map.getSource<GeoJSONSource>(id);
  if (!tiles?.length) {
    existing?.setData(empty);
    return;
  }
  try {
    const data = decodeOutlines(tiles);
    if (existing) existing.setData(data);
    else {
      map.addSource(id, { type: "geojson", data });
      map.addLayer(
        {
          id,
          type: "line",
          source: id,
          minzoom: PARCEL_MIN_ZOOM,
          paint: { "line-color": "#37594b", "line-width": 1, "line-opacity": 0.8 },
        },
        parcelFill,
      );
    }
  } catch {
    /* Optional preview must never interrupt the authoritative parcel layer. */
  }
}

const arrival: mapboxgl.ExpressionSpecification = ["number", ["feature-state", "arrival"], 1];

function installLayers(map: mapboxgl.Map, overlay: GeoJSON, outline: GeoJSON) {
  map.addSource(parcelsSource, {
    type: "geojson",
    data: overlay,
    promoteId: "footprint",
    attribution: "Parcel data © MassGIS, Commonwealth of Massachusetts EOTSS",
  });
  map.addSource(streetSource, { type: "geojson", data: outline });
  map.addLayer({
    id: parcelFill,
    type: "fill",
    source: parcelsSource,
    paint: {
      "fill-color": ["case", hasOutreach, ["get", "outreachColor"], ["get", "fill"]],
      "fill-opacity": ["*", arrival, ["case", hasOutreach, OUTREACH_MAP_STYLE.fillOpacity, 0.19]],
    },
  });
  map.addLayer({
    id: "property-parcel-boundaries",
    type: "line",
    source: parcelsSource,
    paint: {
      "line-color": "#37594b",
      "line-opacity": ["*", arrival, 0.85],
      "line-width": 1,
    },
  });
  map.addLayer({
    id: "property-assigned-outline",
    type: "line",
    source: parcelsSource,
    filter: ["!=", ["get", "outreachColor"], ""],
    layout: { "line-join": "round" },
    paint: {
      "line-color": OUTREACH_MAP_STYLE.outlineColor,
      "line-width": OUTREACH_MAP_STYLE.outlineWidth,
    },
  });
  map.addLayer({
    id: "property-outreach-boundary",
    type: "line",
    source: parcelsSource,
    filter: ["!=", ["get", "outreachColor"], ""],
    layout: { "line-join": "round" },
    paint: {
      "line-color": ["get", "outreachColor"],
      "line-width": OUTREACH_MAP_STYLE.statusWidth,
    },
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
    paint: { "line-color": "#c6f279", "line-width": 4, "line-opacity": 0.95 },
  });
  map.addLayer({
    id: selectionLine,
    type: "line",
    source: parcelsSource,
    filter: footprintFilter(""),
    paint: {
      "line-color": ["case", hasOutreach, OUTREACH_MAP_STYLE.outlineColor, "#05663d"],
      "line-width": ["case", hasOutreach, 1.5, 4],
    },
  });
  map.addSource(mobileFocusSource, { type: "geojson", data: empty });
  map.addLayer({
    id: "property-mobile-focus-fill",
    type: "fill",
    source: mobileFocusSource,
    paint: { "fill-color": "#d4f68e", "fill-opacity": 0.18 },
  });
  map.addLayer({
    id: "property-mobile-focus-edge",
    type: "line",
    source: mobileFocusSource,
    layout: { "line-join": "round" },
    paint: { "line-color": "#17382b", "line-width": 5, "line-opacity": 0.8 },
  });
  map.addLayer({
    id: mobileFocusLine,
    type: "line",
    source: mobileFocusSource,
    layout: { "line-join": "round" },
    paint: { "line-color": "#d4f68e", "line-width": 2.5 },
  });
}

function installBuildingMarkers(map: mapboxgl.Map) {
  // Both basemaps can already include Streets v8 in their composite tileset.
  const streetsSource = Object.entries(map.getStyle().sources).find(
    ([, source]) => source.type === "vector" && source.url?.includes(mapboxStreets),
  )?.[0];
  const source = streetsSource ?? "property-mapbox-buildings";
  if (!streetsSource) map.addSource(source, { type: "vector", url: `mapbox://${mapboxStreets}` });

  // Keep building tiles available for matching without laying out invisible icons.
  map.addLayer({
    id: markerLayer,
    type: "fill",
    source,
    "source-layer": "building",
    minzoom: BUILDING_MIN_ZOOM,
    filter: buildingFilter,
    paint: { "fill-opacity": 0 },
  });
  map.addSource(filteredMarkersSource, { type: "geojson", data: empty, promoteId: "footprint" });
  map.addLayer({
    id: filteredMarkerLayer,
    type: "circle",
    minzoom: PARCEL_MIN_ZOOM,
    source: filteredMarkersSource,
    paint: {
      "circle-opacity": arrival,
      "circle-stroke-opacity": arrival,
      "circle-radius": 4,
      "circle-color": ["get", "fill"],
      "circle-stroke-color": ["get", "outline"],
      "circle-stroke-width": 2,
    },
  });
  map.addSource(overviewSource, { type: "geojson", data: empty, promoteId: "footprint" });
  map.addLayer({
    id: overviewLayer,
    type: "circle",
    source: overviewSource,
    paint: {
      "circle-opacity": arrival,
      "circle-stroke-opacity": arrival,
      "circle-radius": ["step", ["get", "count"], 6, 2, 13, 1000, 18, 10000, 23],
      "circle-color": ["get", "fill"],
      "circle-stroke-color": ["get", "outline"],
      "circle-stroke-width": 2,
    },
  });
  map.addLayer({
    id: overviewCountLayer,
    type: "symbol",
    source: overviewSource,
    filter: [">", ["get", "count"], 1],
    layout: {
      "text-field": ["to-string", ["get", "count"]],
      "text-font": ["DIN Offc Pro Medium", "Arial Unicode MS Regular"],
      "text-size": 11,
      "text-allow-overlap": false,
      "text-ignore-placement": false,
    },
    paint: { "text-color": "#10281d", "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
  });
  const cluster: FilterSpecification = [">", ["get", "count"], 1];
  map.addLayer({
    id: mobileOverviewLayer,
    type: "circle",
    source: overviewSource,
    layout: { visibility: "none" },
    paint: {
      "circle-opacity": arrival,
      "circle-stroke-opacity": arrival,
      "circle-radius": ["step", ["get", "count"], 4.5, 2, 11, 100, 13, 1000, 15],
      "circle-color": ["case", cluster, "#153d2d", ["get", "fill"]],
      "circle-stroke-color": ["case", cluster, "#e4efdf", ["get", "outline"]],
      "circle-stroke-width": 1.25,
    },
  });
  // The badges have guaranteed space, so the number is never hidden by collisions.
  map.addLayer({
    id: mobileCountLayer,
    type: "symbol",
    source: overviewSource,
    filter: cluster,
    layout: {
      visibility: "none",
      "text-field": ["coalesce", ["get", "shortCount"], ["to-string", ["get", "count"]]],
      "text-font": ["DIN Offc Pro Medium", "Arial Unicode MS Regular"],
      "text-size": 11,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: { "text-color": "#ffffff" },
  });
  map.addSource(outreachLayer, { type: "geojson", data: empty });
  map.addLayer({
    id: outreachLayer,
    type: "circle",
    source: outreachLayer,
    paint: {
      "circle-radius": OUTREACH_MAP_STYLE.markerRadius,
      "circle-color": ["get", "fill"],
      "circle-stroke-color": ["get", "outline"],
      "circle-stroke-width": OUTREACH_MAP_STYLE.markerOutlineWidth,
    },
  });
  const sprite = document.createElement("canvas");
  sprite.width = sprite.height = 32;
  const ctx = sprite.getContext("2d");
  if (ctx) {
    for (const status of Object.keys(HOUSEHOLD_MAP_STATUS) as HouseholdMarker[]) {
      const name = `household-${status}`;
      if (map.hasImage(name)) continue;
      ctx.clearRect(0, 0, 32, 32);
      drawStatusGlyph(ctx, status, 16, 16, 32);
      map.addImage(name, ctx.getImageData(0, 0, 32, 32), { pixelRatio: 2 });
    }
    map.addLayer({
      id: "household-icons",
      type: "symbol",
      source: outreachLayer,
      minzoom: PARCEL_MIN_ZOOM,
      layout: {
        "icon-image": ["concat", "household-", ["get", "status"]],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
  }
  map.addLayer({
    id: "household-labels",
    type: "symbol",
    source: outreachLayer,
    minzoom: 17.5,
    layout: {
      "text-field": ["get", "label"],
      "text-size": 12,
      "text-font": ["DIN Offc Pro Medium", "Arial Unicode MS Regular"],
      "text-anchor": "top",
      "text-offset": [0, 1.45],
      "text-padding": 5,
    },
    paint: { "text-color": "#10281d", "text-halo-color": "#ffffff", "text-halo-width": 2 },
  });
  return source;
}

function syncOverviewPresentation(map: mapboxgl.Map, mobile: boolean) {
  for (const id of [overviewLayer, overviewCountLayer]) {
    map.setLayoutProperty(id, "visibility", mobile ? "none" : "visible");
  }
  for (const id of [mobileOverviewLayer, mobileCountLayer]) {
    map.setLayoutProperty(id, "visibility", mobile ? "visible" : "none");
  }
}

function syncStreetPresentation(map: mapboxgl.Map, props: Props, grouped: string[]) {
  if (!map.getLayer(parcelFill)) return;
  const footprints: string[] = [];
  if (props.selection?.selected.length) {
    const selectedKeys = new Set(props.selection.selected);
    for (const { properties } of props.selection.features) {
      if (selectedKeys.has(properties.key ?? "")) footprints.push(properties.footprint);
    }
  }
  const outreachFootprints = props.outreachMarkers.features
    .map((feature) => feature.properties?.["footprint"])
    .filter((value): value is string => typeof value === "string");
  const hiddenFiltered = [...outreachFootprints, ...grouped];
  for (const layer of [outreachLayer, "household-icons", "household-labels"]) {
    if (map.getLayer(layer))
      map.setFilter(
        layer,
        grouped.length ? ["!", ["in", ["get", "footprint"], ["literal", grouped]]] : null,
      );
  }
  if (map.getLayer(filteredMarkerLayer)) {
    map.setFilter(
      filteredMarkerLayer,
      hiddenFiltered.length
        ? ["!", ["in", ["get", "footprint"], ["literal", hiddenFiltered]]]
        : null,
    );
    const mobile = isMobileMap();
    const selected = mobile ? props.selectedFootprint : undefined;
    const chosen = [
      "in",
      ["get", "footprint"],
      ["literal", selected ? [...footprints, selected] : footprints],
    ];
    map.setPaintProperty(filteredMarkerLayer, "circle-radius", ["case", chosen, 8, mobile ? 5 : 4]);
    map.setPaintProperty(filteredMarkerLayer, "circle-color", [
      "case",
      chosen,
      "#c6f279",
      ["get", "fill"],
    ]);
    map.setPaintProperty(filteredMarkerLayer, "circle-stroke-width", [
      "case",
      chosen,
      3,
      mobile ? 1.5 : 2,
    ]);
    map.setPaintProperty(filteredMarkerLayer, "circle-stroke-color", [
      "case",
      chosen,
      "#ffffff",
      ["get", "outline"],
    ]);
  }
  if (map.getLayer(outreachLayer)) {
    const active = props.selectedFootprint ?? props.activeMatch;
    const chosen = [
      "in",
      ["get", "footprint"],
      ["literal", active ? [...footprints, active] : footprints],
    ];
    map.setPaintProperty(outreachLayer, "circle-radius", [
      "step",
      ["zoom"],
      isMobileMap() ? 3.5 : 5,
      PARCEL_MIN_ZOOM,
      [
        "case",
        chosen,
        isMobileMap() ? 13 : 15,
        isMobileMap() ? 7 : OUTREACH_MAP_STYLE.markerRadius,
      ],
    ]);
    map.setPaintProperty(outreachLayer, "circle-stroke-width", [
      "case",
      chosen,
      3.5,
      isMobileMap() ? 1.75 : OUTREACH_MAP_STYLE.markerOutlineWidth,
    ]);
  }
}
const propertySheetInset = (map: mapboxgl.Map) =>
  window.matchMedia("(min-width: 64rem)").matches ? 0 : map.getContainer().clientHeight * 0.54;
const desktopPanelInset = () =>
  window.matchMedia("(min-width: 64rem)").matches
    ? Math.min(464, Math.max(352, window.innerWidth * 0.31))
    : 0;

function fitMap(
  map: mapboxgl.Map,
  bounds: MapBounds,
  wholeTown = false,
  filterFit = false,
  detail = false,
  trackingSheet = false,
) {
  const padding = Math.min(
    32,
    Math.floor(Math.min(map.getContainer().clientWidth, map.getContainer().clientHeight) / 8),
  );
  const camera = map.cameraForBounds(bounds, {
    padding: trackingSheet
      ? {
          top: padding,
          bottom: padding + Math.round(map.getContainer().clientHeight * 0.45),
          left: padding,
          right: padding,
        }
      : detail
        ? {
            top: padding,
            right: padding + desktopPanelInset(),
            bottom: padding + propertySheetInset(map),
            left: padding,
          }
        : padding,
    maxZoom: wholeTown ? 15 : filterFit ? 16.5 : 18,
  });
  if (!camera?.center || camera.zoom === undefined) return;
  map.jumpTo(
    {
      center: camera.center,
      zoom: wholeTown || filterFit ? camera.zoom : Math.max(camera.zoom, PARCEL_MIN_ZOOM),
    },
    { filterFit },
  );
}

export default function MapboxPropertyMap(props: Props) {
  const [reveal] = useState(createPropertyReveal);
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const [hover, setHover] = useState<{
    point: [number, number];
    size: { width: number; height: number };
    parcel: ParcelProperties | undefined;
    restricted: boolean;
  } | null>(null);
  const [spread, setSpread] = useState<PinSpread | null>(null);
  const activeSpread = useRef<PinSpread | null>(null);
  const closeSpread = useCallback((restoreFocus = false) => {
    const open = activeSpread.current;
    if (!open) return false;
    open.trigger?.setAttribute("aria-expanded", "false");
    activeSpread.current = null;
    setSpread(null);
    if (restoreFocus) {
      const target = open.trigger?.isConnected ? open.trigger : map.current?.getCanvas();
      target?.focus({ preventScroll: true });
    }
    return true;
  }, []);
  const syncStreetGroups = useRef<(() => void) | null>(null);
  const { basemap, onBasemapChange } = props;
  const overlay = useMemo(
    () =>
      mapboxParcelOverlay(
        props.collection,
        props.estimateStatus,
        props.parcelColors,
        props.outreachColors,
      ),
    [props.collection, props.estimateStatus, props.parcelColors, props.outreachColors],
  );
  const parcelByFootprint = useMemo(
    () =>
      new Map(
        props.collection.features.map(({ properties }) => [properties.footprint, properties]),
      ),
    [props.collection],
  );
  const current = useRef({ props, overlay, parcelByFootprint });
  const refreshTimeout = useRef<number | undefined>(undefined);
  const styleReady = useRef(false);
  const appliedBasemap = useRef<Basemap | null>(null);
  const selected = props.selectedFootprint ?? props.activeMatch ?? "";
  const syncMarkers = useRef<(() => void) | null>(null);
  const syncOverviewMarkers = useRef<(() => void) | null>(null);
  const matchingOverlay = useMemo(
    () =>
      props.matchingParcels === props.collection
        ? overlay
        : mapboxParcelOverlay(props.matchingParcels, props.estimateStatus, props.parcelColors),
    [props.matchingParcels, props.collection, overlay, props.estimateStatus, props.parcelColors],
  );
  const matchBuildings = useMemo(
    () =>
      matchingOverlay.features.length
        ? createBuildingMarkerMatcher(matchingOverlay, props.stageColor)
        : null,
    [matchingOverlay, props.stageColor],
  );
  const buildingMatcher = useRef(matchBuildings);

  useLayoutEffect(() => {
    current.current = { props, overlay, parcelByFootprint };
  }, [props, overlay, parcelByFootprint]);

  useLayoutEffect(() => {
    buildingMatcher.current = matchBuildings;
    syncMarkers.current?.();
  }, [matchingOverlay, matchBuildings]);

  useEffect(() => {
    if (!container.current) return;
    let instance: mapboxgl.Map;
    try {
      appliedBasemap.current = current.current.props.basemap;
      instance = new mapboxgl.Map({
        style: styles[appliedBasemap.current],
        attributionControl: false,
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
      current.current.props.onUnavailable();
      return;
    }
    map.current = instance;
    instance.addControl(new mapboxgl.AttributionControl({ compact: true }), "bottom-right");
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
    const mobileLayout = window.matchMedia("(max-width: 639px)");
    const clearChoices = () => {
      closeSpread();
    };
    const openSpread = (
      choices: HouseholdChoice[],
      position: [number, number],
      trigger?: HTMLButtonElement,
    ) => {
      if (trigger && activeSpread.current?.trigger === trigger) {
        closeSpread(true);
        return;
      }
      closeSpread();
      const open = { choices, position, trigger };
      activeSpread.current = open;
      trigger?.setAttribute("aria-expanded", "true");
      setSpread(open);
    };
    mobileLayout.addEventListener("change", clearChoices);
    instance.on("movestart", clearChoices);
    instance.on("resize", clearChoices);
    let buildingSource: string | undefined;
    let markerSignature = "";
    let buildingMarkers = empty;
    let groupMarkers: mapboxgl.Marker[] = [];
    let grouped: string[] = [];
    let groupSignature: string | undefined;
    const updateStreetGroups = () => {
      const state = current.current;
      const p = state.props;
      if (!instance.getLayer(outreachLayer)) return;
      const canGroup =
        isMobileMap() &&
        p.mobileMarkerPreview &&
        !p.selection &&
        !p.drawTerritory &&
        !p.fieldActive &&
        instance.getZoom() >= PARCEL_MIN_ZOOM;
      const choices = [];
      if (canGroup) {
        const seen = new Set<string>();
        const canvas = instance.getCanvas();
        for (const feature of [...p.outreachMarkers.features, ...buildingMarkers.features]) {
          const footprint = feature.properties?.footprint;
          if (typeof footprint !== "string" || seen.has(footprint)) continue;
          seen.add(footprint);
          if (
            feature.geometry.type !== "Point" ||
            feature.properties?.status === "restricted" ||
            Number(feature.properties?.count) > 1 ||
            footprint === p.mobileHouseholdFocus?.footprint ||
            footprint === (p.selectedFootprint ?? p.activeMatch)
          )
            continue;
          const parcel = state.parcelByFootprint.get(footprint);
          if (!parcel?.address.trim()) continue;
          const [lng, lat] = feature.geometry.coordinates;
          if (lng === undefined || lat === undefined) continue;
          const position: [number, number] = [lng, lat];
          const point = instance.project(position);
          if (
            point.x < -22 ||
            point.y < -22 ||
            point.x > canvas.clientWidth + 22 ||
            point.y > canvas.clientHeight + 22
          )
            continue;
          choices.push({
            footprint,
            position,
            address: parcel.address,
            town: parcel.town,
            x: point.x,
            y: point.y,
          });
        }
      }
      const groups = groupStreetMapPoints(choices);
      const signature = JSON.stringify(
        groups.map((members) =>
          members.map(({ footprint, position, address, town }) => [
            footprint,
            position,
            address,
            town,
          ]),
        ),
      );
      if (groupSignature !== signature) {
        clearChoices();
        groupSignature = signature;
        groupMarkers.forEach((marker) => marker.remove());
        grouped = groups.flatMap((members) => members.map(({ footprint }) => footprint));
        groupMarkers = groups.map((members) => {
          const button = document.createElement("button");
          button.type = "button";
          button.setAttribute("role", "button");
          button.className =
            "grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white";
          button.setAttribute("aria-label", "Spread " + members.length + " nearby household pins");
          button.setAttribute("aria-expanded", "false");
          const badge = document.createElement("span");
          badge.className =
            "grid h-7 min-w-7 place-items-center rounded-full border-2 border-white bg-[#163c2e] px-1.5 text-xs font-semibold tabular-nums text-white shadow-sm";
          badge.textContent = members.length.toString();
          button.append(badge);
          button.addEventListener("click", (event) => {
            event.stopPropagation();
            openSpread(
              [...members].sort((a, b) =>
                a.address.localeCompare(b.address, undefined, { numeric: true }),
              ),
              members[0]!.position,
              button,
            );
          });
          return new mapboxgl.Marker({ element: button, anchor: "center" })
            .setLngLat(members[0]!.position)
            .addTo(instance);
        });
      }
      syncStreetPresentation(instance, p, grouped);
    };
    syncStreetGroups.current = updateStreetGroups;
    instance.on("moveend", updateStreetGroups);
    instance.on("resize", updateStreetGroups);
    let tilesChanged = false;
    let markerTimer: number | undefined;
    const updateMarkers = () => {
      window.clearTimeout(markerTimer);
      markerTimer = undefined;
      tilesChanged = false;
      if (!buildingSource || !instance.getLayer(filteredMarkerLayer)) return;
      const findMatchingBuildings = buildingMatcher.current;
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
      buildingMarkers = data;
      reveal.update(instance, filteredMarkersSource, data);
      updateStreetGroups();
    };
    syncMarkers.current = updateMarkers;
    // Satellite imagery and unrelated sources can remain busy long after
    // building tiles are ready. Batch matching outside the tile event.
    instance.on("sourcedata", (event) => {
      if (!buildingSource || event.sourceId !== buildingSource || !event.tile) return;
      tilesChanged = true;
      if (instance.isMoving() || !buildingMatcher.current || instance.getZoom() < PARCEL_MIN_ZOOM)
        return;
      // Flush the final tile promptly instead of waiting out a partial batch.
      if (markerTimer !== undefined && !event.isSourceLoaded) return;
      window.clearTimeout(markerTimer);
      markerTimer = window.setTimeout(
        () => {
          markerTimer = undefined;
          if (!instance.isMoving()) updateMarkers();
        },
        event.isSourceLoaded ? 0 : 100,
      );
    });
    instance.on("idle", () => {
      if (tilesChanged) updateMarkers();
    });
    instance.on("moveend", updateMarkers);
    let overviewInput: TownMapMarkers | undefined;
    let overviewZoom: number | undefined;
    let phonePresentation: boolean | undefined;
    const updateOverview = () => {
      if (!instance.getLayer(overviewLayer)) return;
      const mobile = isMobileMap();
      const data = current.current.props.overviewMarkers;
      const zoom = mobile ? mobileOverviewZoom(instance.getZoom()) : undefined;
      const modeChanged = phonePresentation !== mobile;
      if (modeChanged) {
        syncOverviewPresentation(instance, mobile);
        updateStreetGroups();
      }
      if (!modeChanged && overviewInput === data && overviewZoom === zoom) return;
      phonePresentation = mobile;
      overviewInput = data;
      overviewZoom = zoom;
      reveal.update(
        instance,
        overviewSource,
        mobile ? compactMobileOverview(data, instance.getZoom()) : data,
      );
    };
    syncOverviewMarkers.current = updateOverview;
    instance.on("zoom", updateOverview);
    instance.on("resize", updateOverview);
    instance.on("style.load", () => {
      try {
        const active = current.current;
        if (!instance.getSource(parcelsSource))
          installLayers(instance, active.overlay, active.props.streetOutline ?? empty);
        syncOutlines(instance, active.props.outlines);
        if (!instance.getLayer(markerLayer)) {
          buildingSource = installBuildingMarkers(instance);
          markerSignature = "";
        }
        phonePresentation = undefined;
        groupSignature = undefined;
        updateOverview();
        instance.getSource<GeoJSONSource>(outreachLayer)?.setData(active.props.outreachMarkers);
        updateMarkers();
        updateStreetGroups();
        syncTerritories(instance, active.props.territory);
        syncFieldRoute(instance, active.props.fieldRoute, active.props.routePosition);
        const filter = footprintFilter(
          active.props.selectedFootprint ?? active.props.activeMatch ?? "",
        );
        instance.setFilter(selectionLine, filter);
        styleReady.current = true;
        window.clearTimeout(refreshTimeout.current);
        publishViewport();
      } catch {
        current.current.props.onUnavailable();
      }
    });
    instance.on("error", ({ error }) => {
      const status = (error as Error & { status?: number }).status;
      if (!styleReady.current && (status === 401 || status === 403))
        current.current.props.onUnavailable();
    });

    const markerAt = ({ x, y }: mapboxgl.Point) => {
      const layers = [
        outreachLayer,
        filteredMarkerLayer,
        overviewLayer,
        mobileOverviewLayer,
      ].filter((id) => instance.getLayer(id));
      if (!layers.length) return undefined;
      const direct = instance.queryRenderedFeatures([x, y], { layers })[0];
      return (
        direct ??
        instance.queryRenderedFeatures(
          [
            [x - 5, y - 5],
            [x + 5, y + 5],
          ],
          { layers },
        )[0]
      );
    };
    const parcelAt = (point: mapboxgl.Point) =>
      instance.getLayer(parcelFill)
        ? instance.queryRenderedFeatures(point, { layers: [parcelFill] })[0]
        : undefined;
    const touchAt = (point: mapboxgl.Point) => {
      const layers = [
        outreachLayer,
        filteredMarkerLayer,
        overviewLayer,
        mobileOverviewLayer,
      ].filter((id) => instance.getLayer(id));
      const parcel = parcelAt(point);
      if (!layers.length) return { target: parcel, ambiguous: false };
      const direct = instance.queryRenderedFeatures(point, { layers });
      const queryNear = instance.queryRenderedFeatures(
        [
          [point.x - 9, point.y - 9],
          [point.x + 9, point.y + 9],
        ],
        { layers },
      );
      const directIds = new Set(direct.map((feature) => feature.properties?.["footprint"]));
      const candidates = queryNear.flatMap((feature) => {
        if (feature.geometry.type !== "Point") return [];
        const [lng, lat] = feature.geometry.coordinates;
        const id = feature.properties?.["footprint"];
        if (typeof id !== "string" || lng === undefined || lat === undefined) return [];
        const center = instance.project([lng, lat]);
        return [
          {
            target: feature,
            id,
            distance: Math.hypot(point.x - center.x, point.y - center.y),
            direct: directIds.has(id),
          },
        ];
      });
      const id = parcel?.properties?.["footprint"];
      const overviewTap =
        instance.getZoom() < PARCEL_MIN_ZOOM &&
        candidates.some(({ direct, target }) => direct && target.layer?.id === mobileOverviewLayer);
      const state = current.current;
      // Keep grouped map points, unknown parcels and reserved properties out of the picker.
      if (
        state.props.mobileMarkerPreview &&
        !state.props.drawTerritory &&
        !overviewTap &&
        instance.getZoom() >= PARCEL_MIN_ZOOM
      ) {
        const homes = candidates.filter(
          ({ target }) =>
            (target.layer?.id === outreachLayer || target.layer?.id === filteredMarkerLayer) &&
            target.properties?.["status"] !== "restricted" &&
            !(Number(target.properties?.["count"]) > 1),
        );
        const possible = resolveMobileTap(homes).choices;
        const choices = possible?.flatMap((feature): HouseholdChoice[] => {
          const footprint = feature.properties?.["footprint"];
          if (feature.geometry.type !== "Point" || typeof footprint !== "string") return [];
          const [lng, lat] = feature.geometry.coordinates;
          const parcel = state.parcelByFootprint.get(footprint);
          if (lng === undefined || lat === undefined || !parcel?.address.trim()) return [];
          return [{ footprint, position: [lng, lat], address: parcel.address, town: parcel.town }];
        });
        if (choices && choices.length > 1)
          return { ambiguous: true, households: choices, target: undefined };
      }
      return resolveMobileTap(
        candidates,
        !overviewTap && parcel && typeof id === "string" ? { target: parcel, id } : undefined,
      );
    };
    const canvas = instance.getCanvas();
    let hoverId: string | undefined;
    let hoverTimer: number | undefined;
    let hoverPoint: [number, number];
    const clearHover = () => {
      window.clearTimeout(hoverTimer);
      if (!hoverId) return;
      hoverId = undefined;
      setHover(null);
      current.current.props.onHoverParcel(null);
    };
    const dismissHover = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (closeSpread(true)) event.preventDefault();
        clearHover();
      }
    };
    canvas.addEventListener("mouseleave", clearHover);
    window.addEventListener("keydown", dismissHover);
    instance.on("movestart", clearHover);
    instance.on("dragstart", () => current.current.props.onUserMove?.());
    instance.on("zoomstart", (event) => {
      if ("originalEvent" in event && event.originalEvent) current.current.props.onUserMove?.();
    });
    instance.on("mousemove", ({ point }) => {
      if (instance.isMoving()) return;
      if (isMobileMap() || current.current.props.fieldActive) {
        clearHover();
        return;
      }
      const marker = markerAt(point);
      const hit = marker ?? parcelAt(point);
      canvas.style.cursor = hit ? "pointer" : "";
      if (
        !hit ||
        Number(hit.properties?.["count"]) > 1 ||
        String(hit.properties?.["footprint"]).startsWith("grid:")
      ) {
        clearHover();
        return;
      }
      if (hit.properties?.["status"] === "restricted") {
        const restrictedId = "reserved:" + hit.properties["footprint"];
        if (hoverId === restrictedId) return;
        clearHover();
        hoverId = restrictedId;
        setHover({
          point: [point.x, point.y],
          size: { width: canvas.clientWidth, height: canvas.clientHeight },
          parcel: undefined,
          restricted: true,
        });
        return;
      }
      const id =
        hit.properties?.["footprint"] ?? (marker && parcelAt(point)?.properties?.["footprint"]);
      const footprint = typeof id === "string" ? id : undefined;
      const parcel = footprint ? current.current.parcelByFootprint.get(footprint) : undefined;
      const geometry = hit.geometry;
      const buildingId =
        !footprint && hit.layer && hit.id != null ? `${hit.layer.id}:${hit.id}` : undefined;
      const targetId = footprint ?? buildingId;
      hoverPoint = [point.x, point.y];
      if (targetId && targetId === hoverId) return;
      let location: [number, number] | null = null;
      if (!parcel) {
        if (geometry.type === "Point")
          location = [geometry.coordinates[0]!, geometry.coordinates[1]!];
        else if (geometry.type === "Polygon" || geometry.type === "MultiPolygon") {
          location = parcelMarkerPosition(geometry);
        }
      }
      const nextId = targetId ?? location?.join(",");
      if (nextId === hoverId) return;
      clearHover();
      if (!nextId || (!location && !parcel)) return;
      hoverId = nextId;
      hoverTimer = window.setTimeout(() => {
        setHover({
          point: hoverPoint,
          size: { width: canvas.clientWidth, height: canvas.clientHeight },
          parcel,
          restricted: false,
        });
        current.current.props.onHoverParcel(
          parcel?.key
            ? { key: parcel.key, objectId: parcel.objectId, footprint: parcel.footprint }
            : location
              ? { coordinates: location, ...(footprint ? { footprint } : {}) }
              : null,
        );
      }, 240);
    });
    instance.on("style.load", () => {
      clearHover();
      canvas.style.cursor = "";
    });
    instance.on("click", ({ lngLat, point }) => {
      clearHover();
      if (closeSpread()) return;
      const selection = current.current.props.selection;
      const mobile = isMobileMap();
      const tap = mobile && !selection ? touchAt(point) : undefined;
      if (tap && "households" in tap && tap.households) {
        openSpread(tap.households, [lngLat.lng, lngLat.lat]);
        return;
      }
      if (tap?.ambiguous) {
        if (instance.getZoom() < 19)
          instance.easeTo({
            center: lngLat,
            zoom: Math.min(20, instance.getZoom() + 1),
            duration: 200,
          });
        return;
      }
      const marker = tap ? tap.target : (markerAt(point) ?? parcelAt(point));
      if (selection && marker) {
        const footprint = marker.properties?.["footprint"];
        const matches = selection.features.filter(
          (feature) => feature.properties.footprint === footprint,
        );
        if (matches.length) selection.onSelect(matches, true);
        return;
      }
      const geometry = marker?.geometry;
      if (!geometry) {
        if (current.current.props.fieldActive && instance.getZoom() >= PARCEL_MIN_ZOOM)
          current.current.props.onPoint(lngLat.lng, lngLat.lat);
        return;
      }
      const clicked: [number, number] = [lngLat.lng, lngLat.lat];
      const location =
        geometry.type === "Point"
          ? ([geometry.coordinates[0]!, geometry.coordinates[1]!] as const)
          : geometry.type === "Polygon" || geometry.type === "MultiPolygon"
            ? marker.layer?.id === parcelFill && booleanPointInPolygon(clicked, geometry)
              ? clicked
              : parcelMarkerPosition(geometry)
            : null;
      if (!location) return;
      const footprint = marker.properties?.["footprint"];
      const regional = typeof footprint === "string" && footprint.startsWith("grid:");
      const cluster =
        geometry.type === "Point" && (regional || Number(marker.properties?.["count"]) > 1);
      if (!cluster)
        current.current.props.onPoint(
          location[0],
          location[1],
          typeof footprint === "string" ? footprint : undefined,
        );
      const preserveMarkerCamera =
        !cluster &&
        typeof footprint === "string" &&
        current.current.props.mobileMarkerPreview &&
        window.matchMedia("(max-width: 639px)").matches;
      if (preserveMarkerCamera) return;
      const zoom = instance.getZoom();
      instance.easeTo({
        center: [location[0], location[1]],
        zoom: regional
          ? mobile
            ? Math.min(20, Math.max(12, zoom + 1.5))
            : Math.min(14, Math.max(12, zoom + 2))
          : cluster
            ? mobile
              ? Math.min(20, zoom + 1.5)
              : Math.max(zoom + 1.5, 15.5)
            : Math.max(16.25, zoom, Math.min(zoom + 0.45, 17.5)),
        duration: 250,
        offset: [0, cluster ? 0 : -propertySheetInset(instance) / 2],
      });
    });
    return () => {
      clearHover();
      canvas.removeEventListener("mouseleave", clearHover);
      mobileLayout.removeEventListener("change", clearChoices);
      window.removeEventListener("keydown", dismissHover);
      window.clearTimeout(refreshTimeout.current);
      window.clearTimeout(markerTimer);
      resize.disconnect();
      syncMarkers.current = null;
      syncOverviewMarkers.current = null;
      syncStreetGroups.current = null;
      groupMarkers.forEach((marker) => marker.remove());
      map.current = null;
      reveal.dispose();
      instance.remove();
    };
  }, [props.token, reveal, closeSpread]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    styleReady.current = false;
    refreshTimeout.current = window.setTimeout(() => current.current.props.onUnavailable(), 12_000);
    try {
      if (appliedBasemap.current !== basemap) {
        appliedBasemap.current = basemap;
        instance.setStyle(styles[basemap], {
          diff: false,
          localFontFamily: undefined,
          localIdeographFontFamily: undefined,
        });
      }
    } catch {
      window.clearTimeout(refreshTimeout.current);
      current.current.props.onUnavailable();
    }
    return () => window.clearTimeout(refreshTimeout.current);
  }, [basemap, props.token]);

  useEffect(() => {
    if (map.current) reveal.update(map.current, parcelsSource, overlay);
  }, [overlay, reveal]);

  useEffect(() => {
    if (map.current?.getLayer(parcelFill)) syncOutlines(map.current, props.outlines);
  }, [props.outlines]);

  useEffect(() => {
    syncStreetGroups.current?.();
  }, [
    props.selection,
    props.drawTerritory,
    props.outreachMarkers,
    props.selectedFootprint,
    props.activeMatch,
    props.mobileMarkerPreview,
    props.mobileHouseholdFocus,
    props.fieldActive,
    parcelByFootprint,
  ]);

  useEffect(() => {
    map.current?.getSource<GeoJSONSource>(streetSource)?.setData(props.streetOutline ?? empty);
  }, [props.streetOutline]);

  useEffect(() => {
    syncOverviewMarkers.current?.();
  }, [props.overviewMarkers]);
  useEffect(() => {
    map.current?.getSource<GeoJSONSource>(outreachLayer)?.setData(props.outreachMarkers);
  }, [props.outreachMarkers]);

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

  const cameraPanelOpen = props.panelOpen && !props.preservePanelCamera;
  useEffect(() => {
    const instance = map.current;
    const bounds = props.filterBounds;
    if (!instance || !bounds || current.current.props.preservePanelCamera) return;
    if (bounds[0] === bounds[2] && bounds[1] === bounds[3]) {
      const inset =
        props.trackingPanelOpen && window.matchMedia("(max-width: 1023px)").matches
          ? instance.getContainer().clientHeight * 0.45
          : cameraPanelOpen
            ? propertySheetInset(instance)
            : 0;
      instance.easeTo({
        center: [bounds[0], bounds[1]],
        zoom: Math.max(instance.getZoom(), 17),
        offset: [0, -inset / 2],
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 500,
      });
    } else
      fitMap(
        instance,
        bounds,
        false,
        true,
        false,
        !!props.trackingPanelOpen && window.matchMedia("(max-width: 1023px)").matches,
      );
  }, [cameraPanelOpen, props.filterBounds, props.trackingPanelOpen]);

  const householdFocus = props.mobileHouseholdFocus;
  const focusAboveSheet = Boolean(props.panelOpen && props.preservePanelCamera);
  const lastFocusParcel = useRef<ParcelFeature | null>(null);
  const focusParcel = useMemo(
    () =>
      householdFocus
        ? props.collection.features.find(
            ({ properties }) => properties.footprint === householdFocus.footprint,
          )
        : undefined,
    [householdFocus, props.collection],
  );
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const mobile = window.matchMedia("(max-width: 639px)");
    // Keep the exact parcel outline when a viewport refresh briefly replaces the collection.
    if (focusParcel) lastFocusParcel.current = focusParcel;
    else if (lastFocusParcel.current?.properties.footprint !== householdFocus?.footprint)
      lastFocusParcel.current = null;
    const parcel = lastFocusParcel.current;
    const show = () => {
      const source = instance.getSource<GeoJSONSource>(mobileFocusSource);
      source?.setData(
        mobile.matches && parcel
          ? {
              type: "Feature",
              geometry: parcel.geometry,
              properties: { footprint: parcel.properties.footprint },
            }
          : empty,
      );
    };
    show();
    instance.on("style.load", show);
    mobile.addEventListener("change", show);
    return () => {
      instance.off("style.load", show);
      mobile.removeEventListener("change", show);
    };
  }, [householdFocus, focusParcel, props.token]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !householdFocus || !isMobileMap()) return;
    const height = instance.getContainer().clientHeight;
    const sheetHeight = Math.min(height * 0.76, Math.max(0, height - 92));
    const visibleCenter = (height - sheetHeight + Math.min(64, height - sheetHeight)) / 2;
    instance.easeTo({
      center: householdFocus.position,
      zoom: Math.max(instance.getZoom(), 18.5),
      offset: [0, focusAboveSheet ? visibleCenter - height / 2 : 0],
      duration: 270,
    });
  }, [householdFocus, focusAboveSheet]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !props.fieldActive) return;
    const compass = new mapboxgl.NavigationControl({ showZoom: false });
    // The status legend occupies the lower left. Leave room below the search
    // floating toolbar.
    instance.addControl(compass, "top-right");
    instance.touchZoomRotate.enableRotation();
    instance.dragRotate.enable();
    return () => {
      if (map.current !== instance) return;
      instance.removeControl(compass);
      instance.touchZoomRotate.disableRotation();
      instance.dragRotate.disable();
      instance.resetNorth();
    };
  }, [props.fieldActive]);
  useEffect(() => {
    const instance = map.current;
    if (!instance || !props.position) return;
    const dot = document.createElement("div");
    dot.className =
      "pointer-events-none size-5 rounded-full border-[3px] border-white bg-blue-600 shadow-[0_0_0_8px_#2563eb33]";
    dot.setAttribute("aria-label", "My location");
    const marker = new mapboxgl.Marker({ element: dot }).setLngLat(props.position).addTo(instance);
    return () => {
      marker.remove();
    };
  }, [props.position]);
  useEffect(() => {
    if (map.current?.getLayer(parcelFill)) syncTerritories(map.current, props.territory);
  }, [props.territory]);
  useEffect(() => {
    if (map.current?.getLayer(parcelFill))
      syncFieldRoute(map.current, props.fieldRoute, props.routePosition);
  }, [props.fieldRoute, props.routePosition]);
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const markers = props.teamLocations?.map((l) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className =
        "relative flex size-11 items-center justify-center rounded-full border-0 bg-transparent p-0 text-[#0c2417] focus-visible:outline-2 focus-visible:outline-ring";
      const destination = l.route?.stops[0]?.label;
      el.title = l.name + (destination ? " → " + destination : "");
      el.addEventListener("click", (event) => {
        event.stopPropagation();
        current.current.props.onSelectSalesperson?.(l.userId);
      });
      el.setAttribute(
        "aria-label",
        l.name + (destination ? ", heading to " + destination : "") + ", show route",
      );
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      dot.setAttribute("viewBox", "0 0 24 24");
      dot.setAttribute("aria-hidden", "true");
      dot.setAttribute("class", "size-6 overflow-visible drop-shadow-sm");
      const arrow = document.createElementNS("http://www.w3.org/2000/svg", "path");
      arrow.setAttribute("d", "M21 3 14 21 10 14 3 10Z");
      arrow.setAttribute("fill", "#0c2417");
      arrow.setAttribute("stroke", "#ffffff");
      arrow.setAttribute("stroke-width", "2");
      arrow.setAttribute("stroke-linejoin", "round");
      dot.append(arrow);
      const label = document.createElement("div");
      label.className =
        "absolute bottom-full left-1/2 mb-1.5 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-md border border-black/10 bg-white/95 px-1.5 py-0.5 text-[10px] font-medium text-[#0c2417] shadow-sm";
      const name = document.createElement("span");
      name.className = "max-w-32 truncate";
      name.textContent = l.name;
      label.append(name);
      if (destination) {
        const heading = document.createElement("span");
        heading.className = "max-w-40 truncate border-l border-black/10 pl-1 text-[#365042]";
        heading.textContent = "→ " + destination;
        label.append(heading);
      }
      el.append(dot, label);
      return new mapboxgl.Marker({ element: el, anchor: "center" })
        .setLngLat(l.point)
        .addTo(instance);
    });
    return () => {
      markers?.forEach((m) => m.remove());
    };
  }, [props.teamLocations]);
  const routeCoordinates = props.fieldRoute?.coordinates;
  useEffect(() => {
    if (
      props.fitRoute === false ||
      !routeCoordinates ||
      routeCoordinates.length < 2 ||
      !map.current
    )
      return;
    const bounds = new mapboxgl.LngLatBounds();
    for (const point of routeCoordinates) bounds.extend(point);
    map.current.fitBounds(bounds, {
      padding: {
        top: 64,
        left: 48,
        right: 48,
        bottom:
          props.panelOpen || props.trackingPanelOpen ? propertySheetInset(map.current) + 32 : 48,
      },
      maxZoom: 18,
      duration: 350,
    });
  }, [routeCoordinates, props.panelOpen, props.trackingPanelOpen, props.fitRoute]);
  const territoryFocus = props.territory?.focus;
  useEffect(() => {
    if (!territoryFocus || !map.current) return;
    const bounds = new mapboxgl.LngLatBounds();
    for (const point of territoryFocus) bounds.extend(point);
    map.current.fitBounds(bounds, { padding: 60, maxZoom: 18, duration: 350 });
  }, [territoryFocus]);
  const hoveredParcel = hover?.parcel ?? props.hoverPointProperty;
  return (
    <div className="relative h-full min-h-0 bg-muted">
      <div
        className={`absolute inset-0 [&_.mapboxgl-ctrl-bottom-left]:bottom-[var(--property-map-inset,0px)] [&_.mapboxgl-ctrl-bottom-right]:bottom-[var(--property-map-inset,0px)] [&_.mapboxgl-ctrl-top-right]:top-[calc(var(--toolbar-top,0.75rem)+4rem)]! sm:[&_.mapboxgl-ctrl-top-right]:top-16! ${props.panelOpen ? "lg:[&_.mapboxgl-ctrl-top-right]:right-[var(--property-panel-width)]! [&_.mapboxgl-ctrl-bottom-right]:lg:right-[var(--property-panel-width)]" : ""}`}
      >
        <div ref={container} className="property-map-canvas size-full" />
      </div>
      {spread &&
        map.current &&
        props.mobileMarkerPreview &&
        !props.selection &&
        !props.drawTerritory && (
          <MobilePinSpread
            key={spread.choices[0]?.footprint}
            map={map.current}
            spread={spread}
            onSelect={({ position, footprint }) => {
              closeSpread();
              props.onPoint(position[0], position[1], footprint);
            }}
          />
        )}
      {props.drawTerritory && map.current && (
        <MapSelection
          map={map.current}
          lasso
          features={[]}
          selected={[]}
          onSelect={() => {}}
          onFinish={() => props.drawTerritory?.(null)}
          onBoundary={props.drawTerritory}
        />
      )}
      {props.selection && map.current && <MapSelection map={map.current} {...props.selection} />}
      {hover && !props.drawTerritory && !props.selection && (
        <ParcelHoverCard point={hover.point} size={hover.size}>
          {hover.restricted ? (
            <div className="p-3">
              <StatusLabel status="restricted" />
            </div>
          ) : hoveredParcel ? (
            <ParcelHoverDetails
              parcel={hoveredParcel}
              crm={props.crmPreview}
              estimate={props.estimateStatus[hoveredParcel.footprint]}
            />
          ) : (
            <p className="px-3 py-2.5 font-medium">
              {props.hoverPointPending ? "Finding property…" : "Property preview unavailable"}
            </p>
          )}
        </ParcelHoverCard>
      )}
      <div
        role="group"
        aria-label="Property map controls"
        className={`absolute right-3 bottom-[calc(var(--property-map-inset,0px)+2rem)] hidden items-center gap-0.5 rounded-xl border bg-card p-0.5 shadow-sm sm:flex ${props.panelOpen ? "max-lg:hidden lg:right-[calc(var(--property-panel-width)+0.75rem)]" : ""}`}
      >
        {onBasemapChange && (
          <Button
            type="button"
            size="icon"
            className="size-8 rounded-lg"
            variant="ghost"
            aria-pressed={basemap === "satellite"}
            aria-label={
              basemap === "satellite"
                ? "Satellite view — switch to streets"
                : "Streets view — switch to satellite"
            }
            title={
              basemap === "satellite"
                ? "Satellite (switch to Streets)"
                : "Streets (switch to Satellite)"
            }
            onClick={() => onBasemapChange(basemap === "satellite" ? "streets" : "satellite")}
          >
            {basemap === "satellite" ? (
              <Satellite className="size-3.5" aria-hidden="true" />
            ) : (
              <MapIcon className="size-3.5" aria-hidden="true" />
            )}
          </Button>
        )}
        <div
          className={onBasemapChange ? "flex items-center border-l pl-0.5" : "flex items-center"}
        >
          {props.onFit && (
            <Button
              size="icon"
              variant="ghost"
              className="size-8 rounded-lg"
              aria-label={props.fitLabel}
              title={props.fitLabel}
              onClick={props.onFit}
            >
              <LocateFixed className="size-3.5" aria-hidden="true" />
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            className="size-8 rounded-lg"
            aria-label="Zoom in"
            onClick={() => map.current?.zoomIn()}
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="size-8 rounded-lg"
            aria-label="Zoom out"
            onClick={() => map.current?.zoomOut()}
          >
            <Minus className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
      {props.showParcelZoom && (
        <Button
          size="sm"
          className={`absolute bottom-[calc(var(--property-map-inset,0px)+5.25rem)] left-3 h-9 ${props.panelOpen ? "max-lg:hidden" : ""}`}
          onClick={() => map.current?.easeTo({ zoom: PARCEL_MIN_ZOOM + 0.5 })}
        >
          Zoom to parcels
        </Button>
      )}
    </div>
  );
}
