import type { LiveLocation } from "./property-explorer/live-locations";
import { drawStatusGlyph } from "./property-explorer/status-glyph";
import { StatusLabel } from "./property-explorer/status-marker";
import { Button } from "@/components/ui/button";
import { Navigation, LocateFixed, Map as MapIcon, Minus, Plus } from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { MultiPolygon, Polygon } from "geojson";
import { remainingRouteCoordinates, type MapRoute } from "@/lib/field-route";
import { type ParcelFuel } from "@/lib/parcel-fuel";
import type { TownMapMarkers } from "@/lib/town-map-overview";
import {
  PARCEL_COLORS,
  PARCEL_ESTIMATE_STYLES,
  PARCEL_MIN_ZOOM,
  parcelBounds,
  type MapRoad,
  type MunicipalityFeature,
  type ParcelCollection,
  type ParcelEstimateState,
  type ParcelFeature,
} from "@/lib/parcels";
import { scopeContains, type ParcelScope, type ScopePolygon } from "@/lib/parcel-scope";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { PARCEL_PILOT_CENTERS } from "@/lib/parcel-town-snapshot";
import {
  OUTREACH_MAP_STYLE,
  PARCEL_MARKER_BORDER,
  PARCEL_MARKER_FILL,
  parcelMarkerPosition,
} from "@/lib/parcel-map-marker";
import {
  MASSACHUSETTS_BOUNDS,
  mapBoundsCenter,
  mapFit,
  mapGeometry,
  mapGeometryBounds,
  mapLabel,
  mapGesture,
  mapPoint,
  mapScale,
  mapViewport,
  project,
  unproject,
  type MapBounds,
  type MapSize,
  type MapView,
} from "@/lib/parcel-map-view";

import {
  ParcelHoverCard,
  ParcelHoverDetails,
  type ParcelHoverTarget,
  type ParcelPreview,
} from "./property-explorer/parcel-hover-details";

const PropertyStreetMap = lazy(() => import("./property-street-map"));

type Point = [number, number];
type Props = {
  collection: ParcelCollection;
  municipalities: MunicipalityFeature[];
  roads?: MapRoad[];
  streetBasemap?: boolean;
  townOnly?: boolean;
  onStreetReady?: (ready: boolean) => void;
  showParcelZoom?: boolean;
  showPropertyMarkers?: boolean;
  fitLabel?: string;
  onFit?: () => void;
  colorPropertyMarkers?: boolean;
  markerStageColor?: string | undefined;
  outreachMarkers?: TownMapMarkers;
  outreachColors?: Record<string, string>;
  estimateStatus: Record<string, ParcelEstimateState>;
  selected: ParcelFeature | null;
  focus: ParcelFeature | null;
  scope: ParcelScope | null;
  searchOutline?: ScopePolygon;
  focusRequest: number;
  filterBounds?: MapBounds | null;
  activeMatch?: string | undefined;
  panelOpen?: boolean;
  trackingPanelOpen?: boolean;
  townMinZoom?: number;
  townBoundary?: MunicipalityFeature;
  initialFocus?: MapBounds | null;
  fitWholeTown?: boolean;
  townId: number | null;
  parcelColors?: Record<string, string>;
  parcelFuels?: Record<string, ParcelFuel>;
  restrictToVisible?: boolean;
  teamLocations?: LiveLocation[];
  onSelectSalesperson?: (id: string) => void;
  fieldRoute?: MapRoute | null;
  routePosition?: [number, number] | null;
  crmPreview?: ParcelPreview;
  onBrowse: (townId: number | null, center?: Point) => void;
  onHoverParcel?: (target: ParcelHoverTarget | null) => void;
  onTownIntent?: (townId: number | null) => void;
  onUserMove?: (() => void) | undefined;
  onViewport: (bounds: MapBounds, zoom: number, filterFit?: boolean) => void;
  onPoint: (longitude: number, latitude: number, footprint?: string) => void;
  onVisibleParcel?: (key: string) => void;
};

function shape(geometry: Polygon | MultiPolygon) {
  const path = new Path2D();
  for (const polygon of mapGeometry(geometry)) {
    for (const ring of polygon) {
      ring.forEach(([longitude, latitude], index) => {
        const [x, y] = project(longitude!, latitude!);
        if (index === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      });
      path.closePath();
    }
  }
  return path;
}

function mapShape<T extends MunicipalityFeature | ParcelFeature>(feature: T) {
  const bounds = mapGeometryBounds(feature.geometry);
  const [west, south, east, north] = bounds;
  const [left, top] = project(west, north);
  const [right, bottom] = project(east, south);
  let path: Path2D | undefined;
  return {
    feature,
    bounds,
    left,
    top,
    right,
    bottom,
    get path() {
      return (path ??= shape(feature.geometry));
    },
  };
}

type MapShape = ReturnType<typeof mapShape>;
const parcelShapes = new WeakMap<ParcelFeature, ReturnType<typeof mapShape<ParcelFeature>>>();

function cachedParcelShape(feature: ParcelFeature) {
  const existing = parcelShapes.get(feature);
  if (existing) return existing;
  const result = mapShape(feature);
  parcelShapes.set(feature, result);
  return result;
}

function mapRoad({ geometry, properties }: MapRoad) {
  const path = new Path2D();
  const lines = geometry.type === "LineString" ? [geometry.coordinates] : geometry.coordinates;
  let anchor: Point | undefined;
  let longest = 0;
  let angle = 0;
  for (const line of lines) {
    let previous: Point | undefined;
    for (const [longitude, latitude] of line) {
      const point = project(longitude!, latitude!);
      if (previous) {
        path.lineTo(...point);
        const length = Math.hypot(point[0] - previous[0], point[1] - previous[1]);
        if (length > longest) {
          longest = length;
          anchor = [(point[0] + previous[0]) / 2, (point[1] + previous[1]) / 2];
          angle = Math.atan2(point[1] - previous[1], point[0] - previous[0]);
        }
      } else {
        path.moveTo(...point);
      }
      previous = point;
    }
  }
  if (Math.abs(angle) > Math.PI / 2) angle -= Math.sign(angle) * Math.PI;
  return { ...properties, anchor, angle, path };
}

const overviewTowns = new Set([
  "Boston",
  "Worcester",
  "Springfield",
  "Pittsfield",
  "Lowell",
  "New Bedford",
  "Barnstable",
  "Greenfield",
  "Provincetown",
  "Nantucket",
]);
function findShape(context: CanvasRenderingContext2D, shapes: MapShape[], [x, y]: Point) {
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  const found = shapes.find(
    (candidate) =>
      candidate.left <= x &&
      x <= candidate.right &&
      candidate.top <= y &&
      y <= candidate.bottom &&
      context.isPointInPath(candidate.path, x, y, "evenodd"),
  );
  context.restore();
  return found?.feature;
}

const distance = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);
const midpoint = ([ax, ay]: Point, [bx, by]: Point): Point => [(ax + bx) / 2, (ay + by) / 2];

export default function ParcelMapCanvas(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const context = useRef<CanvasRenderingContext2D | null>(null);
  const [size, setSize] = useState<MapSize | null>(null);
  const [view, setView] = useState<MapView | null>(null);
  const camera = useRef<MapView | null>(null);
  const overview = useRef(true);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ start: Point; moved: boolean } | null>(null);
  const [hover, setHover] = useState<{
    feature: ParcelFeature | MunicipalityFeature;
    point: Point;
  } | null>(null);
  const [lockedPoint, setLockedPoint] = useState<Point | null>(null);
  const hoverKey = useRef<ParcelHoverTarget | null>(null);
  const hoveredTown = useRef<number | null>(null);
  const hoverTimer = useRef<number>(undefined);
  const publishTimer = useRef<number>(undefined);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [streetsReady, setStreetsReady] = useState(false);
  const onUserMove = useRef(props.onUserMove);
  useLayoutEffect(() => {
    onUserMove.current = props.onUserMove;
  }, [props.onUserMove]);
  const onStreetReady = props.onStreetReady;
  const updateStreetReady = useCallback(
    (ready: boolean) => {
      setStreetsReady(ready);
      onStreetReady?.(ready);
    },
    [onStreetReady],
  );
  const { townId } = props;
  const pilotCenter =
    props.townMinZoom && townId !== null
      ? PARCEL_PILOT_CENTERS[townId as keyof typeof PARCEL_PILOT_CENTERS]
      : undefined;
  const [moving, setMoving] = useState(false);

  const { onViewport, onHoverParcel, onTownIntent } = props;
  const viewportCallback = useRef(onViewport);
  const browseCallback = useRef(props.onBrowse);
  useLayoutEffect(() => {
    viewportCallback.current = onViewport;
    browseCallback.current = props.onBrowse;
  }, [onViewport, props.onBrowse]);
  const canDraw = typeof Path2D !== "undefined";
  const towns = useMemo(
    () =>
      canDraw
        ? props.municipalities
            .map(mapShape)
            .sort((a, b) => a.feature.properties.name.localeCompare(b.feature.properties.name))
        : [],
    [canDraw, props.municipalities],
  );
  const parcels = useMemo(
    () => (canDraw ? props.collection.features.map(cachedParcelShape) : []),
    [canDraw, props.collection],
  );
  const parcelMarkers = useMemo(
    () =>
      props.showPropertyMarkers
        ? new Map(
            parcels.flatMap(({ feature }) => {
              const location = parcelMarkerPosition(feature.geometry);
              return location
                ? [[feature, { location, projected: project(...location) }] as const]
                : [];
            }),
          )
        : null,
    [parcels, props.showPropertyMarkers],
  );
  const stateMask = useMemo(() => {
    if (!props.streetBasemap || towns.length !== (props.townOnly ? 1 : 351)) return null;
    const mask = new Path2D();
    mask.rect(-2, -2, 4, 4);
    for (const town of towns) mask.addPath(town.path);
    return mask;
  }, [props.streetBasemap, props.townOnly, towns]);
  const visibleOnMap = useMemo(() => {
    if (!view || !size) return () => false;
    const [left, top] = mapPoint(view, size, [0, 0]);
    const [right, bottom] = mapPoint(view, size, [size.width, size.height]);
    return (item: MapShape) =>
      item.right >= left && item.left <= right && item.bottom >= top && item.top <= bottom;
  }, [view, size]);
  const visibleParcels = useMemo(() => parcels.filter(visibleOnMap), [parcels, visibleOnMap]);
  const localMarkers = useMemo(() => {
    if (!view || !size) return [];
    const [left, top] = mapPoint(view, size, [-18, -18]);
    const [right, bottom] = mapPoint(view, size, [size.width + 18, size.height + 18]);
    return (props.outreachMarkers?.features ?? []).flatMap(({ properties, geometry }) => {
      const [lng, lat] = geometry.coordinates;
      if (lng === undefined || lat === undefined) return [];
      const [x, y] = project(lng, lat);
      if (x < left || x > right || y < top || y > bottom) return [];
      return [{ properties, x, y, lng, lat }];
    });
  }, [props.outreachMarkers, view, size]);
  const showingTownOverview = Boolean(view && view.zoom < PARCEL_MIN_ZOOM);
  const overviewPaths = useMemo(() => {
    if (!props.townOnly || !canDraw || !showingTownOverview || props.parcelColors) return null;
    const paths = new Map<string, Path2D>();
    for (const parcel of parcels) {
      const color = PARCEL_COLORS[parcel.feature.properties.category];
      const path = paths.get(color) ?? new Path2D();
      path.addPath(parcel.path);
      paths.set(color, path);
    }
    return paths;
  }, [props.townOnly, props.parcelColors, parcels, canDraw, showingTownOverview]);
  const selectTownAtParcelZoom = useCallback(
    (cameraView: MapView) => {
      if (
        !props.streetBasemap ||
        townId !== null ||
        cameraView.zoom < PARCEL_MIN_ZOOM ||
        !context.current
      )
        return;
      const town = findShape(context.current, towns, cameraView.center) as
        MunicipalityFeature | undefined;
      if (town) browseCallback.current(town.properties.id, unproject(...cameraView.center));
    },
    [props.streetBasemap, townId, towns],
  );
  const roads = useMemo(
    () => (canDraw ? (props.roads ?? []).map(mapRoad) : []),
    [canDraw, props.roads],
  );
  const roadStrokes = useMemo(() => {
    if (!canDraw) return [];
    const paths = [new Path2D(), new Path2D()];
    for (const road of roads) paths[road.roadClass <= 3 ? 1 : 0]!.addPath(road.path);
    return paths;
  }, [roads, canDraw]);
  const selected = useMemo(
    () => canDraw && props.selected && shape(props.selected.geometry),
    [canDraw, props.selected],
  );
  const searchOutline = useMemo(
    () => canDraw && props.searchOutline && shape(props.searchOutline.geometry),
    [canDraw, props.searchOutline],
  );
  const scope = useMemo(
    () =>
      canDraw &&
      props.scope && {
        outline: shape(props.scope.geometry.geometry),
        mask: shape(props.scope.mask.geometry),
      },
    [canDraw, props.scope],
  );

  const { townBoundary, initialFocus } = props;
  const townBounds = useMemo(
    () => (townBoundary ? mapGeometryBounds(townBoundary.geometry) : null),
    [townBoundary],
  );
  const fitWholeTown = props.fitWholeTown;
  const neighborhoodCenter = useMemo(() => {
    if (!townBoundary || !townBounds) return null;
    const pilot =
      PARCEL_PILOT_CENTERS[townBoundary.properties.id as keyof typeof PARCEL_PILOT_CENTERS];
    if (pilot) return project(pilot[0], pilot[1]);
    const [lng, lat] = mapBoundsCenter(townBounds);
    const [west, south, east, north] = townBounds;
    const offsets = [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45];
    for (const dx of offsets) {
      for (const dy of offsets) {
        const point: Point = [lng + (east - west) * dx, lat + (north - south) * dy];
        if (booleanPointInPolygon(point, townBoundary)) return project(...point);
      }
    }
    return null;
  }, [townBoundary, townBounds]);
  const update = useCallback(
    (next: MapView, publish = true, filterFit = false, fittingTown = false) => {
      if (!size) return;
      if (townBoundary && townBounds) {
        next = { ...next, zoom: Math.max(next.zoom, mapFit(townBounds, size, 24, 15).zoom) };
        if (!fittingTown && !booleanPointInPolygon(unproject(...next.center), townBoundary)) {
          const previous = camera.current?.center;
          const vertex = mapGeometry(townBoundary.geometry)[0]?.[0]?.[0];
          const fallback = vertex ? project(vertex[0]!, vertex[1]!) : next.center;
          const from =
            previous && booleanPointInPolygon(unproject(...previous), townBoundary)
              ? previous
              : fallback;
          let inside = 0;
          let outside = 1;
          const between = (amount: number): Point => [
            from[0] + (next.center[0] - from[0]) * amount,
            from[1] + (next.center[1] - from[1]) * amount,
          ];
          for (let i = 0; i < 12; i++) {
            const midpoint = (inside + outside) / 2;
            if (booleanPointInPolygon(unproject(...between(midpoint)), townBoundary))
              inside = midpoint;
            else outside = midpoint;
          }
          next = { ...next, center: between(inside) };
        }
      }
      camera.current = next;
      setView(next);
      if (publish) viewportCallback.current(mapViewport(next, size), next.zoom, filterFit);
    },
    [size, townBoundary, townBounds],
  );
  const hideHover = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    if (hoverKey.current) onHoverParcel?.(null);
    hoverKey.current = null;
    if (hoveredTown.current !== null) onTownIntent?.(null);
    hoveredTown.current = null;
    setLockedPoint(null);
    setHover(null);
  }, [onHoverParcel, onTownIntent]);

  useLayoutEffect(() => {
    const element = container.current;
    const surface = canvas.current;
    if (!element || !surface) return;
    context.current = surface.getContext("2d");
    setMapUnavailable(!context.current || !canDraw);
    const resize = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width, height });
    });
    resize.observe(element);
    return () => resize.disconnect();
  }, [canDraw]);

  useLayoutEffect(() => {
    if (!size) return;
    update(
      overview.current || !camera.current
        ? mapFit(MASSACHUSETTS_BOUNDS, size, 24, 10)
        : camera.current,
    );
  }, [size, update]);

  const fittedTown = useRef<number | null>(null);
  const fittedTownMinZoom = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!size || (fittedTown.current === townId && fittedTownMinZoom.current === props.townMinZoom))
      return;
    const town = towns.find(({ feature }) => feature.properties.id === townId);
    if (townId !== null && !town) return;
    fittedTown.current = townId;
    fittedTownMinZoom.current = props.townMinZoom;
    window.clearTimeout(publishTimer.current);
    hideHover();
    overview.current = townId === null;
    const fit = mapFit(town?.bounds ?? MASSACHUSETTS_BOUNDS, size, 24, town ? 15 : 10);
    update(
      pilotCenter
        ? {
            center: project(pilotCenter[0], pilotCenter[1]),
            zoom: Math.max(fit.zoom, props.townMinZoom ?? 0),
          }
        : fit,
    );
  }, [townId, towns, size, update, hideHover, props.townMinZoom, pilotCenter]);

  useEffect(() => {
    if (!size || !props.scope) return;
    overview.current = false;
    hideHover();
    update(mapFit(props.scope.bounds, size, 24, 20));
  }, [props.scope, props.focusRequest, size, update, hideHover]);

  const lastSearchFocus = useRef<{
    bounds: MapBounds;
    request: number;
    wholeTown: boolean;
  }>(null);
  useLayoutEffect(() => {
    const bounds = (fitWholeTown ? townBounds : initialFocus) ?? townBounds;
    if (!size || !bounds) return;
    const previous = lastSearchFocus.current;
    const wholeTown = Boolean(fitWholeTown);
    if (
      previous?.request === props.focusRequest &&
      previous.bounds === bounds &&
      previous.wholeTown === wholeTown
    )
      return;
    lastSearchFocus.current = { bounds, request: props.focusRequest, wholeTown };
    overview.current = false;
    hideHover();
    const fit = mapFit(bounds, size, fitWholeTown ? 24 : 30, 17);
    update(
      fitWholeTown
        ? fit
        : {
            center: fit.center,
            zoom: Math.max(PARCEL_MIN_ZOOM, fit.zoom),
          },
      true,
      false,
      fitWholeTown,
    );
  }, [initialFocus, townBounds, fitWholeTown, props.focusRequest, size, update, hideHover]);

  const panelOpen = useRef(props.panelOpen);
  useLayoutEffect(() => {
    panelOpen.current = props.panelOpen;
  }, [props.panelOpen]);
  const fitDetails = useCallback(
    (bounds: MapBounds) => {
      if (!size) return null;
      const inset =
        props.trackingPanelOpen && window.matchMedia("(max-width: 1023px)").matches
          ? Math.round(size.height * 0.45)
          : window.matchMedia("(max-width: 1023px)").matches && panelOpen.current
            ? Math.round(size.height * 0.52)
            : 0;
      return mapFit(
        bounds,
        size,
        Math.min(48, size.width / 8, (size.height - inset) / 8),
        18,
        inset,
      );
    },
    [size, props.trackingPanelOpen],
  );

  useEffect(() => {
    if (!props.focus) return;
    const next = fitDetails(parcelBounds(props.focus));
    if (!next) return;
    overview.current = false;
    hideHover();
    update(next);
  }, [props.focus, fitDetails, update, hideHover]);

  useEffect(() => {
    if (!props.filterBounds) return;
    const next = fitDetails(props.filterBounds);
    if (!next) return;
    overview.current = false;
    hideHover();
    update(next, true, true);
  }, [props.filterBounds, fitDetails, update, hideHover]);

  useEffect(() => {
    hideHover();
  }, [parcels, hideHover]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") hideHover();
    };
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      window.clearTimeout(publishTimer.current);
      window.clearTimeout(hoverTimer.current);
    };
  }, [hideHover]);

  useLayoutEffect(() => {
    const surface = canvas.current;
    const ctx = context.current;
    if (!view || !size || !surface || !ctx) return;
    const { width, height } = size;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.ceil(width * dpr);
    const pixelHeight = Math.ceil(height * dpr);
    if (surface.width !== pixelWidth) surface.width = pixelWidth;
    if (surface.height !== pixelHeight) surface.height = pixelHeight;
    const scale = mapScale(view.zoom);
    const dx = width / 2 - view.center[0] * scale;
    const dy = height / 2 - view.center[1] * scale;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixelWidth, pixelHeight);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, dx * dpr, dy * dpr);
    ctx.lineJoin = "round";
    if (stateMask) {
      ctx.fillStyle = "#eaf0ef";
      ctx.fill(stateMask, "evenodd");
    }
    for (const town of towns) {
      if (!visibleOnMap(town)) continue;
      const active = town.feature.properties.id === townId || hover?.feature === town.feature;
      if (streetsReady && townId && view.zoom >= PARCEL_MIN_ZOOM && !active) continue;
      ctx.fillStyle = streetsReady
        ? active
          ? "rgba(156, 198, 113, 0.10)"
          : "rgba(156, 198, 113, 0.05)"
        : active
          ? "#d4e9bd"
          : "#edf1e6";
      ctx.strokeStyle = active ? "#526c58" : "#a1ad9d";
      ctx.lineWidth = (active ? 1.4 : 0.8) / scale;
      ctx.fill(town.path, "evenodd");
      ctx.stroke(town.path);
    }
    const boundary = townBoundary && towns.find(({ feature }) => feature === townBoundary);
    ctx.save();
    if (boundary) ctx.clip(boundary.path, "evenodd");
    if (overviewPaths) {
      ctx.globalAlpha = streetsReady ? 0.45 : 0.8;
      for (const [color, path] of overviewPaths) {
        ctx.fillStyle = color;
        ctx.fill(path);
      }
      ctx.globalAlpha = 1;
    }
    const detailedParcels = overviewPaths ? [] : visibleParcels;
    const strokeOutreach = (path: Path2D, color: string) => {
      ctx.save();
      ctx.lineJoin = "round";
      ctx.strokeStyle = OUTREACH_MAP_STYLE.outlineColor;
      ctx.lineWidth = OUTREACH_MAP_STYLE.outlineWidth / scale;
      ctx.stroke(path);
      ctx.strokeStyle = color;
      ctx.lineWidth = OUTREACH_MAP_STYLE.statusWidth / scale;
      ctx.stroke(path);
      ctx.restore();
    };
    for (const { feature, path } of detailedParcels) {
      const { category, footprint } = feature.properties;
      const outreach = props.outreachColors?.[footprint];
      const color = outreach ?? props.parcelColors?.[footprint] ?? PARCEL_COLORS[category];
      ctx.fillStyle = color;
      ctx.globalAlpha =
        hover?.feature === feature
          ? 0.85
          : outreach
            ? OUTREACH_MAP_STYLE.fillOpacity
            : streetsReady
              ? props.parcelColors
                ? 0.55
                : 0.3
              : 0.8;
      ctx.fill(path, "evenodd");
      ctx.globalAlpha = 1;
      if (!outreach && view.zoom >= 15) {
        ctx.strokeStyle = "rgba(26, 53, 36, 0.48)";
        ctx.lineWidth = 0.9 / scale;
        ctx.stroke(path);
      }
    }
    for (const { feature, path } of detailedParcels) {
      const { footprint } = feature.properties;
      const outreach = props.outreachColors?.[footprint];
      if (outreach) strokeOutreach(path, outreach);
    }
    for (const { feature, path } of detailedParcels) {
      const estimate = props.estimateStatus[feature.properties.footprint];
      if (!estimate) continue;
      ctx.strokeStyle = PARCEL_ESTIMATE_STYLES[estimate].color;
      ctx.lineWidth = 2.5 / scale;
      ctx.setLineDash([5 / scale, 3 / scale]);
      ctx.stroke(path);
      ctx.setLineDash([]);
    }
    if (view.zoom >= 10 || townId) {
      ctx.lineCap = "round";
      roadStrokes.forEach((path, index) => {
        const width = index === 1 ? (view.zoom >= 15 ? 3.6 : 2.3) : view.zoom >= 15 ? 2.5 : 1.25;
        ctx.strokeStyle = index === 1 ? "#6e765d" : "#7d8e7e";
        ctx.lineWidth = (width + 1.6) / scale;
        ctx.stroke(path);
        ctx.strokeStyle = index === 1 ? "#fff0bf" : "#fcfbf5";
        ctx.lineWidth = width / scale;
        ctx.stroke(path);
      });
    }
    if (scope) {
      ctx.fillStyle = "rgba(245, 245, 237, 0.52)";
      ctx.fill(scope.mask, "evenodd");
      ctx.strokeStyle = "#315b3e";
      ctx.lineWidth = 2 / scale;
      ctx.stroke(scope.outline);
    }
    if (searchOutline) {
      ctx.strokeStyle = "#315b3e";
      ctx.lineWidth = 2 / scale;
      ctx.stroke(searchOutline);
    }
    if (selected) {
      const footprint = props.selected?.properties.footprint;
      const outreach = footprint && props.outreachColors?.[footprint];
      if (
        !outreach ||
        overviewPaths ||
        !visibleParcels.some(({ feature }) => feature.properties.footprint === footprint)
      ) {
        ctx.fillStyle = outreach || "rgba(198, 242, 121, 0.6)";
        if (outreach) ctx.globalAlpha = OUTREACH_MAP_STYLE.fillOpacity;
        ctx.fill(selected, "evenodd");
        ctx.globalAlpha = 1;
        if (outreach) strokeOutreach(selected, outreach);
      }
      ctx.strokeStyle = outreach ? OUTREACH_MAP_STYLE.outlineColor : "#173c29";
      ctx.lineWidth = (outreach ? 1.5 : 3) / scale;
      ctx.stroke(selected);
    }
    const activeMatch = props.activeMatch
      ? visibleParcels.find(({ feature }) => feature.properties.footprint === props.activeMatch)
      : undefined;
    if (activeMatch) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 5 / scale;
      ctx.stroke(activeMatch.path);
      ctx.strokeStyle = "#173c29";
      ctx.lineWidth = 2.5 / scale;
      ctx.stroke(activeMatch.path);
    }
    if (parcelMarkers && view.zoom >= PARCEL_MIN_ZOOM) {
      for (const { feature } of visibleParcels) {
        const marker = parcelMarkers.get(feature);
        if (!marker || props.outreachColors?.[feature.properties.footprint]) continue;
        const active =
          feature.properties.footprint ===
          (props.selected?.properties.footprint ?? props.activeMatch);
        ctx.beginPath();
        ctx.arc(...marker.projected, (active ? 8 : 4) / scale, 0, Math.PI * 2);
        ctx.fillStyle = active
          ? PARCEL_MARKER_BORDER
          : (props.parcelColors?.[feature.properties.footprint] ??
            (props.colorPropertyMarkers
              ? PARCEL_COLORS[feature.properties.category]
              : PARCEL_MARKER_FILL));
        const estimate = props.estimateStatus[feature.properties.footprint];
        ctx.strokeStyle = active
          ? PARCEL_MARKER_FILL
          : estimate
            ? PARCEL_ESTIMATE_STYLES[estimate].color
            : (props.markerStageColor ?? PARCEL_MARKER_BORDER);
        ctx.lineWidth = 1.5 / scale;
        ctx.fill();
        ctx.stroke();
      }
    }
    for (const { properties, x, y } of localMarkers) {
      ctx.beginPath();
      const active = properties.footprint === props.selected?.properties.footprint;
      const radius =
        view.zoom < PARCEL_MIN_ZOOM ? 5 : active ? 15 : OUTREACH_MAP_STYLE.markerRadius;
      ctx.arc(x, y, radius / scale, 0, Math.PI * 2);
      ctx.fillStyle = properties.fill;
      ctx.strokeStyle = properties.outline;
      ctx.lineWidth = (active ? 3.5 : OUTREACH_MAP_STYLE.markerOutlineWidth) / scale;
      ctx.fill();
      ctx.stroke();
      if (properties.status && view.zoom >= PARCEL_MIN_ZOOM)
        drawStatusGlyph(ctx, properties.status, x, y, 16 / scale);
    }
    if (props.fieldRoute && props.fieldRoute.coordinates.length >= 2) {
      ctx.save();
      ctx.beginPath();
      remainingRouteCoordinates(props.fieldRoute.coordinates, props.routePosition ?? null).forEach(
        ([lng, lat], idx) => {
          const [rx, ry] = project(lng, lat);
          if (idx === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        },
      );
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 7 / scale;
      ctx.stroke();
      if (props.fieldRoute.mode === "fallback") ctx.setLineDash([6 / scale, 5 / scale]);
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 3.5 / scale;
      ctx.stroke();
      ctx.setLineDash([]);
      props.fieldRoute.stops.forEach((stop, idx) => {
        const [sx, sy] = project(stop.point[0], stop.point[1]);
        ctx.beginPath();
        ctx.arc(sx, sy, 10 / scale, 0, Math.PI * 2);
        ctx.fillStyle = stop.followupDue ? "#d97706" : "#2563eb";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2 / scale;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.font = `700 ${11 / scale}px system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(idx + 1), sx, sy);
      });
      ctx.restore();
    }
    ctx.restore();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const occupied: [number, number, number, number][] = [];
    const label = (
      text: string,
      [x, y]: Point,
      font: string,
      color: string,
      gap = 3,
      angle = 0,
    ) => {
      const screenX = x * scale + dx;
      const screenY = y * scale + dy;
      ctx.font = font;
      const half = ctx.measureText(text).width / 2;
      const horizontal = half * Math.abs(Math.cos(angle)) + 8 * Math.abs(Math.sin(angle)) + gap;
      const vertical = half * Math.abs(Math.sin(angle)) + 8 * Math.abs(Math.cos(angle)) + gap;
      const left = screenX - horizontal;
      const right = screenX + horizontal;
      const top = screenY - vertical;
      const bottom = screenY + vertical;
      if (left < 5 || right > width - 5 || top < 5 || bottom > height - 5) return false;
      if (occupied.some(([l, t, r, b]) => left < r && l < right && top < b && t < bottom))
        return false;
      occupied.push([left, top, right, bottom]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#f8f9f3";
      ctx.fillStyle = color;
      ctx.save();
      ctx.translate(screenX, screenY);
      ctx.rotate(angle);
      ctx.strokeText(text, 0, 0);
      ctx.fillText(text, 0, 0);
      ctx.restore();
      return true;
    };
    if (view.zoom >= 17.5) {
      for (const { properties, x, y } of localMarkers) {
        if (properties.label)
          label(properties.label, [x, y + 24 / scale], "600 12px system-ui", "#10281d");
      }
    }
    if (
      props.selected?.properties.address &&
      !props.outreachColors?.[props.selected.properties.footprint]
    ) {
      label(
        props.selected.properties.address,
        project(...mapBoundsCenter(parcelBounds(props.selected))),
        "700 12px system-ui",
        "#173c29",
      );
    }
    if (!townBoundary && view.zoom < 10 && towns.length) {
      label("Massachusetts", project(-72.13, 42.23), "700 16px system-ui", "#173c29", 7);
    }
    if (view.zoom < 15) {
      const visibleTowns = towns.filter(visibleOnMap);
      const activeTown = visibleTowns.find(({ feature }) => feature.properties.id === townId);
      for (const town of activeTown
        ? [activeTown, ...visibleTowns.filter((item) => item !== activeTown)]
        : visibleTowns) {
        const name = mapLabel(town.feature.properties.name);
        if (view.zoom < 10 && !overviewTowns.has(name)) continue;
        label(
          name,
          [(town.left + town.right) / 2, (town.top + town.bottom) / 2],
          town === activeTown ? "700 14px system-ui" : "600 11px system-ui",
          "#365042",
        );
      }
    }
    if (view.zoom >= 11 || townId) {
      const streetNames = new Set<string>();
      for (const road of roads) {
        if (!road.name || !road.anchor || streetNames.has(road.name)) continue;
        if (townBoundary && !booleanPointInPolygon(unproject(...road.anchor), townBoundary))
          continue;
        if (
          label(mapLabel(road.name), road.anchor, "600 10px system-ui", "#35463b", 4, road.angle)
        ) {
          streetNames.add(road.name);
        }
      }
    }
    if (!parcelMarkers && view.zoom >= 17) {
      for (const parcel of visibleParcels) {
        const houseNumber = /^\d+[A-Za-z]?(?:-\d+)?(?=\s)/.exec(
          parcel.feature.properties.address,
        )?.[0];
        if (houseNumber)
          label(
            houseNumber,
            [(parcel.left + parcel.right) / 2, (parcel.top + parcel.bottom) / 2],
            "500 10px system-ui",
            "#365042",
          );
      }
    }
  }, [
    view,
    size,
    towns,
    stateMask,
    streetsReady,
    visibleParcels,
    overviewPaths,
    visibleOnMap,
    roads,
    roadStrokes,
    selected,
    scope,
    searchOutline,
    townId,
    townBoundary,
    hover?.feature,
    props.estimateStatus,
    props.parcelColors,
    props.activeMatch,
    props.selected,
    props.colorPropertyMarkers,
    props.markerStageColor,
    localMarkers,
    props.outreachColors,
    props.fieldRoute,
    props.routePosition,
    props.teamLocations,
    parcelMarkers,
  ]);

  const resetMap = () => {
    if (!size) return;
    props.onBrowse(null);
    if (townId !== null) return;
    window.clearTimeout(publishTimer.current);
    hideHover();
    overview.current = true;
    update(mapFit(MASSACHUSETTS_BOUNDS, size, 24, 10));
  };

  const localPoint = (clientX: number, clientY: number): Point => {
    const bounds = canvas.current!.getBoundingClientRect();
    return [clientX - bounds.left, clientY - bounds.top];
  };

  const hitAt = (point: Point, candidates = parcels) => {
    if (!camera.current || !size) return null;
    const worldPoint = mapPoint(camera.current, size, point);
    const location = unproject(...worldPoint);
    if (townBoundary && !booleanPointInPolygon(location, townBoundary)) return null;
    if (props.scope && !scopeContains(props.scope, ...location)) return null;
    const ctx = context.current;
    const parcel = ctx && (findShape(ctx, candidates, worldPoint) as ParcelFeature | undefined);
    const town =
      townId === null && !parcel && !props.scope && ctx
        ? (findShape(ctx, towns, worldPoint) as MunicipalityFeature | undefined)
        : undefined;
    return { location, parcel, town };
  };

  const moveHover = (point: Point) => {
    if (camera.current && size) {
      const [x, y] = mapPoint(camera.current, size, point);
      const radius = 13 / mapScale(camera.current.zoom);
      for (const { properties, x: mx, y: my } of localMarkers) {
        if (properties.status !== "restricted") continue;
        if (Math.hypot(mx - x, my - y) < radius) {
          hideHover();
          setLockedPoint(point);
          return;
        }
      }
    }
    setLockedPoint(null);
    const hit = hitAt(point, visibleParcels);
    const feature = hit?.parcel ?? hit?.town;
    if (!feature) {
      hideHover();
      return;
    }
    const target = hit?.parcel?.properties;
    const nextTown = hit?.town?.properties.id ?? null;
    if (hoveredTown.current !== nextTown) {
      hoveredTown.current = nextTown;
      onTownIntent?.(nextTown);
    }
    if (
      target?.key !== hoverKey.current?.key ||
      target?.footprint !== hoverKey.current?.footprint ||
      target?.objectId !== hoverKey.current?.objectId
    ) {
      window.clearTimeout(hoverTimer.current);
      if (hoverKey.current) onHoverParcel?.(null);
      const next = target?.key
        ? { key: target.key, footprint: target.footprint, objectId: target.objectId }
        : null;
      hoverKey.current = next;
      if (next) hoverTimer.current = window.setTimeout(() => onHoverParcel?.(next), 240);
    }
    setHover({ feature, point });
  };

  const panOrZoom = (from: Point, to: Point, zoom: number, publish = true) => {
    if (!size || !camera.current) return;
    overview.current = false;
    update(mapGesture(camera.current, size, from, to, zoom), publish);
    if (publish && camera.current) selectTownAtParcelZoom(camera.current);
  };

  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !size) return;
    const wheel = (event: WheelEvent) => {
      onUserMove.current?.();
      event.preventDefault();
      if (!camera.current) return;
      const bounds = surface.getBoundingClientRect();
      const point: Point = [event.clientX - bounds.left, event.clientY - bounds.top];
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1);
      const next = mapGesture(
        camera.current,
        size,
        point,
        point,
        camera.current.zoom - Math.max(-1, Math.min(1, delta / 240)),
      );
      overview.current = false;
      hideHover();
      update(next, false);
      window.clearTimeout(publishTimer.current);
      publishTimer.current = window.setTimeout(() => {
        if (!camera.current) return;
        update(camera.current);
        selectTownAtParcelZoom(camera.current);
      }, 180);
    };
    surface.addEventListener("wheel", wheel, { passive: false });
    return () => {
      surface.removeEventListener("wheel", wheel);
      window.clearTimeout(publishTimer.current);
    };
  }, [size, update, hideHover, selectTownAtParcelZoom]);

  const beginPointer = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || pointers.current.size >= 2) return;
    window.clearTimeout(publishTimer.current);
    const point = localPoint(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, point);
    if (!gesture.current) gesture.current = { start: point, moved: false };
    else gesture.current.moved = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    hideHover();
  };
  const movePointer = (event: PointerEvent<HTMLCanvasElement>) => {
    const point = localPoint(event.clientX, event.clientY);
    const old = pointers.current.get(event.pointerId);
    if (!old) {
      if (!pointers.current.size && event.pointerType === "mouse") moveHover(point);
      return;
    }
    if (!gesture.current || !camera.current) return;
    const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const ratio = Math.max(1, distance(other, point)) / Math.max(1, distance(other, old));
      panOrZoom(
        midpoint(other, old),
        midpoint(other, point),
        camera.current.zoom + Math.log2(ratio),
        false,
      );
    } else {
      if (!gesture.current.moved && distance(gesture.current.start, point) < 5) return;
      panOrZoom(old, point, camera.current.zoom, false);
    }
    gesture.current.moved = true;
    pointers.current.set(event.pointerId, point);
    setMoving(true);
  };
  const finishPointer = (event: PointerEvent<HTMLCanvasElement>, cancelled = false) => {
    if (!pointers.current.delete(event.pointerId) || pointers.current.size) return;
    const completed = gesture.current;
    gesture.current = null;
    setMoving(false);
    if (camera.current) update(camera.current);
    if (cancelled || !completed) return;
    if (completed.moved) {
      if (camera.current) selectTownAtParcelZoom(camera.current);
      return;
    }
    const point = localPoint(event.clientX, event.clientY);
    const current = camera.current;
    if (current && size) {
      const [x, y] = mapPoint(current, size, point);
      let nearest = 12 / mapScale(current.zoom);
      let match: { location: Point; projected: Point; footprint: string } | undefined;
      for (const { properties, x: mx, y: my, lng: longitude, lat: latitude } of localMarkers) {
        const projected: Point = [mx, my];
        const distance = Math.hypot(x - projected[0], y - projected[1]);
        if (distance >= nearest) continue;
        nearest = distance;
        match = { location: [longitude, latitude], projected, footprint: properties.footprint };
      }
      for (const { feature } of current.zoom >= PARCEL_MIN_ZOOM && parcelMarkers
        ? visibleParcels
        : []) {
        const marker = parcelMarkers?.get(feature);
        if (!marker) continue;
        const distance = Math.hypot(x - marker.projected[0], y - marker.projected[1]);
        if (distance >= nearest) continue;
        if (townBoundary && !booleanPointInPolygon(marker.location, townBoundary)) continue;
        if (props.scope && !scopeContains(props.scope, ...marker.location)) continue;
        nearest = distance;
        match = { ...marker, footprint: feature.properties.footprint };
      }
      if (match) {
        update({
          center: match.projected,
          zoom: Math.max(
            current.zoom,
            Math.min(Math.max(current.zoom + 0.45, PARCEL_MIN_ZOOM + 0.4), 17.5),
          ),
        });
        props.onPoint(...match.location, match.footprint);
        return;
      }
    }
    const hit = hitAt(point);
    if (!hit) return;
    if (hit.town && hit.town.properties.id !== townId) {
      props.onBrowse(hit.town.properties.id);
    } else if (props.onVisibleParcel) {
      if (hit.parcel?.properties.key) props.onVisibleParcel(hit.parcel.properties.key);
    } else if (
      (!props.restrictToVisible || hit.parcel) &&
      (hit.parcel || props.scope || (camera.current?.zoom ?? 0) >= PARCEL_MIN_ZOOM)
    ) {
      props.onPoint(...hit.location, hit.parcel?.properties.footprint);
    }
  };

  const changeZoom = (delta: number) => {
    onUserMove.current?.();
    if (!size || !camera.current) return;
    hideHover();
    const center: Point = [size.width / 2, size.height / 2];
    panOrZoom(center, center, camera.current.zoom + delta);
  };

  const hovered = hover?.feature.properties;
  const parcel = hovered && "footprint" in hovered ? hovered : null;

  return (
    <div ref={container} className="relative h-full min-h-0 overflow-hidden bg-[#eaf0ef]">
      {props.streetBasemap && view && size && (
        <Suspense fallback={null}>
          <PropertyStreetMap
            view={view}
            size={size}
            onReady={updateStreetReady}
            bounds={props.townOnly ? townBounds : null}
          />
        </Suspense>
      )}
      <canvas
        ref={canvas}
        className={`absolute inset-0 block size-full touch-none select-none ${moving ? "cursor-grabbing" : hover ? "cursor-pointer" : "cursor-grab"}`}
        aria-label="Massachusetts parcel map. Use arrow keys to pan, plus and minus to zoom, or select a property from the results list."
        tabIndex={mapUnavailable ? -1 : 0}
        onKeyDown={(event) => {
          if (!size || !camera.current) return;
          if (event.key === "+" || event.key === "=" || event.key === "-") {
            event.preventDefault();
            changeZoom(event.key === "-" ? -1 : 1);
            return;
          }
          const offsets: Partial<Record<string, Point>> = {
            ArrowLeft: [80, 0],
            ArrowRight: [-80, 0],
            ArrowUp: [0, 80],
            ArrowDown: [0, -80],
          };
          const offset = offsets[event.key];
          if (!offset) return;
          event.preventDefault();
          onUserMove.current?.();
          hideHover();
          panOrZoom([0, 0], offset, camera.current.zoom);
        }}
        onPointerDown={(event) => {
          props.onUserMove?.();
          beginPointer(event);
        }}
        onPointerMove={movePointer}
        onPointerUp={(event) => finishPointer(event)}
        onPointerCancel={(event) => finishPointer(event, true)}
        onLostPointerCapture={(event) => finishPointer(event, true)}
        onPointerLeave={hideHover}
      />
      {view &&
        size &&
        props.teamLocations?.map((location) => {
          const point = project(...location.point);
          const scale = mapScale(view.zoom);
          const left = (point[0] - view.center[0]) * scale + size.width / 2;
          const top = (point[1] - view.center[1]) * scale + size.height / 2;
          const destination = location.route?.stops[0]?.label;
          return (
            <button
              key={location.userId}
              type="button"
              className="absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-ring"
              style={{ left, top }}
              aria-label={
                location.name + (destination ? ", heading to " + destination : "") + ", show route"
              }
              title={location.name + (destination ? " → " + destination : "")}
              onClick={() => props.onSelectSalesperson?.(location.userId)}
            >
              <Navigation className="size-6 fill-primary text-white drop-shadow-sm" />
              <span className="absolute bottom-full left-1/2 mb-1.5 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-md border border-black/10 bg-white/95 px-1.5 py-0.5 text-[10px] font-medium text-[#0c2417] shadow-sm">
                <span className="max-w-32 truncate">{location.name}</span>
                {destination && (
                  <span className="max-w-40 truncate border-l border-black/10 pl-1 text-[#365042]">
                    → {destination}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      <div
        className={`absolute right-3 flex flex-col gap-1.5 ${props.showPropertyMarkers ? "max-sm:hidden" : ""} ${props.showPropertyMarkers ? "bottom-[calc(var(--property-map-inset,0px)+2rem)]" : "top-3"}`}
      >
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 bg-card"
          aria-label="Zoom in"
          onClick={() => changeZoom(1)}
          disabled={mapUnavailable || !size || view?.zoom === 20}
        >
          <Plus aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 bg-card"
          aria-label="Zoom out"
          onClick={() => changeZoom(-1)}
          disabled={mapUnavailable || !size || view?.zoom === 5}
        >
          <Minus aria-hidden="true" />
        </Button>
        {props.onFit && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-11 bg-card"
            aria-label={props.fitLabel}
            title={props.fitLabel}
            onClick={props.onFit}
          >
            <LocateFixed aria-hidden="true" />
          </Button>
        )}
        {!townBoundary && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-11 bg-card"
            aria-label="Show all of Massachusetts"
            title="Show all of Massachusetts"
            onClick={resetMap}
            disabled={!size}
          >
            <MapIcon aria-hidden="true" />
          </Button>
        )}
      </div>
      {props.showParcelZoom && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={`absolute left-3 bg-card ${props.showPropertyMarkers ? "bottom-[calc(var(--property-map-inset,0px)+5.25rem)]" : streetsReady ? "top-3" : "top-20"}`}
          onClick={() => {
            const current = camera.current;
            if (!current) return;
            overview.current = false;
            hideHover();
            update({
              center: neighborhoodCenter ?? current.center,
              zoom: Math.max(current.zoom, PARCEL_MIN_ZOOM + 1),
            });
          }}
        >
          Zoom to properties
        </Button>
      )}
      {lockedPoint && size && (
        <ParcelHoverCard point={lockedPoint} size={size}>
          <div className="p-3">
            <StatusLabel status="restricted" />
          </div>
        </ParcelHoverCard>
      )}
      {hover && hovered && size && (
        <ParcelHoverCard point={hover.point} size={size} maxWidth={parcel ? 304 : 160}>
          {parcel ? (
            <ParcelHoverDetails
              parcel={parcel}
              crm={props.crmPreview}
              estimate={props.estimateStatus[parcel.footprint]}
              parcelFuel={props.parcelFuels?.[parcel.footprint]}
            />
          ) : "name" in hovered ? (
            <p className="px-3 py-2 font-semibold">{mapLabel(hovered.name)}</p>
          ) : null}
        </ParcelHoverCard>
      )}
      {mapUnavailable && (
        <p
          role="status"
          className="absolute left-3 right-16 top-16 rounded-md border bg-card p-3 text-sm"
        >
          The map is unavailable on this device. Search and select properties from the results list.
        </p>
      )}
    </div>
  );
}
