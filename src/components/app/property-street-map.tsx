import { useLayoutEffect, useRef, useState } from "react";
import { Map as StreetMap, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { Button } from "@/components/ui/button";
import {
  MASSACHUSETTS_BOUNDS,
  unproject,
  type MapBounds,
  type MapSize,
  type MapView,
} from "@/lib/parcel-map-view";

const streetStyle = "https://tiles.openfreemap.org/styles/liberty";
const propertyLayers = new Set([
  "building",
  "housenumber",
  "landcover",
  "landuse",
  "park",
  "transportation",
  "transportation_name",
  "water",
  "waterway",
]);

export default function PropertyStreetMap({
  view,
  size,
  onReady,
  bounds,
}: {
  view: MapView;
  size: MapSize;
  onReady: (ready: boolean) => void;
  bounds: MapBounds | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<StreetMap | null>(null);
  const camera = useRef(view);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);

  useLayoutEffect(() => {
    camera.current = view;
  }, [view]);

  useLayoutEffect(() => {
    if (!container.current) return;
    setWorkerUrl(workerUrl);
    let basemap: StreetMap;
    try {
      basemap = new StreetMap({
        container: container.current,
        center: unproject(...camera.current.center),
        zoom: camera.current.zoom,
        interactive: false,
        attributionControl: false,
        renderWorldCopies: false,
        trackResize: false,
        fadeDuration: 0,
      });
    } catch {
      setFailed(true);
      onReady(false);
      return;
    }
    map.current = basemap;
    basemap.getCanvas().tabIndex = -1;
    const unavailable = () => {
      setFailed(true);
      onReady(false);
    };
    const timeout = window.setTimeout(unavailable, 4_000);
    basemap.on("webglcontextlost", unavailable);
    basemap.on("error", () => {
      if (!basemap.isStyleLoaded()) unavailable();
    });
    basemap.on("idle", () => {
      const surface = basemap.getCanvas();
      if (
        surface.clientWidth < 2 ||
        surface.clientHeight < 2 ||
        !basemap.queryRenderedFeatures().length
      ) {
        unavailable();
        return;
      }
      window.clearTimeout(timeout);
      setFailed(false);
      onReady(true);
    });
    basemap.setStyle(streetStyle, {
      transformStyle: (_previous, style) => ({
        ...style,
        sources: Object.fromEntries(
          Object.entries(style.sources).map(([name, source]) => [
            name,
            source.type === "vector"
              ? { ...source, bounds: bounds ?? MASSACHUSETTS_BOUNDS }
              : source,
          ]),
        ),
        layers: style.layers.filter(
          (layer) =>
            layer.type === "background" ||
            ("source-layer" in layer && propertyLayers.has(layer["source-layer"] ?? "")),
        ),
      }),
    });
    return () => {
      window.clearTimeout(timeout);
      map.current = null;
      basemap.remove();
    };
  }, [onReady, retry, bounds]);

  useLayoutEffect(() => {
    map.current?.resize();
  }, [size]);

  useLayoutEffect(() => {
    map.current?.jumpTo({ center: unproject(...view.center), zoom: view.zoom });
  }, [view]);

  return (
    <>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {/* MapLibre applies position: relative to its container. The wrapper owns the positioning. */}
        <div ref={container} style={{ width: "100%", height: "100%" }} />
      </div>
      {failed && (
        <div className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-5rem)] flex-wrap items-center gap-2 rounded-md border bg-card px-3 py-1 text-xs shadow-sm">
          <span role="status">OpenStreetMap unavailable.</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setFailed(false);
              onReady(false);
              setRetry((attempt) => attempt + 1);
            }}
          >
            Retry streets
          </Button>
        </div>
      )}
    </>
  );
}
