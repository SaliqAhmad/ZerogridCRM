import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { queryParcels } from "@/lib/parcels.functions";
import type { MapBounds } from "@/lib/parcel-map-view";
import { boundsSchema } from "@/lib/parcels";

export function useNearbyParcels(
  orgId: string,
  townId: number | null,
  viewport: MapBounds | null,
  townBounds: MapBounds | null,
) {
  const read = useServerFn(queryParcels);
  const [area, setArea] = useState<{ townId: number; bounds: MapBounds } | null>(null);
  useEffect(() => {
    if (!viewport || !townId || !townBounds) return;
    const [west, south, east, north] = viewport;
    const timer = window.setTimeout(() => {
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
      setArea((previous) => {
        const bounds = previous?.bounds;
        if (previous?.townId === townId && bounds) {
          const [w, s, e, n] = bounds;
          if (
            west >= w &&
            east <= e &&
            south >= s &&
            north <= n &&
            e - w <= Math.max(4 * (east - west), 0.007) &&
            n - s <= Math.max(4 * (north - south), 0.007)
          )
            return previous;
        }
        return { townId, bounds: expanded.success ? expanded.data : viewport };
      });
    }, 140);
    return () => window.clearTimeout(timer);
  }, [townId, townBounds, viewport]);

  const bounds = townId !== null && area?.townId === townId ? area.bounds : null;
  return useQuery({
    queryKey: ["property-nearby-parcels", orgId, townId, bounds],
    enabled: Boolean(viewport && bounds),
    queryFn: ({ signal }) =>
      read({
        data: {
          orgId,
          townId: townId!,
          fullAssessments: true,
          query: { mode: "viewport", bounds: bounds!, category: "all" },
        },
        signal,
      }),
    placeholderData: (previous, query) =>
      query?.queryKey[1] === orgId && query.queryKey[2] === townId ? previous : undefined,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
