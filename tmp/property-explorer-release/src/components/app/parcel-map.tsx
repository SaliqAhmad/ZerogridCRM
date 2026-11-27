import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Map as MapIcon, Minus, Plus } from "lucide-react";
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
import { FUEL_STYLES, parcelFuelLabel, type ParcelFuel } from "@/lib/parcel-fuel";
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
  type ParcelProperties,
} from "@/lib/parcels";
import { scopeContains, type ParcelScope, type ScopePolygon } from "@/lib/parcel-scope";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { PARCEL_PILOT_CENTERS } from "@/lib/parcel-town-snapshot";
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

const PropertyStreetMap = lazy(() => import("./property-street-map"));

type Point = [number, number];
export type ParcelHoverTarget = { key: string; footprint: string; objectId: number };
type ParcelPreview = ParcelHoverTarget & {
  property?: ParcelProperties | undefined;
  detailsPending?: boolean;
  detailsUnavailable?: boolean;
  fuelPending?: boolean;
  fuelUnavailable?: boolean;
  fuel?: ParcelFuel | undefined;
  heatingType?: string | undefined;
  crmError?: boolean;
  records?:
    | { id: string; unit: string | null; placement: string; status: string; assignee: string }[]
    | undefined;
  extraRecords?: number;
};
type Props = {
  collection: ParcelCollection;
  municipalities: MunicipalityFeature[];
  roads?: MapRoad[];
  streetBasemap?: boolean;
  townOnly?: boolean;
  onStreetReady?: (ready: boolean) => void;
  showParcelZoom?: boolean;
  estimateStatus: Record<string, ParcelEstimateState>;
  selected: ParcelFeature | null;
  focus: ParcelFeature | null;
  scope: ParcelScope | null;
  searchOutline?: ScopePolygon;
  focusRequest: number;
  filterBounds?: MapBounds | null;
  activeMatch?: string | undefined;
  panelOpen?: boolean;
  townLoading?: boolean;
  townMinZoom?: number;
  townBoundary?: MunicipalityFeature;
  initialFocus?: MapBounds | null;
  fitWholeTown?: boolean;
  focusTownParcels?: boolean;
  townId: number | null;
  parcelColors?: Record<string, string>;
  parcelFuels?: Record<string, ParcelFuel>;
  restrictToVisible?: boolean;
  crmPreview?: ParcelPreview;
  onBrowse: (townId: number | null, center?: Point) => void;
  onHoverParcel?: (target: ParcelHoverTarget | null) => void;
  onTownIntent?: (townId: number | null) => void;
  onViewport: (bounds: MapBounds, zoom: number, filterFit?: boolean) => void;
  onPoint: (longitude: number, latitude: number) => void;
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
  const previewNode = useRef<HTMLDivElement>(null);
  const [previewHeight, setPreviewHeight] = useState(250);
  const hoverFeature = hover?.feature;
  useLayoutEffect(() => {
    if (!hoverFeature || !previewNode.current) return;
    const element = previewNode.current;
    setPreviewHeight(element.offsetHeight);
    const observer = new ResizeObserver(() => setPreviewHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [hoverFeature]);
  const hoverKey = useRef<ParcelHoverTarget | null>(null);
  const hoveredTown = useRef<number | null>(null);
  const hoverTimer = useRef<number>(undefined);
  const publishTimer = useRef<number>(undefined);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [streetsReady, setStreetsReady] = useState(false);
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
  const focusTownParcels = props.focusTownParcels;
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
    townParcels: boolean;
  }>(null);
  useLayoutEffect(() => {
    const bounds = (fitWholeTown ? townBounds : initialFocus) ?? townBounds;
    if (!size || !bounds) return;
    const previous = lastSearchFocus.current;
    const wholeTown = Boolean(fitWholeTown);
    const townParcels = Boolean(focusTownParcels);
    if (
      previous?.request === props.focusRequest &&
      previous.bounds === bounds &&
      previous.wholeTown === wholeTown &&
      previous.townParcels === townParcels
    )
      return;
    lastSearchFocus.current = { bounds, request: props.focusRequest, wholeTown, townParcels };
    overview.current = false;
    hideHover();
    const fit = mapFit(bounds, size, fitWholeTown ? 24 : 30, 17);
    update(
      fitWholeTown
        ? fit
        : {
            center: (townParcels && neighborhoodCenter) || fit.center,
            zoom: Math.max(townParcels ? PARCEL_MIN_ZOOM + 0.75 : PARCEL_MIN_ZOOM, fit.zoom),
          },
      true,
      false,
      fitWholeTown,
    );
  }, [
    initialFocus,
    townBounds,
    fitWholeTown,
    props.focusRequest,
    size,
    update,
    hideHover,
    focusTownParcels,
    neighborhoodCenter,
  ]);

  const panelOpen = useRef(props.panelOpen);
  useLayoutEffect(() => {
    panelOpen.current = props.panelOpen;
  }, [props.panelOpen]);
  const fitDetails = useCallback(
    (bounds: MapBounds) => {
      if (!size) return null;
      const inset =
        window.matchMedia("(max-width: 1023px)").matches && panelOpen.current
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
    [size],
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
    for (const parcel of overviewPaths ? [] : visibleParcels) {
      const { feature, path } = parcel;
      const { category, footprint } = feature.properties;
      const color = props.parcelColors?.[footprint] ?? PARCEL_COLORS[category];
      const estimate = props.estimateStatus[footprint];
      ctx.fillStyle = color;
      ctx.globalAlpha =
        hover?.feature === feature ? 0.85 : streetsReady ? (props.parcelColors ? 0.55 : 0.3) : 0.8;
      ctx.fill(path, "evenodd");
      ctx.globalAlpha = 1;
      if (view.zoom >= 15) {
        ctx.strokeStyle = "rgba(26, 53, 36, 0.48)";
        ctx.lineWidth = 0.9 / scale;
        ctx.stroke(path);
      }
      if (estimate) {
        ctx.strokeStyle = PARCEL_ESTIMATE_STYLES[estimate].color;
        ctx.lineWidth = 2.5 / scale;
        ctx.setLineDash([5 / scale, 3 / scale]);
        ctx.stroke(path);
        ctx.setLineDash([]);
      }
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
      ctx.fillStyle = "rgba(198, 242, 121, 0.6)";
      ctx.fill(selected, "evenodd");
      ctx.strokeStyle = "#173c29";
      ctx.lineWidth = 3 / scale;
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
    if (props.selected?.properties.address) {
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
    if (view.zoom >= 17) {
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
      target?.footprint !== hoverKey.current?.footprint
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
    const hit = hitAt(localPoint(event.clientX, event.clientY));
    if (!hit) return;
    if (hit.town && hit.town.properties.id !== townId) {
      props.onBrowse(hit.town.properties.id);
    } else if (props.onVisibleParcel) {
      if (hit.parcel?.properties.key) props.onVisibleParcel(hit.parcel.properties.key);
    } else if (
      (!props.restrictToVisible || hit.parcel) &&
      (hit.parcel || props.scope || (camera.current?.zoom ?? 0) >= PARCEL_MIN_ZOOM)
    ) {
      props.onPoint(...hit.location);
    }
  };

  const changeZoom = (delta: number) => {
    if (!size || !camera.current) return;
    hideHover();
    const center: Point = [size.width / 2, size.height / 2];
    panOrZoom(center, center, camera.current.zoom + delta);
  };

  const hovered = hover?.feature.properties;
  const parcel = hovered && "footprint" in hovered ? hovered : null;
  const estimate = parcel ? props.estimateStatus[parcel.footprint] : undefined;
  const crm = props.crmPreview;
  const preview =
    parcel && crm && crm.key === parcel.key && crm.footprint === parcel.footprint ? crm : undefined;
  const facts = preview?.property ?? parcel;
  const fuel = facts && (preview ? preview.fuel : props.parcelFuels?.[facts.footprint]);
  const loadingFacts = Boolean(parcel?.key && (!preview || preview.detailsPending));
  const loadingFuel = Boolean(parcel?.key && preview?.fuelPending && !fuel);
  const area = facts?.residentialArea || facts?.buildingArea;
  const details = facts
    ? [
        ["Built", facts.yearBuilt && facts.yearBuilt > 0 ? String(facts.yearBuilt) : ""],
        ["Units", facts.units && facts.units > 0 ? facts.units.toLocaleString() : ""],
        ["Property type", facts.useDescription || mapLabel(facts.category.toUpperCase())],
        [
          facts.residentialArea ? "Living area" : "Building area",
          area && area > 0 ? `${area.toLocaleString()} sq ft` : "",
        ],
        ["Heating type", preview?.heatingType || ""],
      ].filter(([, value]) => value)
    : [];
  const previewWidth = size ? Math.min(facts ? 288 : 160, size.width - 16) : 0;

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
          hideHover();
          panOrZoom([0, 0], offset, camera.current.zoom);
        }}
        onPointerDown={beginPointer}
        onPointerMove={movePointer}
        onPointerUp={(event) => finishPointer(event)}
        onPointerCancel={(event) => finishPointer(event, true)}
        onLostPointerCapture={(event) => finishPointer(event, true)}
        onPointerLeave={hideHover}
      />
      {props.townLoading && (
        <p
          role="status"
          className="pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-md border bg-card px-2 py-1 text-xs text-muted-foreground"
        >
          <LoadingSpinner className="size-3 motion-reduce:animate-none" />
          Loading nearby properties…
        </p>
      )}
      <div className="absolute right-3 top-3 flex flex-col gap-1.5">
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
          className={`absolute left-3 bg-card ${streetsReady ? "top-3" : "top-20"}`}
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
      {hover && hovered && size && (
        <div
          ref={previewNode}
          className="pointer-events-none absolute z-20 overflow-hidden rounded-xl border border-border bg-card text-xs text-card-foreground shadow-lg"
          style={{
            width: previewWidth,
            maxHeight: size.height - 16,
            left: Math.max(
              8,
              hover.point[0] + 12 + previewWidth <= size.width - 8
                ? hover.point[0] + 12
                : Math.min(hover.point[0] - previewWidth - 12, size.width - previewWidth - 8),
            ),
            top: Math.max(8, Math.min(hover.point[1] + 12, size.height - previewHeight - 8)),
          }}
          aria-hidden="true"
        >
          {facts ? (
            <>
              <div className="space-y-2.5 px-3 py-2.5">
                <div className="space-y-0.5">
                  <p className="break-words text-sm font-semibold leading-snug">
                    {facts.address
                      ? mapLabel(facts.address)
                      : loadingFacts
                        ? "Loading property address…"
                        : "Property address unavailable"}
                  </p>
                  {facts.town && (
                    <p className="text-muted-foreground">
                      {mapLabel(facts.town)}, MA {facts.zip}
                    </p>
                  )}
                </div>
                {(fuel || (preview && !loadingFuel)) && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 font-medium">
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: FUEL_STYLES[fuel ?? "unknown"].color }}
                    />
                    {parcelFuelLabel(fuel, { unavailable: preview?.fuelUnavailable })}
                  </span>
                )}
                {details.length > 0 && (
                  <dl className="space-y-1">
                    {details.map(([label, value]) => (
                      <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2" key={label}>
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="break-words font-medium">{value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {facts.owner && (
                  <div className="space-y-0.5 border-t pt-2">
                    <p className="text-muted-foreground">Owner of record</p>
                    <p className="break-words font-medium">{mapLabel(facts.owner)}</p>
                  </div>
                )}
                {(loadingFacts || loadingFuel) && (
                  <p className="flex items-center gap-2 rounded-md bg-muted px-2 py-1.5 text-muted-foreground">
                    <LoadingSpinner className="size-3 shrink-0 motion-reduce:animate-none" />
                    {loadingFacts ? "Loading property details…" : "Checking heating fuel…"}
                  </p>
                )}
                {preview?.detailsUnavailable && (
                  <p className="text-muted-foreground">
                    Additional property details are unavailable.
                  </p>
                )}
              </div>
              <div className="space-y-1.5 border-t px-3 py-2">
                <p className="font-semibold">CRM status</p>
                {preview?.crmError ? (
                  <p className="text-muted-foreground">CRM status is unavailable.</p>
                ) : !parcel?.key ? (
                  <p className="text-muted-foreground">CRM match unavailable.</p>
                ) : !preview?.records ? (
                  <p className="text-muted-foreground">Checking linked records…</p>
                ) : !preview.records.length ? (
                  <p className="text-muted-foreground">No linked records you can view.</p>
                ) : (
                  preview.records.map((record) => (
                    <div className="space-y-0.5" key={record.id}>
                      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-medium">
                          {record.placement}
                          {record.unit ? ` · Unit ${record.unit}` : ""}
                        </span>
                        {record.status && (
                          <span className="rounded-full border bg-muted px-1.5 py-px capitalize">
                            {record.status}
                          </span>
                        )}
                      </p>
                      <p className="truncate text-muted-foreground">
                        {record.assignee === "Unassigned"
                          ? "Unassigned"
                          : `Assigned to ${record.assignee}`}
                      </p>
                    </div>
                  ))
                )}
                {Boolean(preview?.extraRecords) && (
                  <p className="text-muted-foreground">
                    +{preview?.extraRecords} more linked records
                  </p>
                )}
                {estimate && (
                  <p className="font-medium">{PARCEL_ESTIMATE_STYLES[estimate].label}</p>
                )}
              </div>
              <p className="border-t px-3 py-1.5 text-muted-foreground">
                Click to open property details
              </p>
            </>
          ) : "name" in hovered ? (
            <p className="px-3 py-2 font-semibold">{mapLabel(hovered.name)}</p>
          ) : null}
        </div>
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
