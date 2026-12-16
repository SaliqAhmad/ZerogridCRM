import { useSalesLocation } from "../sales-location";
import { useVisitSync } from "../use-visit-sync";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { watchFieldLocation, type LocationFailure } from "./field-location";
import { useFieldRoute } from "./use-field-route";
import { mapboxToken } from "./startup";
import { getFieldSummary } from "@/lib/canvassing.functions";
import {
  householdDestinations,
  fieldQueue,
  type FieldRecord,
  type Position,
} from "@/lib/canvassing";
import { parcelBounds, type ParcelFeature } from "@/lib/parcels";
import { mapBoundsCenter } from "@/lib/parcel-map-view";
export function useField(
  orgId: string,
  userId: string,
  enabled: boolean,
  records?: FieldRecord[],
  parcels?: ParcelFeature[],
) {
  const sharedLocation = useSalesLocation();
  const read = useServerFn(getFieldSummary);
  const [cameraMode, setCameraMode] = useState<"follow" | "route" | "free">("follow");
  const [cameraRequest, setCameraRequest] = useState(0);
  const [panelOpen, setPanelOpen] = useState(true);
  const [active, setActive] = useState(false);
  const [destination, setDestination] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [gps, updateGps] = useState<"off" | "locate" | "follow">("off");
  const [locationNotice, setLocationNotice] = useState("");
  const [localPosition, setPosition] = useState<Position | null>(null);
  const position = sharedLocation ? sharedLocation.point : localPosition;
  function setGps(mode: "off" | "locate" | "follow") {
    if (mode !== "off") {
      setCameraMode("follow");
      setCameraRequest((n) => n + 1);
      setLocationNotice(sharedLocation ? "" : "Finding your location…");
      if (!sharedLocation?.point) sharedLocation?.request();
    }
    updateGps(mode);
  }
  const summary = useQuery({
    queryKey: ["field-summary", orgId, userId],
    queryFn: ({ signal }) => read({ data: { orgId }, signal }),
    enabled,
    refetchInterval: active ? 30000 : 60000,
    retry: false,
  });
  const sync = useVisitSync();
  const data = summary.isError && !summary.data?.offline ? null : summary.data;
  const queued = sync.rows;
  const blocked = useMemo(
    () =>
      new Set([
        ...(summary.data?.blocked ?? []),
        ...queued.filter((v) => v.action === "block").map((v) => v.key),
      ]),
    [summary.data, queued],
  );
  const attempted = useMemo(() => new Set(summary.data?.attempted), [summary.data]);
  const points = useMemo(
    () =>
      new Map(
        (parcels ?? []).flatMap((p) =>
          p.properties.key ? [[p.properties.key, mapBoundsCenter(parcelBounds(p))] as const] : [],
        ),
      ),
    [parcels],
  );
  const stops = useMemo(
    () =>
      data
        ? fieldQueue(
            records ?? [],
            points,
            blocked,
            new Set([...data.visited, ...queued.map((v) => v.leadId)]),
            position,
          )
        : [],
    [records, points, blocked, data, position, queued],
  );
  const destinations = useMemo(
    () => (data ? householdDestinations(records ?? [], points, blocked, position) : []),
    [data, records, points, blocked, position],
  );
  const route = useFieldRoute(active, mapboxToken, position, stops, destinations);
  const publishRoute = sharedLocation?.setRoute;
  useEffect(() => {
    publishRoute?.(active ? route.data : null);
    return () => publishRoute?.(null);
  }, [publishRoute, active, route.data]);
  const { walkToStop, clear, pending, data: currentRoute, error: routeError } = route;
  const target = destinations.find((stop) => stop.record.id === destination);
  useEffect(() => {
    if (!destination || !active) return;
    if (!target) {
      clear();
      setDestination(null);
      setLocationNotice("This stop is no longer available. Choose another assignment.");
    } else if (position && !pending && !currentRoute && !routeError) {
      void walkToStop(target);
    }
  }, [active, destination, target, position, walkToStop, clear, pending, currentRoute, routeError]);
  function goTo(id: string) {
    setPanelOpen(true);
    route.clear();
    setCameraMode("follow");
    setCameraRequest((n) => n + 1);
    setLocationNotice("");
    setDestination(id);
    setActive(true);
    if (gps !== "follow") {
      setPosition(null);
      setGps("follow");
    }
  }
  useEffect(() => {
    if (sharedLocation || !active || gps === "off") return;
    const fail = (reason: LocationFailure) => {
      updateGps("off");
      setPosition(null);
      setLocationNotice(
        reason === "outside"
          ? "Your device is outside Massachusetts. GPS directions are available inside the service area."
          : reason === "denied"
            ? "Location access is blocked. Allow location for this site in your browser, then tap Use GPS."
            : reason === "timeout"
              ? "Your device could not get a GPS fix in time. Retry Use GPS."
              : "Your browser could not provide a location. Check device location services, then retry Use GPS.",
      );
    };
    if (!navigator.geolocation) {
      fail("unavailable");
      return;
    }
    return watchFieldLocation(
      navigator.geolocation,
      gps,
      (point) => {
        setLocationNotice("");
        setPosition(point);
        if (gps === "locate") updateGps("off");
      },
      fail,
    );
  }, [active, gps, sharedLocation]);
  useEffect(() => {
    setClaimed(null);
    setActive(false);
    setCameraMode("follow");
    setDestination(null);
    setLocationNotice("");
    updateGps("off");
    setPosition(null);
    setExpanded(false);
  }, [orgId, userId, enabled]);
  return {
    orgId,
    sync,
    records,
    claimed,
    setClaimed,
    active,
    panelOpen,
    setPanelOpen,
    expanded,
    setExpanded,
    gps,
    locationNotice: locationNotice || sharedLocation?.notice,
    setGps,
    position,
    points,
    data,
    blocked,
    attempted,
    stops,
    destinations,
    route,
    summary,
    total: records?.length ?? 0,
    goTo,
    cameraMode,
    setCameraMode,
    cameraRequest,
    recenter() {
      setCameraMode("follow");
      setCameraRequest((n) => n + 1);
      if (gps !== "follow" || !position) setGps("follow");
    },
    destination,
    finishStop(id: string) {
      if (id !== destination) return;
      route.clear();
      setDestination(null);
      setCameraMode("free");
      setPanelOpen(true);
    },
    endDirections() {
      route.clear();
      setDestination(null);
      setLocationNotice("");
      setClaimed(null);
      updateGps("off");
      setPosition(null);
      setExpanded(false);
      setActive(false);
    },
  };
}
