import { afterEach, expect, it, vi } from "vitest";
import type { Map as PropertyMap } from "mapbox-gl";
import type { FeatureCollection } from "geojson";
import { createPropertyReveal } from "./property-reveal";

function setup(reduced = false) {
  const source = { setData: vi.fn() };
  const map = {
    getSource: () => source,
    isMoving: () => false,
    setFeatureState: vi.fn(),
    removeFeatureState: vi.fn(),
  };
  vi.stubGlobal("window", { matchMedia: () => ({ matches: reduced }) });
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn(() => 1),
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const reveal = createPropertyReveal();
  function show(...ids: string[]) {
    const data: FeatureCollection = {
      type: "FeatureCollection",
      features: ids.map((footprint) => ({
        type: "Feature",
        properties: { footprint },
        geometry: { type: "Point", coordinates: [0, 0] },
      })),
    };
    reveal.update(map as unknown as PropertyMap, "homes", data);
    return data;
  }
  return { show, map, source, reveal };
}

afterEach(() => vi.unstubAllGlobals());

it("reveals only new footprints and cleans up on map removal", () => {
  const { map, show, reveal, source } = setup();
  show("a");
  show("a", "b", "b");
  expect(map.setFeatureState.mock.calls.map(([target]) => target.id)).toEqual(["b"]);
  expect(source.setData).toHaveBeenCalledTimes(2);
  reveal.dispose();
  expect(map.removeFeatureState).toHaveBeenCalledTimes(1);
});

it("keeps geometry immediate for reduced motion and large batches", () => {
  const reduced = setup(true);
  reduced.show("a");
  reduced.show("a", "b");
  expect(reduced.source.setData).toHaveBeenCalledTimes(2);
  expect(reduced.map.setFeatureState).not.toHaveBeenCalled();
  const large = setup();
  large.show("first");
  large.show(...Array.from({ length: 500 }, (_, i) => String(i)));
  expect(large.map.setFeatureState).not.toHaveBeenCalled();
});

it("skips duplicate uploads and draws the initial batch without per-frame work", () => {
  const { show, map, source, reveal } = setup();
  show();
  show();
  const data = show("a", "b");
  reveal.update(map as unknown as PropertyMap, "homes", data);
  expect(source.setData).toHaveBeenCalledTimes(2);
  expect(map.setFeatureState).not.toHaveBeenCalled();
  const replacement = { setData: vi.fn() };
  map.getSource = () => replacement;
  reveal.update(map as unknown as PropertyMap, "homes", data);
  expect(replacement.setData).toHaveBeenCalledOnce();
  show();
  expect(replacement.setData).toHaveBeenCalledTimes(2);
});
