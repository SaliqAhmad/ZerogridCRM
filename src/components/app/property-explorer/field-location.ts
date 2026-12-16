import { MASSACHUSETTS_BOUNDS } from "@/lib/parcel-map-view";
import { isMapPointInBounds } from "@/lib/town-map-overview";
import { distanceMeters, type Position } from "@/lib/canvassing";

export type LocationFailure = "outside" | "unavailable" | "denied" | "timeout";

export function watchFieldLocation(
  location: Pick<Geolocation, "watchPosition" | "clearWatch">,
  mode: "locate" | "follow",
  onPosition: (point: Position) => void,
  onFailure: (reason: LocationFailure) => void,
) {
  let stopped = false;
  let last: Position | null = null;
  let id: number | undefined;
  function stop() {
    stopped = true;
    if (id !== undefined) location.clearWatch(id);
    id = undefined;
  }
  function fail(reason: LocationFailure) {
    if (stopped) return;
    stop();
    onFailure(reason);
  }
  try {
    id = location.watchPosition(
      ({ coords }) => {
        if (stopped) return;
        const point: Position = [coords.longitude, coords.latitude];
        if (!point.every(Number.isFinite)) return fail("unavailable");
        // Mapbox clamps distant fixes to the map edge, which can be open ocean.
        if (!isMapPointInBounds(point, MASSACHUSETTS_BOUNDS)) return fail("outside");
        if (last && distanceMeters(last, point) < 3) return;
        last = point;
        if (mode === "locate") stop();
        onPosition(point);
      },
      (error) => fail(error.code === 1 ? "denied" : error.code === 3 ? "timeout" : "unavailable"),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 },
    );
    if (stopped) stop();
  } catch {
    fail("unavailable");
  }
  return stop;
}
