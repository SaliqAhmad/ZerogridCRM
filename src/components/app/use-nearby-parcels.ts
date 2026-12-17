import { preloadBounds } from "@/lib/parcel-cells";
import { parcelCache } from "./property-explorer/parcel-cache";
import { useEffect, useRef, useState } from "react";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getNearbyParcels } from "@/lib/parcels.functions";
import type { MapBounds } from "@/lib/parcel-map-view";
import { boundsSchema } from "@/lib/parcels";
import { nearbyParcelOptions, outlineKey } from "./property-explorer/startup";

export function useNearbyParcels(
  orgId: string,
  userId: string,
  townId: number | null,
  viewport: MapBounds | null,
  townBounds: MapBounds | null,
  initialBounds: MapBounds | null,
) {
  const read = useServerFn(getNearbyParcels);
  const [area, setArea] = useState<{ townId: number; bounds: MapBounds } | null>(null);
  useEffect(() => {
    if (!viewport || !townId || !townBounds) return;
    const [west, south, east, north] = viewport;
    setArea((previous) => {
      const bounds = previous?.townId === townId ? previous.bounds : initialBounds;
      if (bounds) {
        const [w, s, e, n] = bounds;
        if (
          west >= w &&
          east <= e &&
          south >= s &&
          north <= n &&
          e - w <= Math.max(4 * (east - west), 0.007) &&
          n - s <= Math.max(4 * (north - south), 0.007)
        )
          return previous?.townId === townId ? previous : { townId, bounds };
      }
      const cell = 0.001;
      const pad = (span: number) => Math.max(cell, span * 0.3);
      const x = pad(east - west);
      const y = pad(north - south);
      const expanded = boundsSchema.safeParse([
        Math.max(townBounds[0], Math.floor((west - x) / cell) * cell),
        Math.max(townBounds[1], Math.floor((south - y) / cell) * cell),
        Math.min(townBounds[2], Math.ceil((east + x) / cell) * cell),
        Math.min(townBounds[3], Math.ceil((north + y) / cell) * cell),
      ]);
      return { townId, bounds: expanded.success ? expanded.data : viewport };
    });
  }, [townId, townBounds, viewport, initialBounds]);

  const bounds = area?.townId === townId ? area.bounds : initialBounds;
  const client = useQueryClient();
  const outlines = useQuery<import("@/lib/parcel-vector").OutlineTile[]>({
    queryKey: outlineKey(orgId, userId, townId, bounds),
    // Outline data arrives with the viewport request and is written into this cache.
    queryFn: skipToken,
    gcTime: 30000,
  });
  const query = useQuery({
    ...nearbyParcelOptions(read, orgId, townId, bounds, userId, client),
    enabled: Boolean(viewport && bounds),
    placeholderData: (previous, query) =>
      query?.queryKey[1] === orgId && query.queryKey[2] === townId && query.queryKey[4] === userId
        ? previous
        : undefined,
  });
  const previous = useRef<{ townId: number; bounds: MapBounds } | null>(null);
  const ready =
    !!query.data?.snapshotVersion &&
    !query.isPlaceholderData &&
    !query.isFetching &&
    !query.isError &&
    !!viewport;
  useEffect(() => {
    if (!ready || !townId || !townBounds || !bounds) return;
    const last = previous.current;
    previous.current = { townId, bounds };
    if (last?.townId !== townId) return;
    const strip = preloadBounds(last.bounds, bounds, townBounds);
    if (!strip) return;
    const controller = new AbortController();
    let idle: number | undefined;
    const warm = () => {
      const connection = (
        navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
      ).connection;
      if (
        document.hidden ||
        !navigator.onLine ||
        connection?.saveData ||
        connection?.effectiveType?.includes("2g")
      )
        return;
      void parcelCache
        .load({ orgId, userId, townId }, strip, read, controller.signal, true)
        .catch(() => {});
    };
    const timer = window.setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(warm, { timeout: 1500 });
      else warm();
    }, 600);
    return () => {
      clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      controller.abort();
    };
  }, [ready, orgId, userId, townId, bounds, townBounds, read]);
  return {
    query,
    bounds,
    outlines:
      query.isFetching && !query.data && outlines.dataUpdatedAt > Date.now() - 15000
        ? outlines.data
        : undefined,
  };
}
