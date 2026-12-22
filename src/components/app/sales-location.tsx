import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useServerFn } from "@tanstack/react-start";
import { shareSalesLocation } from "@/lib/live-location.functions";
import { isValidMassachusettsPosition, type MapRoute } from "@/lib/field-route";
import type { Position } from "@/lib/canvassing";
import { MapPin, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";

type LocationState = {
  permitted: boolean;
  point: Position | null;
  notice: string;
  request: () => void;
  setRoute: (route: MapRoute | null) => void;
};
const Context = createContext<LocationState | null>(null);
// eslint-disable-next-line react-refresh/only-export-components
export const useSalesLocation = () => useContext(Context);

export function SalesLocation({ orgId, children }: { orgId: string; children: ReactNode }) {
  const send = useServerFn(shareSalesLocation);
  const [permitted, setPermitted] = useState(false);
  const [point, setPoint] = useState<Position | null>(null);
  const [notice, setNotice] = useState(
    "Allow location to use the Sales map. Your location and destination are shared with workspace admins while CRM is open.",
  );
  const [prompt, setPrompt] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [running, setRunning] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const promptHeading = useRef<HTMLHeadingElement>(null);
  const route = useRef<MapRoute | null>(null);
  const setRoute = useCallback((next: MapRoute | null) => {
    route.current = next;
  }, []);
  const request = useCallback(() => {
    setPrompt(false);
    setNotice("Finding your location…");
    setRunning(true);
    setAttempt((n) => n + 1);
  }, []);
  useEffect(() => {
    let disposed = false;
    let permission: PermissionStatus | undefined;
    function update(state: PermissionState) {
      if (disposed) return;
      setBlocked(state === "denied");
      setPermitted(state === "granted");
      setRunning(state === "granted");
      setPrompt(state !== "granted");
      if (state !== "granted") setPoint(null);
      if (state === "denied") {
        setNotice(
          "Location is blocked. Allow location for this site in browser settings, then retry.",
        );
      }
    }
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((result) => {
        if (disposed) return;
        permission = result;
        update(result.state);
        result.onchange = () => update(result.state);
      })
      .catch(() => {
        if (!disposed) setPrompt(true);
      });
    if (!navigator.permissions) setPrompt(true);
    return () => {
      disposed = true;
      if (permission) permission.onchange = null;
    };
  }, []);
  useEffect(() => {
    if (!running) return;
    const sessionId = crypto.randomUUID();
    let stopped = false;
    let busy = false;
    let pending = Promise.resolve();
    const base = { orgId, sessionId, simulated: false };
    async function publish() {
      if (stopped || busy || document.hidden) return;
      busy = true;
      let hasFix = false;
      try {
        const fix = await new Promise<GeolocationPosition>((resolve, reject) => {
          if (!navigator.geolocation) return reject(new Error("Location services unavailable."));
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            maximumAge: 5000,
            timeout: 15000,
          });
        });
        if (stopped || document.hidden) return;
        if (Date.now() - fix.timestamp > 30000) throw new Error("Location fix expired.");
        setBlocked(false);
        setPermitted(true);
        const location: Position = [fix.coords.longitude, fix.coords.latitude];
        if (!isValidMassachusettsPosition(location)) {
          setPoint(null);
          setNotice(
            "Your device is outside Massachusetts. The Sales map covers Massachusetts households.",
          );
          await send({
            data: { ...base, position: null },
            signal: AbortSignal.timeout(10000),
          }).catch(() => {});
          return;
        }
        hasFix = true;
        setPoint((last) =>
          last && last[0] === location[0] && last[1] === location[1] ? last : location,
        );
        const planned = route.current;
        const result = await send({
          data: {
            ...base,
            position: location,
            route:
              planned && planned.coordinates.length <= 5000
                ? {
                    mode: planned.mode,
                    coordinates: planned.coordinates,
                    stops: planned.stops.map(({ point, followupDue, label }) => ({
                      point,
                      followupDue,
                      label,
                    })),
                  }
                : null,
          },
          signal: AbortSignal.timeout(10000),
        });
        if (!stopped)
          setNotice(
            result.unavailable
              ? "Location sharing is unavailable."
              : result.routeUnavailable && planned
                ? "Sharing location. Route sharing is unavailable."
                : "Location shared with admins",
          );
      } catch (error) {
        if (stopped) return;
        if (hasFix) {
          setNotice("Location sharing failed. Retrying automatically…");
          return;
        }
        setPoint(null);
        const denied = (error as GeolocationPositionError).code === 1;
        if (denied) {
          setBlocked(true);
          setPermitted(false);
          setRunning(false);
        }
        setNotice(
          denied
            ? "Location is blocked. Allow location for this site in browser settings, then retry."
            : "Location unavailable. Check device location services and retry.",
        );
        await send({ data: { ...base, position: null }, signal: AbortSignal.timeout(10000) }).catch(
          () => {},
        );
      } finally {
        busy = false;
      }
    }
    const refresh = () => {
      if (busy || stopped || document.hidden) return;
      pending = publish();
    };
    refresh();
    const timer = window.setInterval(refresh, 3000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      void pending
        .then(() => send({ data: { ...base, position: null }, signal: AbortSignal.timeout(10000) }))
        .catch(() => {});
    };
  }, [running, attempt, orgId, send]);
  return (
    <Context.Provider value={{ permitted, point, notice, request, setRoute }}>
      {children}
      <Dialog open={prompt} onOpenChange={setPrompt}>
        <DialogContent
          className="max-sm:gap-3 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]"
          onOpenAutoFocus={(event) => {
            if (window.matchMedia("(max-width: 639px)").matches && promptHeading.current) {
              event.preventDefault();
              promptHeading.current.focus();
            }
          }}
        >
          <div className="contents max-sm:flex max-sm:items-center max-sm:gap-3 max-sm:pr-11">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground sm:hidden">
              <MapPin className="size-5" aria-hidden="true" />
            </span>
            <DialogTitle
              ref={promptHeading}
              tabIndex={-1}
              className="max-sm:text-lg max-sm:leading-snug max-sm:outline-none"
            >
              <span className="sm:hidden">
                {blocked ? "Location is blocked" : "Enable Sales map"}
              </span>
              <span className="max-sm:hidden">Enable Sales location</span>
            </DialogTitle>
          </div>
          <DialogDescription>
            <span className="sm:hidden">
              {blocked
                ? "Allow location for this site in your browser settings, then tap Retry location."
                : "See your assigned households and get directions."}
            </span>
            <span className="max-sm:hidden">
              Allow location to open your assigned-household map. CRM automatically shares your
              location and destination with Admin and Super Admin while the app is open. Phone
              browsers may pause tracking when locked or closed.
            </span>
          </DialogDescription>
          <div className="flex items-start gap-2.5 rounded-xl border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground sm:hidden">
            <Shield className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              <strong className="font-semibold text-foreground">Who can see it?</strong> Workspace
              admins can see your live location and active route while the CRM is visible.
            </p>
          </div>
          {blocked && (
            <p role="alert" className="text-sm text-destructive max-sm:hidden">
              {notice}
            </p>
          )}
          <div className="contents max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-2">
            <Button onClick={request} className="max-sm:min-h-11">
              {blocked ? "Retry location" : "Allow location"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setPrompt(false)}
              className="min-h-11 px-4 sm:hidden"
            >
              Not now
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Context.Provider>
  );
}

export function SalesMapGate({
  children,
  navigation,
}: {
  children: ReactNode;
  navigation?: ReactNode;
}) {
  const location = useSalesLocation();
  if (!location || location.permitted) return children;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {navigation}
      <section className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <h2 className="text-lg font-semibold">Location required for the Sales map</h2>
        <p role="status" className="max-w-md text-sm text-muted-foreground">
          {location.notice}
        </p>
        <Button onClick={location.request}>Enable location</Button>
      </section>
    </div>
  );
}
