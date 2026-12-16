import { MASSACHUSETTS_BOUNDS } from "./parcel-map-view";
import { isMapPointInBounds } from "./town-map-overview";
import { distanceMeters, type FieldRecord, type Position } from "./canvassing";

export const MAX_OPTIMIZATION_WAYPOINTS = 12;
export const MAX_SESSION_ROUTE_CALLS = 100;
const WALK_SPEED_MPS = 1.35;

export type RouteCandidate = {
  record: FieldRecord;
  point: Position;
  distance: number | null;
};

export type RouteStop = {
  recordId: string;
  label: string;
  point: Position;
  followupDue: boolean;
  distanceMeters: number | null;
  durationSeconds: number | null;
};

export type RouteStep = {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
};

export type MapRoute = Pick<FieldRoute, "mode" | "coordinates"> & {
  stops: (Pick<RouteStop, "point" | "followupDue"> & { label?: string | undefined })[];
};

export type FieldRoute = {
  mode: "directions" | "optimized" | "fallback";
  origin: Position;
  originIsGps: boolean;
  coordinates: Position[];
  distanceMeters: number;
  durationSeconds: number;
  stops: RouteStop[];
  steps: RouteStep[];
  note?: string;
};

export function stopAddressLabel(record: Pick<FieldRecord, "address" | "name" | "unit">): string {
  const base = record.address || record.name;
  const unit = record.unit?.replace(/^unit:/, "#").replace(/^(single|building)$/, "") ?? "";
  return unit ? `${base} ${unit}` : base;
}

export function isValidMassachusettsPosition(point: Position): boolean {
  return point.every(Number.isFinite) && isMapPointInBounds(point, MASSACHUSETTS_BOUNDS);
}

export function formatWalkDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "< 1 min";
  const mins = Math.round(seconds / 60);
  if (mins < 1) return "< 1 min";
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

export function buildRouteCacheKey(
  kind: "directions" | "optimized",
  origin: Position | null,
  stopIds: string[],
): string {
  const snap = (v: number) => Math.round(v / 0.00015);
  const originKey = origin ? `${snap(origin[0])},${snap(origin[1])}` : "none";
  return `${kind}:${originKey}:${stopIds.join(",")}`;
}

export function selectOptimizationBatch(
  candidates: RouteCandidate[],
  maxStops: number,
): RouteCandidate[] {
  const valid = candidates.filter((c) => isValidMassachusettsPosition(c.point));
  const sorted = [...valid].sort(
    (a, b) =>
      Number(b.record.followupDue) - Number(a.record.followupDue) ||
      (a.distance ?? 0) - (b.distance ?? 0),
  );
  return sorted.slice(0, Math.max(0, maxStops));
}

function encodeCoords(points: Position[]): string {
  return points.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(";");
}

export function buildDirectionsUrl(origin: Position, destination: Position, token: string): string {
  if (!isValidMassachusettsPosition(origin) || !isValidMassachusettsPosition(destination)) {
    throw new Error("Directions require coordinates inside Massachusetts.");
  }
  const params = new URLSearchParams({
    geometries: "geojson",
    overview: "full",
    steps: "true",
    access_token: token,
  });
  return `https://api.mapbox.com/directions/v5/mapbox/walking/${encodeCoords([origin, destination])}?${params.toString()}`;
}

export function buildOptimizationUrl(points: Position[], token: string): string {
  if (points.length < 2 || points.length > MAX_OPTIMIZATION_WAYPOINTS) {
    throw new Error(`Route optimization supports 2 to ${MAX_OPTIMIZATION_WAYPOINTS} coordinates.`);
  }
  if (!points.every(isValidMassachusettsPosition)) {
    throw new Error("Route stops must be inside Massachusetts.");
  }
  const params = new URLSearchParams({
    source: "first",
    destination: "last",
    roundtrip: "false",
    geometries: "geojson",
    overview: "full",
    steps: "true",
    access_token: token,
  });
  return `https://api.mapbox.com/optimized-trips/v1/mapbox/walking/${encodeCoords(points)}?${params.toString()}`;
}

type RawStep = {
  distance?: unknown;
  duration?: unknown;
  maneuver?: { instruction?: unknown };
};
type RawLeg = {
  distance?: unknown;
  duration?: unknown;
  steps?: RawStep[];
};
type RawRouteLike = {
  distance?: unknown;
  duration?: unknown;
  geometry?: { type?: unknown; coordinates?: unknown };
  legs?: RawLeg[];
};

function parseCoordinates(raw: unknown): Position[] {
  if (!Array.isArray(raw)) return [];
  const coords: Position[] = [];
  for (const item of raw) {
    if (
      Array.isArray(item) &&
      item.length >= 2 &&
      typeof item[0] === "number" &&
      typeof item[1] === "number" &&
      Number.isFinite(item[0]) &&
      Number.isFinite(item[1])
    ) {
      coords.push([item[0], item[1]]);
    }
  }
  return coords;
}

function parseSteps(legs: RawLeg[] | undefined): RouteStep[] {
  const firstLeg = legs?.[0];
  if (!firstLeg || !Array.isArray(firstLeg.steps)) return [];
  return firstLeg.steps.flatMap((step) => {
    const instruction =
      typeof step.maneuver?.instruction === "string" ? step.maneuver.instruction.trim() : "";
    if (!instruction) return [];
    return [
      {
        instruction,
        distanceMeters: typeof step.distance === "number" ? step.distance : 0,
        durationSeconds: typeof step.duration === "number" ? step.duration : 0,
      },
    ];
  });
}

export function parseDirectionsResponse(
  payload: unknown,
  origin: Position,
  originIsGps: boolean,
  destination: { record: FieldRecord; point: Position },
): FieldRoute {
  const data = payload as { code?: unknown; message?: unknown; routes?: RawRouteLike[] } | null;
  if (!data || data.code !== "Ok" || !Array.isArray(data.routes) || !data.routes[0]) {
    throw new Error(
      typeof data?.message === "string" && data.message ? data.message : "No walking route found.",
    );
  }
  const route = data.routes[0];
  const coordinates = parseCoordinates(route.geometry?.coordinates);
  const totalDistance = typeof route.distance === "number" ? route.distance : 0;
  const totalDuration = typeof route.duration === "number" ? route.duration : 0;
  return {
    mode: "directions",
    origin,
    originIsGps,
    coordinates: coordinates.length >= 2 ? coordinates : [origin, destination.point],
    distanceMeters: totalDistance,
    durationSeconds: totalDuration,
    stops: [
      {
        recordId: destination.record.id,
        label: stopAddressLabel(destination.record),
        point: destination.point,
        followupDue: destination.record.followupDue,
        distanceMeters: totalDistance,
        durationSeconds: totalDuration,
      },
    ],
    steps: parseSteps(route.legs),
  };
}

export function parseOptimizationResponse(
  payload: unknown,
  origin: Position,
  originIsGps: boolean,
  batch: RouteCandidate[],
): FieldRoute {
  const data = payload as {
    code?: unknown;
    message?: unknown;
    trips?: RawRouteLike[];
    waypoints?: Array<{ waypoint_index?: unknown }>;
  } | null;
  if (
    !data ||
    data.code !== "Ok" ||
    !Array.isArray(data.trips) ||
    !data.trips[0] ||
    !Array.isArray(data.waypoints)
  ) {
    throw new Error(
      typeof data?.message === "string" && data.message
        ? data.message
        : "Could not optimize walking route.",
    );
  }
  const trip = data.trips[0];
  const legs = Array.isArray(trip.legs) ? trip.legs : [];
  const offset = originIsGps ? 1 : 0;
  const expectedWaypoints = batch.length + offset;
  if (data.waypoints.length < expectedWaypoints) {
    throw new Error("Incomplete optimized route response.");
  }

  const orderedEntries = batch
    .map((candidate, batchIndex) => {
      const wp = data.waypoints![batchIndex + offset];
      const order =
        typeof wp?.waypoint_index === "number" ? wp.waypoint_index : batchIndex + offset;
      return { candidate, order };
    })
    .sort((a, b) => a.order - b.order);

  const stops: RouteStop[] = orderedEntries.map(({ candidate }, index) => {
    const legIndex = originIsGps ? index : index - 1;
    const leg = legIndex >= 0 ? legs[legIndex] : undefined;
    return {
      recordId: candidate.record.id,
      label: stopAddressLabel(candidate.record),
      point: candidate.point,
      followupDue: candidate.record.followupDue,
      distanceMeters: typeof leg?.distance === "number" ? leg.distance : 0,
      durationSeconds: typeof leg?.duration === "number" ? leg.duration : 0,
    };
  });

  const coordinates = parseCoordinates(trip.geometry?.coordinates);
  const fallbackCoords = [...(originIsGps ? [origin] : []), ...stops.map((s) => s.point)];

  return {
    mode: "optimized",
    origin,
    originIsGps,
    coordinates: coordinates.length >= 2 ? coordinates : fallbackCoords,
    distanceMeters: typeof trip.distance === "number" ? trip.distance : 0,
    durationSeconds: typeof trip.duration === "number" ? trip.duration : 0,
    stops,
    steps: parseSteps(legs),
    ...(originIsGps
      ? {}
      : { note: "Starting from first queued stop. Enable My location to start from you." }),
  };
}

export function buildLocalFallbackRoute(
  candidates: RouteCandidate[],
  origin: Position | null,
  note?: string,
): FieldRoute {
  const valid = candidates.filter((c) => isValidMassachusettsPosition(c.point));
  if (!valid.length) {
    throw new Error("No queued households with map coordinates.");
  }
  const hasGps = origin !== null && isValidMassachusettsPosition(origin);
  const remaining = [...valid];
  const ordered: RouteStop[] = [];
  let cursor: Position = hasGps ? origin : remaining[0]!.point;
  let totalDist = 0;

  while (remaining.length) {
    let bestIdx = 0;
    let bestDist = Infinity;
    let bestDue = false;
    for (let i = 0; i < remaining.length; i++) {
      const item = remaining[i]!;
      const due = item.record.followupDue;
      const d = ordered.length === 0 && !hasGps && i === 0 ? 0 : distanceMeters(cursor, item.point);
      if ((due && !bestDue) || (due === bestDue && d < bestDist)) {
        bestIdx = i;
        bestDist = d;
        bestDue = due;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    const legDist = ordered.length === 0 && !hasGps ? 0 : distanceMeters(cursor, picked!.point);
    const legDur = legDist / WALK_SPEED_MPS;
    totalDist += legDist;
    cursor = picked!.point;
    ordered.push({
      recordId: picked!.record.id,
      label: stopAddressLabel(picked!.record),
      point: picked!.point,
      followupDue: picked!.record.followupDue,
      distanceMeters: legDist,
      durationSeconds: legDur,
    });
  }

  const start = hasGps ? origin : ordered[0]!.point;
  const coordinates = hasGps
    ? [origin, ...ordered.map((s) => s.point)]
    : ordered.map((s) => s.point);
  return {
    mode: "fallback",
    origin: start,
    originIsGps: hasGps,
    coordinates,
    distanceMeters: totalDist,
    durationSeconds: totalDist / WALK_SPEED_MPS,
    stops: ordered,
    steps: [],
    note: note ?? "Estimated straight-line order (walking street directions unavailable).",
  };
}

// Keep the original route for camera fitting and instructions.
export function remainingRouteCoordinates(coordinates: Position[], position: Position | null) {
  if (!position || coordinates.length < 2) return coordinates;
  const longitudeScale = Math.cos((position[1] * Math.PI) / 180);
  let nearestDistance = Infinity;
  let nearestSegment = 0;
  let nearestPoint: Position = coordinates[0]!;
  for (let index = 0; index < coordinates.length - 1; index++) {
    const start = coordinates[index]!;
    const end = coordinates[index + 1]!;
    const x = (end[0] - start[0]) * longitudeScale;
    const y = end[1] - start[1];
    const lengthSquared = x * x + y * y;
    const fraction =
      lengthSquared === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((position[0] - start[0]) * longitudeScale * x + (position[1] - start[1]) * y) /
                lengthSquared,
            ),
          );
    const point: Position = [start[0] + fraction * (end[0] - start[0]), start[1] + fraction * y];
    const distance = distanceMeters(position, point);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestSegment = index;
      nearestPoint = point;
    }
  }
  // GPS drift or leaving the street should not erase unrelated route sections.
  if (nearestDistance > 40) return coordinates;
  return [nearestPoint, ...coordinates.slice(nearestSegment + 1)];
}

// Scale the provider's distance and walking time by the remaining path length.
// Keep the full geometry for overview and avoid more Directions API requests.
export function remainingWalk(route: FieldRoute, position: Position | null) {
  const remaining = remainingRouteCoordinates(route.coordinates, position);
  const length = (points: Position[]) =>
    points.reduce((sum, point, i) => (i ? sum + distanceMeters(points[i - 1]!, point) : sum), 0);
  const total = length(route.coordinates);
  const fraction = total ? Math.min(1, length(remaining) / total) : 1;
  return {
    distanceMeters: route.distanceMeters * fraction,
    durationSeconds: route.durationSeconds * fraction,
  };
}
