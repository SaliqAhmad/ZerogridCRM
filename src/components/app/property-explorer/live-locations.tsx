import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { listSalesLocations, shareSalesLocation } from "@/lib/live-location.functions";
import type { Position } from "@/lib/canvassing";

export type LiveLocation = Awaited<ReturnType<typeof listSalesLocations>>["locations"][number];
export function ShareLocation({
  orgId,
  point,
  simulated,
}: {
  orgId: string;
  point: Position;
  simulated: boolean;
}) {
  const send = useServerFn(shareSalesLocation);
  const [sessionId, setSession] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const latest = useRef(point);
  useEffect(() => {
    latest.current = point;
  }, [point]);
  useEffect(() => {
    if (!sessionId) return;
    const base = { orgId, sessionId, simulated };
    let ended = false;
    let timer: number;
    let inFlight = Promise.resolve();
    function publish() {
      inFlight = (async () => {
        try {
          const result = await send({
            data: { ...base, position: latest.current },
            signal: AbortSignal.timeout(10000),
          });
          if (ended) return;
          if (result.unavailable) {
            setStatus("Sharing unavailable. Apply database update 0064.");
            setSession(null);
            return;
          }
          setStatus(simulated ? "Sharing test location" : "Sharing live GPS");
        } catch {
          if (!ended) setStatus("Update failed. Retrying…");
        }
        if (!ended) timer = window.setTimeout(publish, 3000);
      })();
    }
    publish();
    return () => {
      ended = true;
      window.clearTimeout(timer);
      void inFlight
        .then(() => send({ data: { ...base, position: null }, signal: AbortSignal.timeout(10000) }))
        .catch(() => {});
    };
  }, [sessionId, orgId, simulated, send]);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
      <Button
        size="sm"
        variant={sessionId ? "default" : "outline"}
        onClick={() => {
          setStatus(sessionId ? "" : "Connecting…");
          setSession(sessionId ? null : crypto.randomUUID());
        }}
      >
        {sessionId ? "Stop sharing" : simulated ? "Share test location" : "Share live GPS"}
      </Button>
      <span role="status">
        {status} {sessionId ? "· " : ""}Visible to Admin and Super Admin
      </span>
    </div>
  );
}

export function useTeamLocations(orgId: string, userId: string, allowed: boolean) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const enabled = allowed && open;
  const read = useServerFn(listSalesLocations);
  const q = useQuery({
    queryKey: ["team-locations", orgId, userId],
    enabled,
    queryFn: ({ signal }) =>
      read({ data: { orgId }, signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) }),
    refetchInterval: 3000,
    retry: false,
    gcTime: 0,
  });
  const locations = enabled && !q.isError ? (q.data?.locations ?? []) : [];
  const controls = allowed && (
    <div className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-1 text-xs">
      <Button
        size="sm"
        variant={open ? "secondary" : "outline"}
        aria-pressed={open}
        onClick={() => {
          setOpen(!open);
          setSelected("");
        }}
      >
        Sales locations{open ? " · " + locations.length : ""}
      </Button>
      {enabled &&
        (q.isError ? (
          "Unable to refresh locations"
        ) : q.data?.unavailable ? (
          "Apply database update 0064 to see locations."
        ) : q.isPending ? (
          "Loading…"
        ) : !locations.length ? (
          "No one is sharing"
        ) : (
          <select
            aria-label="Follow salesperson"
            className="max-w-full rounded-md border bg-card p-1"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">Follow salesperson</option>
            {locations.map((l) => (
              <option key={l.userId} value={l.userId}>
                {l.name}
                {l.simulated ? " · TEST" : ""}
              </option>
            ))}
          </select>
        ))}
    </div>
  );
  return { controls, locations, follow: locations.find((l) => l.userId === selected)?.point };
}
