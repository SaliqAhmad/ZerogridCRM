import { Button } from "@/components/ui/button";
import { mapboxToken } from "./property-explorer/map-styles";
export function ParcelMapCredits() {
  return (
    <p className="max-w-xs space-y-1 border-t px-2.5 py-2 text-xs text-muted-foreground">
      <span className="block">
        MassGIS and municipal assessor data · Approximate parcel boundaries
      </span>
    </p>
  );
}

export function MapUnavailable({ retry }: { retry: () => void }) {
  return (
    <div
      className="grid h-full place-content-center justify-items-center gap-3 bg-muted p-4 text-center text-sm"
      role="status"
    >
      <p>
        {mapboxToken
          ? "Mapbox couldn’t load. Check your connection or try a browser with WebGL enabled."
          : "Mapbox isn’t configured. Contact your workspace administrator."}
      </p>
      {mapboxToken && (
        <Button type="button" variant="outline" onClick={retry}>
          Retry map
        </Button>
      )}
    </div>
  );
}
