import type { GeoJSONSource, Map as PropertyMap } from "mapbox-gl";
import type { FeatureCollection } from "geojson";

// Keep the old footprints at full opacity. Geometry is sent to the worker once,
// and only new arrivals get a short, non-blocking feature-state transition.
export function createPropertyReveal() {
  const previous = new Map<string, Set<string>>();
  const running = new Map<string, () => void>();

  function update(map: PropertyMap, source: string, data: FeatureCollection) {
    const target = map.getSource<GeoJSONSource>(source);
    if (!target) return;
    const prior = previous.get(source);
    const ids = new Set<string>();
    const added: string[] = [];
    for (const feature of data.features) {
      const id = feature.properties?.["footprint"];
      if (typeof id !== "string" || ids.has(id)) continue;
      ids.add(id);
      if (!prior?.has(id)) added.push(id);
    }
    previous.set(source, ids);
    running.get(source)?.();
    target.setData(data);

    // Avoid per-frame work during camera gestures and large regional updates.
    if (
      !added.length ||
      added.length > 256 ||
      map.isMoving() ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;

    const start = performance.now();
    let frame = 0;
    function finish() {
      cancelAnimationFrame(frame);
      running.delete(source);
      if (map.getSource(source) !== target) return;
      for (const id of added) map.removeFeatureState({ source, id }, "arrival");
    }
    function tick(now: number) {
      const t = Math.max(0, (now - start) / 180);
      if (t >= 1 || map.isMoving() || map.getSource(source) !== target) return finish();
      const arrival = 1 - 0.65 * (1 - t) ** 2;
      for (const id of added) map.setFeatureState({ source, id }, { arrival });
      frame = requestAnimationFrame(tick);
    }
    running.set(source, finish);
    tick(start);
  }

  return {
    update,
    dispose() {
      for (const stop of running.values()) stop();
      previous.clear();
    },
  };
}
