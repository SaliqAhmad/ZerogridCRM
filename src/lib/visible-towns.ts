import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { mapBoundsCenter, mapGeometryBounds, type MapBounds } from "./parcel-map-view";
import type { MunicipalityFeature } from "./parcels";

export function indexTowns(towns: MunicipalityFeature[]) {
  return towns.map((town) => ({
    town,
    id: town.properties.id,
    bounds: mapGeometryBounds(town.geometry),
  }));
}

export function clipArea(a: MapBounds, b: MapBounds): MapBounds | null {
  const w = Math.max(a[0], b[0]),
    s = Math.max(a[1], b[1]);
  const e = Math.min(a[2], b[2]),
    n = Math.min(a[3], b[3]);
  return w < e && s < n ? [w, s, e, n] : null;
}

// A viewport can straddle a border without containing a single polygon vertex.
function crosses(town: MunicipalityFeature, [w, s, e, n]: MapBounds) {
  const g = town.geometry;
  const polygons = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  return polygons.some((polygon) =>
    polygon.some((ring) => {
      for (let i = 1; i < ring.length; i++) {
        const x = ring[i - 1]![0]!,
          y = ring[i - 1]![1]!,
          u = ring[i]![0]!,
          v = ring[i]![1]!;
        if (Math.max(x, u) < w || Math.min(x, u) > e || Math.max(y, v) < s || Math.min(y, v) > n)
          continue;
        if (x === u || y === v) return true;
        const left = (w - x) / (u - x),
          right = (e - x) / (u - x),
          bottom = (s - y) / (v - y),
          top = (n - y) / (v - y);
        if (
          Math.max(0, Math.min(left, right), Math.min(bottom, top)) <=
          Math.min(1, Math.max(left, right), Math.max(bottom, top))
        )
          return true;
      }
      return false;
    }),
  );
}

// A null viewport disables neighboring towns and the statewide grid. The selected
// municipality still receives its own viewport, overview and status queries.
export function townSearchCoverage(bounds: MapBounds | null, lockedTownId: number | null) {
  return lockedTownId === null ? bounds : null;
}

export function withinTown(town: MunicipalityFeature, bounds: MapBounds) {
  return booleanPointInPolygon(mapBoundsCenter(bounds), town) && !crosses(town, bounds);
}

export function visibleTowns(index: ReturnType<typeof indexTowns>, bounds: MapBounds) {
  const center = mapBoundsCenter(bounds);
  return index
    .flatMap((item) => {
      const area = clipArea(bounds, item.bounds);
      if (!area) return [];
      const primary = booleanPointInPolygon(center, item.town);
      if (!primary && !crosses(item.town, bounds)) return [];
      const [x, y] = mapBoundsCenter(item.bounds);
      return [
        {
          ...item,
          area,
          containsCenter: primary,
          distance: primary ? -1 : Math.hypot((x - center[0]) * 0.74, y - center[1]),
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance || a.id - b.id);
}

// Keep secondary reads behind the primary viewport. Drop queued work on pan.
export function backgroundQueue(limit = 2) {
  let running = 0;
  const waiting = new Set<() => void>();
  return <T>(signal: AbortSignal, read: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      const cancel = () => {
        waiting.delete(start);
        reject(signal.reason);
      };
      function start() {
        waiting.delete(start);
        signal.removeEventListener("abort", cancel);
        running++;
        Promise.resolve()
          .then(() => {
            signal.throwIfAborted();
            return read();
          })
          .then(resolve, reject)
          .finally(() => {
            running--;
            waiting.values().next().value?.();
          });
      }
      if (signal.aborted) cancel();
      else if (running < limit) start();
      else {
        waiting.add(start);
        signal.addEventListener("abort", cancel, { once: true });
      }
    });
}
