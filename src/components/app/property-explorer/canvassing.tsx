import { ShareLocation } from "./live-locations";
import { LocationSimulation } from "./location-simulation-panel";
import { refreshVisits } from "../use-visit-sync";
import { fieldDate, reviewReasons } from "@/lib/visit-outbox";
import { useState, useRef } from "react";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  Footprints,
  ListOrdered,
  LocateFixed,
  Maximize,
  Minimize,
  Navigation,
  Route as RouteIcon,
  ShieldBan,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { claimDoor, recordDoor } from "@/lib/canvassing.functions";
import {
  distanceLabel,
  distanceMeters,
  doorActions,
  doorLabels,
  type DoorAction,
  type FieldRecord,
} from "@/lib/canvassing";
import { formatWalkDuration } from "@/lib/field-route";
import { householdAssignmentEligibility } from "@/lib/properties/household";
import type { ParcelProperties } from "@/lib/parcels";

import { householdLabels } from "@/lib/household-sales";

import type { useField } from "./use-field";
type Field = ReturnType<typeof useField>;

function VisitStatus({ field: f, assignmentError }: { field: Field; assignmentError: boolean }) {
  const { rows, busy, online, sync, notice, storage, review } = f.sync;
  const conflicts = rows.filter((v) => v.reason).length;
  const warning =
    storage === "failed"
      ? "Browser storage unavailable. Offline saving is disabled."
      : !online && !f.data?.offline
        ? "Offline saving requires database update 0063 and loaded assignments."
        : !online || f.summary.isError || assignmentError
          ? "Using last known assignments and restrictions. Verify before knocking."
          : notice;
  if (!warning && !rows.length) return null;
  return (
    <div className="min-w-0 flex-1 text-xs">
      <div role="status" className="flex flex-wrap items-center gap-2">
        {!online && <strong>Offline</strong>}
        {rows.length > 0 && (
          <strong>
            {rows.length} on this device {conflicts > 0 && " � " + conflicts + " need review"}
          </strong>
        )}
        {warning && <span>{warning}</span>}
        {online && rows.length > conflicts && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void sync()}>
            {busy ? "Syncing�" : "Sync now"}
          </Button>
        )}
      </div>
      {rows.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer font-medium">Review unsynced visits</summary>
          <div className="max-h-[30dvh] space-y-2 overflow-auto py-2">
            <p>
              Keep this browser�s site data until sync finishes. Counts include confirmed visits
              only.
            </p>
            {rows.map((v) => (
              <div key={v.request} className="space-y-1 rounded-lg border p-2">
                <strong>
                  {doorLabels[v.action]} �{" "}
                  {f.records?.find((r) => r.id === v.leadId)?.address || v.key}
                </strong>
                <p>
                  {new Date(v.captured).toLocaleString("en-US", { timeZone: "America/New_York" })}{" "}
                  ET {v.due && " � Return " + v.due}
                </p>
                {v.note && <p className="break-words">{v.note}</p>}
                {v.action === "block" && (
                  <p>Local restriction. Organization-wide enforcement is unconfirmed.</p>
                )}
                {v.reason && (
                  <>
                    <p className="text-destructive">{reviewReasons[v.reason]}</p>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !online}
                      onClick={() => void review(v.request, false)}
                    >
                      Retry
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Delete this unsynced visit and its note from this device?",
                          )
                        )
                          void review(v.request, true);
                      }}
                    >
                      Discard
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

export function FieldBar({
  field: f,
  open,
  close,
  current,
  mapbox,
  queueError,
}: {
  field: Field;
  open: (id: string) => void;
  close: () => void;
  current?: string | null;
  mapbox: boolean;
  queueError: boolean;
}) {
  const [stats, setStats] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const route = f.route;
  const next = f.stops.find((s) => s.record.id !== current);
  const data = f.data;
  const assignmentsUnavailable = queueError && !f.records?.length;
  if (!f.active && f.summary.data === null && !f.sync.rows.length) return null;
  if (!f.active)
    return (
      <div className="flex items-start justify-end gap-2 border-b bg-card px-3 py-1">
        <VisitStatus field={f} assignmentError={queueError} />
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setStats(false);
            close();
            f.toggle();
          }}
        >
          <Footprints />
          Start canvassing
        </Button>
      </div>
    );
  return (
    <section aria-label="Canvassing" className="relative z-40 border-b bg-card px-3 py-2 shadow-sm">
      <VisitStatus field={f} assignmentError={queueError} />
      <div className="flex flex-wrap items-center gap-1">
        <Button
          size="sm"
          variant="secondary"
          aria-expanded={stats}
          onClick={() => setStats(!stats)}
        >
          <Footprints />
          {data ? (data.knocks === 1 ? "1 knock" : data.knocks + " knocks") : "Today"}
        </Button>
        <div className="flex-1" />
        <Button
          size="icon"
          variant="ghost"
          aria-label="My location"
          title="My location"
          disabled={f.gps === "locate"}
          onClick={() => f.setGps("locate")}
        >
          <LocateFixed />
        </Button>
        <Button
          size="sm"
          variant={f.gps === "follow" ? "default" : "outline"}
          aria-pressed={f.gps === "follow"}
          onClick={() => f.setGps(f.gps === "follow" ? "off" : "follow")}
        >
          <Navigation />
          {f.gps === "follow" ? "Stop" : "Follow"}
        </Button>
        {data &&
          !assignmentsUnavailable &&
          (f.stops.length >= 2 || (f.stops.length >= 1 && f.position)) && (
            <Button
              size="sm"
              variant={route.data ? "secondary" : "outline"}
              disabled={route.pending}
              onClick={() => {
                setStepsOpen(false);
                void route.optimizeRoute();
              }}
            >
              <RouteIcon />
              {route.pending ? "Routing…" : route.data ? "Re-route" : "Route"}
            </Button>
          )}
        <Button
          size="icon"
          variant="ghost"
          aria-label={f.expanded ? "Exit full screen" : "Full screen"}
          onClick={() => f.setExpanded(!f.expanded)}
        >
          {f.expanded ? <Minimize /> : <Maximize />}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            close();
            f.toggle();
          }}
        >
          End
        </Button>
      </div>
      {f.position && (f.simulatedPosition || f.gps === "follow") ? (
        <ShareLocation
          key={f.orgId + (f.simulatedPosition ? "test" : "gps")}
          orgId={f.orgId}
          point={f.position}
          simulated={!!f.simulatedPosition}
        />
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">
          Use Follow or start a test location to share with admins.
        </p>
      )}
      <LocationSimulation field={f} />
      {stats && data && (
        <div className="my-2 grid grid-cols-3 gap-2 rounded-lg bg-muted p-2 text-xs sm:grid-cols-6">
          {Object.entries({
            Assigned: f.total,
            "Unique doors": data.visited.length,
            "No one home": data.missed,
            Conversations: data.conversations,
            Interested: data.interested,
            "Follow-ups": data.followups,
          }).map(([label, count]) => (
            <div key={label}>
              <strong className="block text-base tabular-nums">{count}</strong>
              {label}
            </div>
          ))}
        </div>
      )}
      {!data ? (
        <div role="status" className="text-xs">
          {f.summary.isPending ? (
            "Checking restrictions…"
          ) : f.summary.isError ? (
            <Button size="sm" onClick={() => void f.summary.refetch()}>
              Retry restriction check
            </Button>
          ) : (
            "Canvassing requires database update 0061."
          )}
        </div>
      ) : assignmentsUnavailable ? (
        <p className="text-xs">Assignments unavailable. Refresh to retry.</p>
      ) : next ? (
        <button
          className="mt-1 flex min-h-10 w-full items-center gap-2 rounded-lg bg-brand-soft px-3 text-left text-xs text-primary"
          onClick={() => open(next.record.id)}
        >
          <span className="shrink-0 font-semibold">
            {next.record.followupDue ? "Due" : "Next"} · {f.stops.length} left
          </span>
          <span className="flex-1 truncate">
            {next.record.address || next.record.name}{" "}
            {next.record.unit?.replace(/^unit:/, "#").replace(/^(single|building)$/, "")}
          </span>
          {next.distance !== null && (
            <span className="shrink-0">≈ {distanceLabel(next.distance)}</span>
          )}
          <ArrowRight className="size-4" />
        </button>
      ) : (
        <p className="py-1 text-xs">No other stops queued. Tap a home to check availability.</p>
      )}
      {route.data && (
        <div className="mt-1.5 space-y-1.5 rounded-lg border bg-muted/40 px-2.5 py-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-primary">
              {route.data.mode === "fallback"
                ? "Estimated order"
                : route.data.mode === "directions"
                  ? "Walking route"
                  : "Optimized route"}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {distanceLabel(route.data.distanceMeters)} ·{" "}
              {formatWalkDuration(route.data.durationSeconds)} · {route.data.stops.length}{" "}
              {route.data.stops.length === 1 ? "stop" : "stops"}
            </span>
            <div className="ml-auto flex items-center gap-1">
              {route.data.steps.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  aria-expanded={stepsOpen}
                  onClick={() => setStepsOpen(!stepsOpen)}
                >
                  <ListOrdered />
                  Steps
                </Button>
              )}
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label="Clear route"
                onClick={() => {
                  setStepsOpen(false);
                  route.clear();
                }}
              >
                <X />
              </Button>
            </div>
          </div>
          {route.data.stops.length > 1 && (
            <div className="flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:thin]">
              {route.data.stops.map((stop, index) => (
                <button
                  key={stop.recordId}
                  type="button"
                  onClick={() => open(stop.recordId)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    stop.recordId === current
                      ? "border-primary bg-brand-soft text-primary"
                      : "bg-card text-foreground hover:bg-muted"
                  }`}
                >
                  <span className="grid size-4 place-items-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
                    {index + 1}
                  </span>
                  <span className="max-w-36 truncate">{stop.label}</span>
                </button>
              ))}
            </div>
          )}
          {stepsOpen && route.data.steps.length > 0 && (
            <ol className="max-h-36 space-y-1 overflow-y-auto border-t pt-1.5 text-[11px] text-muted-foreground">
              {route.data.steps.map((step, index) => (
                <li key={index} className="flex justify-between gap-2">
                  <span>
                    {index + 1}. {step.instruction}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {distanceLabel(step.distanceMeters)}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {route.data.note && (
            <p className="text-[11px] text-muted-foreground">{route.data.note}</p>
          )}
        </div>
      )}
      {!route.data && route.error && (
        <p role="status" className="mt-1 text-xs text-destructive">
          {route.error}
        </p>
      )}
      {f.locationNotice ? (
        <p role="status" className="mt-1 text-xs text-foreground">
          {f.locationNotice}
        </p>
      ) : (
        (!f.position || stats) && (
          <p className="mt-1 text-[11px] text-muted-foreground">
            {f.gps !== "off" && !f.position
              ? "Locating…"
              : "Location is optional and private. Distances are straight-line."}{" "}
            {!mapbox && "GPS map display needs Mapbox."}
          </p>
        )
      )}
    </section>
  );
}

export function DoorPanel({
  field: f,
  property,
  records,
  admin,
  canClaim,
  canEdit,
  open,
  selected,
}: {
  field: Field;
  property: ParcelProperties;
  records: FieldRecord[];
  admin: boolean;
  canClaim: boolean;
  canEdit: boolean;
  open: (id: string) => void;
  selected?: string | null;
}) {
  const key = property.key ?? "";
  const orgId = f.orgId;
  const matches = records.filter((r) => r.directKey === key);
  const record =
    matches.find((r) => r.id === selected) ?? (matches.length === 1 ? matches[0] : undefined);
  const kind = householdAssignmentEligibility(property);
  const blocked = f.blocked.has(key) || record?.parcelKeys.some((k) => f.blocked.has(k));
  const [action, setAction] = useState<DoorAction | null>(null);
  const [unit, setUnit] = useState("");
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const [confirmLift, setConfirmLift] = useState(false);
  const save = useServerFn(recordDoor),
    claim = useServerFn(claimDoor);
  const client = useQueryClient();
  const pendingRequest = useRef<{ signature: string; id: string } | null>(null);
  const durable = f.data?.offline && f.sync.storage === "ready";
  const change = useMutation({
    networkMode: "always",
    mutationFn: async (op: "claim" | "lift" | "visit") => {
      if (!navigator.onLine && (op !== "visit" || !durable))
        throw new Error("Reconnect to complete this action.");
      if (op === "claim") return claim({ data: { key, orgId, unit } });
      if (op === "lift") await save({ data: { orgId, key, action: "lift" } });
      else if (record && action) {
        const signature = JSON.stringify([orgId, key, record.id, action, note, due]);
        if (pendingRequest.current?.signature !== signature)
          pendingRequest.current = { signature, id: crypto.randomUUID() };
        const visit = {
          key,
          leadId: record.id,
          action,
          note,
          due: action === "follow_up" ? due : undefined,
          request: pendingRequest.current.id,
        };
        if (durable) {
          await f.sync.enqueue({ ...visit, expected: record.outcome ?? "not_contacted" });
          pendingRequest.current = null;
          return { queued: true };
        }
        await save({ data: { ...visit, orgId } });
        pendingRequest.current = null;
      } else throw new Error("Choose a door and outcome.");
      return null;
    },
    retry: false,
    onSuccess: (claimedId, op) => {
      if (typeof claimedId === "string") f.setClaimed(claimedId);
      toast.success(
        op === "claim"
          ? "Household claimed"
          : op === "lift"
            ? "Restriction removed"
            : claimedId
              ? "Saved on this device for sync"
              : "Visit recorded",
      );
      setAction(null);
      setNote("");
      setDue("");
      setConfirmLift(false);
    },
    onError: (error) => toast.error(error.message),
    onSettled: async (result) => {
      if (typeof result === "object" && result) return;
      if (navigator.onLine) await refreshVisits(client, orgId);
    },
  });
  if (!key) return null;
  if (blocked)
    return (
      <div
        role="alert"
        className="space-y-2 rounded-xl border border-destructive/40 bg-card p-3 text-sm text-destructive"
      >
        <strong className="flex items-center gap-2">
          <ShieldBan className="size-4" />
          Do Not Knock
        </strong>
        {f.sync.rows.some((v) => v.action === "block" && v.key === key)
          ? "Pending sync. Do not knock at any unit here."
          : "This restriction covers the entire property."}
        {admin && f.data && (
          <Button
            className="block"
            variant="outline"
            disabled={change.isPending || !f.sync.online}
            onClick={() => (confirmLift ? change.mutate("lift") : setConfirmLift(true))}
          >
            {confirmLift ? "Confirm removal for everyone" : "Remove restriction"}
          </Button>
        )}
      </div>
    );
  if (!f.active || !f.data || admin || !canEdit) return null;
  if (record && f.sync.rows.some((v) => v.leadId === record.id))
    return (
      <p role="status" className="rounded-lg border p-3 text-sm">
        Visit saved on this device. See unsynced visits before logging another.
      </p>
    );
  const point = f.points.get(key);
  return (
    <fieldset
      disabled={change.isPending || f.sync.storage === "loading" || (!durable && !f.sync.online)}
      className="space-y-2 rounded-xl border bg-card p-3 text-sm"
    >
      {record && canEdit ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
            <span>
              {record.unit?.startsWith("unit:") ? "Unit " + record.unit.slice(5) : "Door visit"}
            </span>
            <div className="flex items-center gap-1.5">
              {point && f.position && (
                <>
                  <span>≈ {distanceLabel(distanceMeters(f.position, point))}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    disabled={!f.sync.online || f.route.pending}
                    onClick={() =>
                      void f.route.walkToStop({
                        record,
                        point,
                        distance: distanceMeters(f.position!, point),
                      })
                    }
                  >
                    <RouteIcon className="size-3.5" />
                    Walk here
                  </Button>
                </>
              )}
            </div>
          </div>
          {f.data.visited.includes(record.id) && (
            <p className="text-xs text-muted-foreground">
              Already visited today. Saving adds a repeat visit.
            </p>
          )}
          {!action ? (
            <div className="grid grid-cols-2 gap-1.5">
              {doorActions.map((a) => (
                <Button
                  className="h-11 px-1 text-xs"
                  key={a}
                  variant="outline"
                  onClick={() => setAction(a)}
                >
                  {doorLabels[a]}
                </Button>
              ))}
            </div>
          ) : (
            <>
              <strong className="block">{doorLabels[action]}</strong>
              {action === "block" && (
                <p className="text-xs text-destructive">
                  Blocks all units for the organization once synced. Only admins can remove it.
                </p>
              )}
              {action === "follow_up" && (
                <label className="block text-xs">
                  Return date
                  <Input
                    type="date"
                    min={fieldDate(new Date().toISOString())}
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                  />
                </label>
              )}
              <Input
                placeholder="Optional note"
                aria-label="Visit note"
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setAction(null)}>
                  Undo
                </Button>
                <Button
                  variant={action === "block" ? "destructive" : "default"}
                  disabled={action === "follow_up" && !due}
                  onClick={() => change.mutate("visit")}
                >
                  {action === "block" ? "Confirm Do Not Knock" : "Save visit"}
                </Button>
              </div>
            </>
          )}
        </>
      ) : matches.length ? (
        matches.map((r) => (
          <Button key={r.id} variant="outline" onClick={() => open(r.id)}>
            {r.unit} · {householdLabels[r.outcome as keyof typeof householdLabels]}
          </Button>
        ))
      ) : kind && canClaim ? (
        <>
          <p className="text-xs">Claim this household if it is still available.</p>
          {kind === "unit" && (
            <Input
              aria-label="Unit number"
              placeholder="Unit number"
              value={unit}
              maxLength={80}
              onChange={(e) => setUnit(e.target.value)}
            />
          )}
          <Button
            disabled={!f.sync.online || (kind === "unit" && !unit.trim())}
            onClick={() => change.mutate("claim")}
          >
            Claim household
          </Button>
        </>
      ) : (
        <p>No eligible assignment at this address.</p>
      )}
    </fieldset>
  );
}
