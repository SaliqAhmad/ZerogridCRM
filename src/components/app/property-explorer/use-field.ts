import { useVisitSync } from "../use-visit-sync";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { isValidMassachusettsPosition } from "@/lib/field-route";
import { watchFieldLocation } from "./field-location";
import { useFieldRoute } from "./use-field-route";
import { mapboxToken } from "./startup";
import { getFieldSummary } from "@/lib/canvassing.functions";
import { fieldQueue, type FieldRecord, type Position } from "@/lib/canvassing";
import { parcelBounds, type ParcelFeature } from "@/lib/parcels";
import { mapBoundsCenter } from "@/lib/parcel-map-view";
export function useField(
  orgId: string,
  userId: string,
  enabled: boolean,
  records?: FieldRecord[],
  parcels?: ParcelFeature[],
) {
  const read = useServerFn(getFieldSummary);
  const [active, setActive] = useState(false);
  const [claimed, setClaimed] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [gps, updateGps] = useState<"off" | "locate" | "follow">("off");
  const [locationNotice, setLocationNotice] = useState("");
  const [realPosition, setPosition] = useState<Position | null>(null);
  const [simulatedPosition, setSimulatedPosition] = useState<Position | null>(null);
  const position = simulatedPosition ?? realPosition;
  function setGps(mode: "off" | "locate" | "follow") {
    if (mode !== "off") setSimulatedPosition(null);
    updateGps(mode);
  }
  function simulate(point: Position) {
    if (!isValidMassachusettsPosition(point)) return false;
    updateGps("off");
    setLocationNotice("");
    setPosition(null);
    setSimulatedPosition(point);
    return true;
  }
  function stopSimulation() {
    setSimulatedPosition(null);
    route.clear();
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
  const route = useFieldRoute(active, mapboxToken, position, stops);
  useEffect(() => {
    if (!active || gps === "off") return;
    setLocationNotice("");
    const fail = (reason: "outside" | "unavailable") => {
      setGps("off");
      setPosition(null);
      setLocationNotice(
        reason === "outside"
          ? "Your location is outside the Massachusetts map area. GPS stopped. You can still select a household manually."
          : "Location unavailable. Check device permissions or choose a household manually.",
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
        setPosition(point);
        if (gps === "locate") setGps("off");
      },
      fail,
    );
  }, [active, gps]);
  useEffect(() => {
    setClaimed(null);
    setActive(false);
    setLocationNotice("");
    setGps("off");
    setPosition(null);
    setSimulatedPosition(null);
    setExpanded(false);
  }, [orgId, userId, enabled]);
  return {
    orgId,
    sync,
    records,
    claimed,
    setClaimed,
    active,
    expanded,
    setExpanded,
    gps,
    locationNotice,
    setGps,
    position,
    simulatedPosition,
    simulate,
    stopSimulation,
    points,
    data,
    blocked,
    attempted,
    stops,
    route,
    summary,
    total: records?.length ?? 0,
    toggle() {
      setLocationNotice("");
      setClaimed(null);
      setGps("off");
      setPosition(null);
      setSimulatedPosition(null);
      setExpanded(false);
      setActive(!active);
    },
  };
}
