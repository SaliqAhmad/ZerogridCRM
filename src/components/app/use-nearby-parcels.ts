import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { queryParcels } from "@/lib/parcels.functions";
import type { MapBounds } from "@/lib/parcel-map-view";
import { boundsSchema } from "@/lib/parcels";
import { nearbyParcelOptions } from "./property-explorer/startup";

export function useNearbyParcels(
  orgId: string,
  townId: number | null,
  viewport: MapBounds | null,
  townBounds: MapBounds | null,
  initialBounds: MapBounds | null,
) {
  const read = useServerFn(queryParcels);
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
  const query = useQuery({
    ...nearbyParcelOptions(read, orgId, townId, bounds),
    enabled: Boolean(viewport && bounds),
    placeholderData: (previous, query) =>
      query?.queryKey[1] === orgId && query.queryKey[2] === townId ? previous : undefined,
  });
  return { query, bounds };
}
