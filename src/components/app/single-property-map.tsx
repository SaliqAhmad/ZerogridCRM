import { MapUnavailable, ParcelMapCredits } from "./parcel-map-credits";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, LocateFixed, MapPin } from "lucide-react";
import type { Map as MapboxMap } from "mapbox-gl";
import { Button } from "@/components/ui/button";
import { parcelBounds, type ParcelFeature } from "@/lib/parcels";
import { mapboxToken, mapStyles } from "./property-explorer/map-styles";

const fit = { padding: 48, maxZoom: 19 };

// Fetch only local application assets on explicit map intent. No map instance,
// location, style or tile request before the user opens the preview.
function loadPreviewEngine() {
  return Promise.all([import("mapbox-gl"), import("mapbox-gl/dist/mapbox-gl.css")]);
}
function warmPreview() {
  if (mapboxToken) void loadPreviewEngine().catch(() => {});
}

function Preview({ parcel }: { parcel: ParcelFeature }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [satellite, setSatellite] = useState(true);
  const failed = status === "failed";
  useEffect(() => {
    const node = container.current;
    if (!node || !mapboxToken || failed) return;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    let timer: number;
    const fail = () => {
      if (!disposed) setStatus("failed");
    };
    const start = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(fail, 15000);
      setStatus("loading");
    };
    start();
    setSatellite(true);
    async function initialize() {
      const [{ default: gl }] = await loadPreviewEngine();
      if (disposed || !node) return;
      const instance = new gl.Map({
        accessToken: mapboxToken,
        container: node,
        style: mapStyles.satellite,
        bounds: parcelBounds(parcel),
        fitBoundsOptions: fit,
        attributionControl: false,
        dragRotate: false,
        touchPitch: false,
        scrollZoom: false,
      });
      map.current = instance;
      instance.addControl(
        new gl.AttributionControl({
          compact: true,
          customAttribution: "Parcel data © MassGIS, Commonwealth of Massachusetts EOTSS",
        }),
      );
      instance.addControl(new gl.NavigationControl({ showCompass: false }));
      instance.on("styledataloading", start);
      instance.on("error", ({ error }) => {
        const code = (error as Error & { status?: number }).status;
        if (code === 401 || code === 403) fail();
      });
      instance.on("style.load", () => {
        if (disposed) return;
        try {
          instance.addSource("home", {
            type: "geojson",
            data: { type: "Feature", properties: {}, geometry: parcel.geometry },
          });
          instance.addLayer({
            id: "home-fill",
            source: "home",
            type: "fill",
            paint: { "fill-color": "#c6f279", "fill-opacity": 0.32 },
          });
          for (const [id, color, width] of [
            ["border", "#0c2319", 6],
            ["outline", "#c6f279", 3],
          ] as const) {
            instance.addLayer({
              id,
              source: "home",
              type: "line",
              paint: { "line-color": color, "line-width": width },
            });
          }
          window.clearTimeout(timer);
          setStatus("ready");
        } catch {
          fail();
        }
      });
      observer = new ResizeObserver(() => instance.resize());
      observer.observe(node);
    }
    void initialize().catch(fail);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      observer?.disconnect();
      map.current?.remove();
      map.current = null;
    };
  }, [parcel, failed]);
  if (!mapboxToken || failed)
    return (
      <MapUnavailable
        retry={() => {
          setStatus("loading");
        }}
      />
    );
  return (
    <>
      <div ref={container} className="property-map-canvas h-full w-full" />
      {status === "loading" && (
        <span
          role="status"
          className="pointer-events-none absolute inset-0 m-auto size-6 animate-spin rounded-full border-2 border-primary border-t-transparent"
        >
          <span className="sr-only">Loading map…</span>
        </span>
      )}
      <div className="absolute top-2 left-2 flex gap-1">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 bg-card shadow-sm"
          disabled={status !== "ready"}
          onClick={() => {
            try {
              map.current?.setStyle(satellite ? mapStyles.streets : mapStyles.satellite, {
                diff: false,
                localFontFamily: undefined,
                localIdeographFontFamily: undefined,
              });
              setSatellite(!satellite);
            } catch {
              setStatus("failed");
            }
          }}
        >
          {satellite ? "Streets" : "Satellite"}
        </Button>
        <Button
          type="button"
          variant="outline"
          aria-label="Center on property"
          className="size-11 bg-card shadow-sm"
          disabled={status !== "ready"}
          onClick={() => map.current?.fitBounds(parcelBounds(parcel), { ...fit, duration: 0 })}
        >
          <LocateFixed />
        </Button>
      </div>
    </>
  );
}
export function SinglePropertyMap({ parcel }: { parcel: ParcelFeature }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        className="min-h-12 w-full justify-start rounded-xl bg-card px-4 shadow-none"
        type="button"
        aria-expanded={open}
        onPointerEnter={warmPreview}
        onPointerDown={warmPreview}
        onFocus={warmPreview}
        onClick={() => setOpen(!open)}
      >
        <MapPin aria-hidden className="size-4 text-muted-foreground" />
        {open ? "Hide map" : "View on map"}
        <ChevronDown
          aria-hidden
          className={open ? "ml-auto size-4 rotate-180" : "ml-auto size-4"}
        />
      </Button>
      {open && (
        <>
          <div
            className="relative h-72 overflow-hidden rounded-xl border"
            role="region"
            aria-label={`Map of ${parcel.properties.address}`}
          >
            <Preview key={parcel.properties.key} parcel={parcel} />
          </div>
          <ParcelMapCredits />
        </>
      )}
    </div>
  );
}
