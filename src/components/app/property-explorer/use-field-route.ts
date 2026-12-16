import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildDirectionsUrl,
  buildLocalFallbackRoute,
  buildOptimizationUrl,
  buildRouteCacheKey,
  isValidMassachusettsPosition,
  MAX_OPTIMIZATION_WAYPOINTS,
  MAX_SESSION_ROUTE_CALLS,
  parseDirectionsResponse,
  parseOptimizationResponse,
  selectOptimizationBatch,
  type FieldRoute,
  type RouteCandidate,
} from "@/lib/field-route";
import type { Position } from "@/lib/canvassing";

export function useFieldRoute(
  active: boolean,
  token: string,
  position: Position | null,
  stops: RouteCandidate[],
  destinations: RouteCandidate[] = stops,
) {
  const [route, setRoute] = useState<FieldRoute | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiCalls, setApiCalls] = useState(0);
  const cache = useRef(new Map<string, FieldRoute>());
  const inflight = useRef<AbortController | null>(null);

  const cancelInflight = useCallback(() => {
    inflight.current?.abort();
    inflight.current = null;
  }, []);

  const clear = useCallback(() => {
    cancelInflight();
    setPending(false);
    setError(null);
    setRoute(null);
  }, [cancelInflight]);

  useEffect(() => {
    if (!active) clear();
  }, [active, clear]);

  useEffect(() => () => cancelInflight(), [cancelInflight]);

  // Hide a route if a destination is reassigned, blocked, converted or declined.
  const activeRoute = useMemo(() => {
    if (!route) return null;
    const queued = new Set(destinations.map((s) => s.record.id));
    const remainingStops = route.stops.filter((s) => queued.has(s.recordId));
    if (!remainingStops.length) return null;
    if (remainingStops.length === route.stops.length) return route;
    // Geometry and walking instructions may still lead to a blocked door.
    return null;
  }, [route, destinations]);

  const walkToStop = useCallback(
    async (target: RouteCandidate) => {
      if (!isValidMassachusettsPosition(target.point)) {
        setError("Selected household has invalid map coordinates.");
        return;
      }
      if (!position || !isValidMassachusettsPosition(position)) {
        setError("Enable My location inside Massachusetts for walking directions.");
        return;
      }
      cancelInflight();
      setPending(false);
      const key = buildRouteCacheKey("directions", position, [target.record.id]);
      const cached = cache.current.get(key);
      if (cached) {
        setError(null);
        setRoute(cached);
        return;
      }

      const controller = new AbortController();
      inflight.current = controller;
      setPending(true);
      setError(null);

      try {
        let next: FieldRoute;
        if (!token || apiCalls >= MAX_SESSION_ROUTE_CALLS) {
          next = buildLocalFallbackRoute(
            [target],
            position,
            apiCalls >= MAX_SESSION_ROUTE_CALLS
              ? "Session Mapbox route limit reached; showing straight-line distance."
              : "Mapbox token unavailable; showing straight-line path.",
          );
        } else {
          const url = buildDirectionsUrl(position, target.point, token);
          const response = await fetch(url, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
          });
          setApiCalls((n) => n + 1);
          if (!response.ok) throw new Error(`Mapbox directions returned ${response.status}`);
          const payload = (await response.json()) as unknown;
          next = parseDirectionsResponse(payload, position, true, target);
        }
        cache.current.set(key, next);
        if (!controller.signal.aborted) setRoute(next);
      } catch (err) {
        if (controller.signal.aborted) return;
        const fallback = buildLocalFallbackRoute(
          [target],
          position,
          "Could not load street walking directions; showing straight-line distance.",
        );
        setRoute(fallback);
        setError(err instanceof Error ? err.message : "Walking directions unavailable.");
      } finally {
        if (inflight.current === controller) inflight.current = null;
        if (!controller.signal.aborted) setPending(false);
      }
    },
    [apiCalls, cancelInflight, position, token],
  );

  const optimizeRoute = useCallback(async () => {
    const hasGps = position !== null && isValidMassachusettsPosition(position);
    const maxStops = hasGps ? MAX_OPTIMIZATION_WAYPOINTS - 1 : MAX_OPTIMIZATION_WAYPOINTS;
    const batch = selectOptimizationBatch(stops, maxStops);
    if (!batch.length) {
      setError("No unvisited households with map coordinates to route.");
      return;
    }
    if (batch.length === 1 && hasGps) {
      await walkToStop(batch[0]!);
      return;
    }
    if (batch.length < 2 && !hasGps) {
      setError("Need at least 2 queued stops or My location enabled to build a route.");
      return;
    }

    cancelInflight();
    setPending(false);
    const origin = hasGps ? position : batch[0]!.point;
    const key = buildRouteCacheKey(
      "optimized",
      hasGps ? position : null,
      batch.map((c) => c.record.id),
    );
    const cached = cache.current.get(key);
    if (cached) {
      setError(null);
      setRoute(cached);
      return;
    }

    const controller = new AbortController();
    inflight.current = controller;
    setPending(true);
    setError(null);

    try {
      let next: FieldRoute;
      if (!token || apiCalls >= MAX_SESSION_ROUTE_CALLS) {
        next = buildLocalFallbackRoute(
          batch,
          hasGps ? position : null,
          apiCalls >= MAX_SESSION_ROUTE_CALLS
            ? "Session Mapbox route limit reached; showing straight-line order."
            : "Mapbox token unavailable; showing straight-line order.",
        );
      } else {
        const coords = hasGps
          ? [position, ...batch.map((c) => c.point)]
          : batch.map((c) => c.point);
        const url = buildOptimizationUrl(coords, token);
        const response = await fetch(url, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        setApiCalls((n) => n + 1);
        if (!response.ok) throw new Error(`Mapbox optimization returned ${response.status}`);
        const payload = (await response.json()) as unknown;
        next = parseOptimizationResponse(payload, origin, hasGps, batch);
      }
      cache.current.set(key, next);
      if (!controller.signal.aborted) setRoute(next);
    } catch (err) {
      if (controller.signal.aborted) return;
      const fallback = buildLocalFallbackRoute(
        batch,
        hasGps ? position : null,
        "Street route optimization unavailable; showing estimated nearest order.",
      );
      setRoute(fallback);
      setError(err instanceof Error ? err.message : "Could not optimize walking route.");
    } finally {
      if (inflight.current === controller) inflight.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }, [apiCalls, cancelInflight, position, stops, token, walkToStop]);

  return {
    data: activeRoute,
    pending,
    error,
    apiCalls,
    walkToStop,
    optimizeRoute,
    clear,
  };
}
