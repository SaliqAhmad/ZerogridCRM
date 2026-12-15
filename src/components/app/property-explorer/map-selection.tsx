import { useEffect, useState } from "react";
import type mapboxgl from "mapbox-gl";
import type { ParcelFeature } from "@/lib/parcels";
import { isInsideLasso } from "@/lib/map-lasso";

type Point = [number, number];
export function MapSelection({
  map,
  features,
  lasso,
  onSelect,
  onFinish,
  onBoundary,
}: {
  onBoundary?: ((points: Point[]) => void) | undefined;
  map: mapboxgl.Map;
  features: ParcelFeature[];
  selected: string[];
  lasso: boolean;
  onSelect: (features: ParcelFeature[], toggle: boolean) => void;
  onFinish: () => void;
}) {
  const [, redraw] = useState(0);
  const [path, setPath] = useState<Point[]>([]);
  useEffect(() => {
    const refresh = () => redraw((n) => n + 1);
    map.on("move", refresh);
    map.on("resize", refresh);
    return () => {
      map.off("move", refresh);
      map.off("resize", refresh);
    };
  }, [map]);
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPath([]);
        onFinish();
      }
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [onFinish]);
  const layers = ["property-filtered-marker-circles", "property-outreach-dots"].filter((id) =>
    Boolean(map.getLayer(id)),
  );
  const markers = !onBoundary && layers.length ? map.queryRenderedFeatures({ layers }) : [];
  const points = markers.flatMap((marker) => {
    if (marker.geometry.type !== "Point") return [];
    const feature = features.find(
      (feature) => feature.properties.footprint === marker.properties?.["footprint"],
    );
    if (!feature) return [];
    const point = map.project(marker.geometry.coordinates as [number, number]);
    return [{ feature, point: [point.x, point.y] as Point }];
  });
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {lasso && (
        <svg
          className="pointer-events-auto absolute inset-0 size-full touch-none cursor-crosshair"
          aria-label={
            onBoundary
              ? "Draw a territory boundary"
              : "Draw around household markers to select them"
          }
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            const r = event.currentTarget.getBoundingClientRect();
            setPath([[event.clientX - r.left, event.clientY - r.top]]);
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const r = event.currentTarget.getBoundingClientRect();
            setPath((p) => [...p, [event.clientX - r.left, event.clientY - r.top]]);
          }}
          onPointerCancel={() => {
            setPath([]);
            onFinish();
          }}
          onPointerUp={(event) => {
            event.currentTarget.releasePointerCapture(event.pointerId);
            if (onBoundary) {
              const spaced: Point[] = [];
              for (const point of path) {
                const last = spaced.at(-1);
                if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) >= 6)
                  spaced.push(point);
              }
              const first = spaced[0],
                last = spaced.at(-1);
              if (first && last && Math.hypot(first[0] - last[0], first[1] - last[1]) < 8)
                spaced.pop();
              const stride = Math.ceil(spaced.length / 160);
              onBoundary(
                spaced.filter((_, i) => i % stride === 0).map((p) => map.unproject(p).toArray()),
              );
              setPath([]);
              return;
            }
            if (path.length > 2) {
              onSelect(
                points
                  .filter(({ point }) => isInsideLasso(point, path))
                  .map(({ feature }) => feature),
                false,
              );
            }
            setPath([]);
            onFinish();
          }}
        >
          <polygon
            points={path.map((p) => p.join(",")).join(" ")}
            fill="rgba(190,242,100,0.25)"
            stroke="#365314"
            strokeWidth="2"
          />
        </svg>
      )}
    </div>
  );
}
