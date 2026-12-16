import { refreshVisits } from "../use-visit-sync";
import { fieldDate, reviewReasons } from "@/lib/visit-outbox";
import { useState, useRef, useMemo } from "react";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  UserRound,
  Mail,
  ThumbsUp,
  ThumbsDown,
  Clock,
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
import { formatWalkDuration, remainingWalk, stopAddressLabel } from "@/lib/field-route";
import { householdAssignmentEligibility } from "@/lib/properties/household";
import type { ParcelProperties } from "@/lib/parcels";

import { HouseholdRecordActions, HouseholdStatus } from "../household-sales";
import { householdLabels, outreachRollback } from "@/lib/household-sales";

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
            {rows.length} on this device {conflicts > 0 && " · " + conflicts + " need review"}
          </strong>
        )}
        {warning && <span>{warning}</span>}
        {online && rows.length > conflicts && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void sync()}>
            {busy ? "Syncing…" : "Sync now"}
          </Button>
        )}
      </div>
      {rows.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer font-medium">Review unsynced visits</summary>
          <div className="max-h-[30dvh] space-y-2 overflow-auto py-2">
            <p>
              Keep this browser’s site data until sync finishes. Counts include confirmed visits
              only.
            </p>
            {rows.map((v) => (
              <div key={v.request} className="space-y-1 rounded-lg border p-2">
                <strong>
                  {doorLabels[v.action]} ·{" "}
                  {f.records?.find((r) => r.id === v.leadId)?.address || v.key}
                </strong>
                <p>
                  {new Date(v.captured).toLocaleString("en-US", { timeZone: "America/New_York" })}{" "}
                  ET {v.due && " · Return " + v.due}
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
  queueError,
}: {
  field: Field;
  open: (id: string) => void;
  close: () => void;
  current?: string | null;
  mapbox: boolean;
  queueError: boolean;
}) {
  const route = f.route;
  const remaining = useMemo(
    () => route.data && remainingWalk(route.data, f.position),
    [route.data, f.position],
  );
  const id = f.destination ?? route.data?.stops[0]?.recordId;
  const destination = f.destinations.find((stop) => stop.record.id === id);
  const index = f.destinations.findIndex((stop) => stop.record.id === id);
  const select = (id: string) => {
    close();
    f.goTo(id);
  };
  if (!f.active) return null;
  return (
    <section
      aria-label="Household navigation"
      className="absolute inset-x-0 bottom-0 z-40 flex max-h-[45%] flex-col overflow-hidden rounded-t-2xl border bg-card shadow-xl lg:left-auto lg:w-[var(--property-panel-width)]"
    >
      <button
        type="button"
        aria-expanded={f.panelOpen}
        aria-label={f.panelOpen ? "Collapse household navigation" : "Open household navigation"}
        className="flex min-h-16 shrink-0 items-center gap-3 px-4 py-3 text-left text-base font-semibold focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => f.setPanelOpen(!f.panelOpen)}
      >
        {f.panelOpen ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
        <span className="min-w-0 flex-1 truncate">
          {!f.panelOpen && destination
            ? stopAddressLabel(destination.record)
            : "Assigned households"}
        </span>
        <span className="shrink-0 text-xs font-normal text-muted-foreground">
          {route.pending
            ? "Routing…"
            : remaining
              ? formatWalkDuration(remaining.durationSeconds)
              : "Directions"}
        </span>
      </button>
      {f.panelOpen && (
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <VisitStatus field={f} assignmentError={queueError} />
          {f.destinations.length > 0 ? (
            <div className="flex min-w-0 items-center gap-1 rounded-xl border bg-muted/30 p-1">
              <Button
                size="icon"
                variant="ghost"
                className="size-11 shrink-0"
                aria-label="Previous household"
                disabled={index <= 0}
                onClick={() => select(f.destinations[index - 1]!.record.id)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <select
                aria-label="Go to assigned household"
                className="h-11 min-w-0 flex-1 truncate rounded-lg bg-transparent px-1 text-sm font-semibold"
                value={id ?? ""}
                onChange={(event) => select(event.target.value)}
              >
                <option value="" disabled>
                  Choose a household
                </option>
                {f.destinations.map(({ record }) => (
                  <option key={record.id} value={record.id}>
                    {stopAddressLabel(record)}
                  </option>
                ))}
              </select>
              <Button
                size="icon"
                variant="ghost"
                className="size-11 shrink-0"
                aria-label="Next household"
                disabled={index >= f.destinations.length - 1}
                onClick={() => select(f.destinations[index + 1]!.record.id)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No eligible assigned households available.
            </p>
          )}
          {destination && (
            <>
              <div className="flex items-center justify-between gap-2 text-xs">
                <HouseholdStatus
                  record={{ is_prelead: true, outreach_status: destination.record.outcome }}
                />
                <span className="text-muted-foreground">
                  {index + 1} / {f.destinations.length}
                </span>
              </div>
              <div className="grid grid-cols-1 items-stretch gap-2 min-[360px]:grid-cols-2 [&>button]:w-full [&>button]:min-h-11 [&>p]:order-last [&>p]:col-span-full [&>p]:pt-1">
                <HouseholdRecordActions
                  key={destination.record.id}
                  record={{
                    ...destination.record,
                    is_prelead: true,
                    outreach_status: destination.record.outcome,
                  }}
                />
                <Button size="sm" variant="ghost" onClick={() => open(destination.record.id)}>
                  Visit &amp; details
                </Button>
              </div>
            </>
          )}
          {route.data && remaining && (
            <p className="text-xs text-muted-foreground">
              {distanceLabel(remaining.distanceMeters)} remaining
              {route.data.mode === "fallback" && " · Estimated straight-line route"}
            </p>
          )}
          {route.error && (
            <p role="status" className="text-xs text-destructive">
              {route.error}
            </p>
          )}
          {f.locationNotice && (
            <p
              role="status"
              className="rounded-lg bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground"
            >
              {f.locationNotice}
            </p>
          )}
          <details className="border-t pt-1 text-xs">
            <summary className="cursor-pointer py-3 font-medium">Direction options</summary>
            <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 [&>button]:min-h-11">
              <Button
                size="sm"
                variant="outline"
                disabled={!destination || route.pending || !f.position}
                onClick={() => {
                  if (destination) f.goTo(destination.record.id);
                }}
              >
                Update directions
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  close();
                  f.endDirections();
                }}
              >
                End directions
              </Button>
            </div>
            {route.data?.steps.length ? (
              <ol className="mt-2 space-y-2">
                {route.data.steps.map((step, index) => (
                  <li key={index}>{step.instruction}</li>
                ))}
              </ol>
            ) : null}
          </details>
        </div>
      )}
    </section>
  );
}

const visitIcons = {
  visited: CheckCircle2,
  missed: UserRound,
  flyer: Mail,
  interested: ThumbsUp,
  not_interested: ThumbsDown,
  follow_up: Clock,
  block: ShieldBan,
};

export function DoorPanel({
  field: f,
  property,
  records,
  admin,
  canClaim,
  canEdit,
  open,
  selected,
  onVisitSaved,
}: {
  field: Field;
  property: ParcelProperties;
  records: FieldRecord[];
  admin: boolean;
  canClaim: boolean;
  canEdit: boolean;
  open: (id: string) => void;
  selected?: string | null;
  onVisitSaved?: () => void;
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
      if (op === "visit") {
        if (record) f.finishStop(record.id);
        onVisitSaved?.();
      }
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
      className="space-y-3 rounded-xl border bg-card p-4 text-sm"
    >
      {record && canEdit ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
            <span>
              {record.unit?.startsWith("unit:") ? "Unit " + record.unit.slice(5) : "Log a visit"}
            </span>
            <div className="flex items-center gap-1.5">
              {point && f.position && (
                <span className="text-xs font-normal text-muted-foreground">
                  ≈ {distanceLabel(distanceMeters(f.position, point))}
                </span>
              )}
            </div>
          </div>
          {f.data.visited.includes(record.id) && (
            <p className="text-xs text-muted-foreground">
              Already visited today. Saving adds a repeat visit.
            </p>
          )}
          {!action ? (
            <div className="grid grid-cols-2 gap-2">
              {doorActions.map((a) => {
                const Icon = visitIcons[a];
                return (
                  <Button
                    className={`min-h-12 justify-start gap-2 px-2 py-2 text-left text-xs whitespace-normal sm:px-3 shadow-none sm:text-sm ${a === "block" ? "col-span-2 mt-1 border-red-200 bg-red-50 text-red-800 hover:bg-red-100" : "bg-card hover:bg-muted/60"}`}
                    key={a}
                    disabled={
                      (a === "interested" || a === "follow_up") &&
                      outreachRollback(record.outcome, a)
                    }
                    variant="outline"
                    onClick={() => setAction(a)}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    {doorLabels[a]}
                  </Button>
                );
              })}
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
              <div className="flex flex-wrap gap-2">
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
