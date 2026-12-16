import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  UserRound,
  Navigation,
  Radio,
  X,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MapPin,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { listTrackedSalesHomes, listSalesLocations } from "@/lib/live-location.functions";
import { listAssignedMapProperties } from "@/lib/household-sales.functions";
import type { ParcelFeature } from "@/lib/parcels";

export type LiveLocation = Awaited<ReturnType<typeof listSalesLocations>>["locations"][number];
export function useTeamLocations(
  orgId: string,
  userId: string,
  allowed: boolean,
  roster:
    | undefined
    | {
        user_id: string;
        full_name: string | null;
        email: string;
        role?: string;
        base_role?: string;
      }[],
  dismissResults: () => void,
) {
  const [open, setOpen] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [overview, setOverview] = useState(true);
  const [followPaused, setFollowPaused] = useState(false);
  const [routeFocus, setRouteFocus] = useState(false);
  const [centerRequest, setCenterRequest] = useState(0);
  const recenter = () => {
    setFollowPaused(false);
    setRouteFocus(false);
    setOverview(false);
    setHomeFocus(null);
    setCenterRequest((n) => n + 1);
  };
  const [homeFocus, setHomeFocus] = useState<ParcelFeature | null>(null);
  const [selected, setSelected] = useState("");
  const enabled = allowed && tracking;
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
  useEffect(() => {
    setTracking(false);
    setOpen(false);
    setSelected("");
    setHomeFocus(null);
  }, [orgId, userId, allowed]);
  const locations = enabled && !q.isError ? (q.data?.locations ?? []) : [];
  const people = [
    ...new Map(
      [
        ...locations.map((l) => ({ userId: l.userId, name: l.name })),
        ...(roster ?? [])
          .filter((m) => (m.base_role ?? m.role) === "sales")
          .map((m) => ({ userId: m.user_id, name: m.full_name || m.email })),
      ].map((p) => [p.userId, p]),
    ).values(),
  ];
  const active =
    enabled && !q.isPending ? (people.find((p) => p.userId === selected) ?? people[0]) : undefined;
  const live = locations.find((l) => l.userId === active?.userId);
  const readParcels = useServerFn(listAssignedMapProperties);
  const assigned = useQuery({
    queryKey: ["tracking-assigned-map", orgId, userId, active?.userId],
    enabled: enabled && !!active,
    queryFn: ({ signal }) =>
      readParcels({
        data: { orgId, owner: active!.userId, stage: "prelead", queue: true },
        signal,
      }),
    staleTime: 30000,
    refetchInterval: 30000,
    retry: false,
  });
  const [page, setPage] = useState(1);
  const activeId = active?.userId ?? "";
  useEffect(() => {
    if (activeId && selected !== activeId && (selected || live)) {
      setHomeFocus(null);
      setSelected(activeId);
      setPage(1);
    }
  }, [selected, activeId, live]);
  const readHomes = useServerFn(listTrackedSalesHomes);
  const homes = useQuery({
    queryKey: ["tracked-sales-homes", orgId, userId, active?.userId, page],
    enabled: enabled && !!active,
    queryFn: ({ signal }) => readHomes({ data: { orgId, owner: active!.userId, page }, signal }),
    staleTime: 15000,
    refetchInterval: 15000,
    retry: false,
  });
  const pick = (id: string) => {
    setFollowPaused(false);
    setRouteFocus(false);
    setOverview(false);
    setSelected(id);
    setPage(1);
    setHomeFocus(null);
  };
  function toggleTracking(value: boolean) {
    setFollowPaused(false);
    setRouteFocus(false);
    setTracking(value);
    setSelected("");
    setPage(1);
    const mobile = window.matchMedia("(max-width: 639px)").matches;
    if (mobile && value) dismissResults();
    setOpen(mobile && value);
    setOverview(true);
    setHomeFocus(null);
    setCenterRequest((n) => n + 1);
  }
  const button = allowed && (
    <label
      className="flex h-9 cursor-pointer items-center justify-center rounded-lg px-2 max-sm:h-11 max-sm:w-12 max-sm:px-0"
      title="Live sales tracking"
    >
      <Switch
        aria-label="Live sales tracking"
        checked={enabled}
        icon={<Radio className="size-3 text-primary" aria-hidden="true" />}
        onCheckedChange={toggleTracking}
      />
    </label>
  );
  const centerButton = enabled && (
    <Button
      size="icon"
      variant="ghost"
      className="size-9 rounded-lg max-sm:size-11 max-sm:rounded-full max-sm:text-primary"
      aria-label="Centre salesperson"
      title="Centre salesperson"
      disabled={!live}
      onClick={recenter}
    >
      <Navigation className="size-4" />
    </Button>
  );
  const controls = enabled && (
    <div className="inline-flex items-center max-sm:gap-0.5">
      <Button
        size="icon"
        variant={open ? "secondary" : "ghost"}
        className="size-9 rounded-lg"
        aria-label="Open salesperson list"
        title="Salespeople and assigned homes"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <UserRound className="size-4" />
      </Button>
      {centerButton}
    </div>
  );
  const expanded = enabled && open;
  const expandButton = useRef<HTMLButtonElement>(null);
  const mobileBar = allowed && (
    <div
      role="group"
      aria-label="Sales tracking controls"
      className={
        expanded
          ? "absolute inset-x-0 bottom-[calc(45%-45px)] z-50 flex h-[45px] items-center gap-1 rounded-t-2xl border-x border-t bg-card px-2 shadow-[0_-3px_12px_#0001] sm:hidden"
          : "absolute right-3 bottom-[calc(var(--property-map-inset)+2.25rem)] z-40 flex items-center rounded-full border bg-card px-1 shadow-md sm:hidden"
      }
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <button
        ref={expandButton}
        type="button"
        className="flex flex-1 items-center gap-2 rounded-full px-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring"
        aria-expanded={expanded}
        aria-label={expanded ? "Collapse live tracking" : "Open live tracking"}
        onClick={() => {
          if (!enabled) {
            toggleTracking(true);
            return;
          }
          if (!expanded) dismissResults();
          setOpen(!expanded);
        }}
      >
        {expanded ? (
          <ChevronDown className="size-4" />
        ) : (
          enabled && <ChevronUp className="size-4" />
        )}
        Live tracking
        {expanded && q.isSuccess && !q.data.unavailable && (
          <span className="text-xs font-medium text-muted-foreground">
            {locations.length} sharing
          </span>
        )}
      </button>
      {centerButton}
      {button}
    </div>
  );
  const panel = expanded && (
    <aside
      aria-label="Live sales tracking"
      onKeyDown={(event) => {
        if (event.key === "Escape" && window.matchMedia("(max-width: 639px)").matches) {
          setOpen(false);
          expandButton.current?.focus();
        }
      }}
      className="absolute inset-x-0 bottom-0 z-40 flex h-[45%] flex-col overflow-hidden max-sm:h-[calc(45%-45px)] max-sm:overflow-y-auto max-sm:overscroll-contain sm:rounded-t-2xl border bg-card sm:shadow-xl lg:inset-y-0 lg:left-auto lg:right-0 lg:h-auto lg:max-h-none lg:w-[var(--property-panel-width)] lg:rounded-none"
    >
      <div className="hidden items-center gap-2 border-b px-3 py-2 sm:flex">
        <Radio className="size-4 text-green-700" />
        <h2 className="flex-1 text-sm font-semibold">Live tracking</h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {locations.length} sharing
        </span>
        <Button
          size="icon"
          variant="ghost"
          className="size-8"
          aria-label="Hide assigned homes"
          onClick={() => setOpen(false)}
        >
          <X className="size-4" />
        </Button>
      </div>
      <div className="space-y-2 border-b p-3 max-sm:space-y-1.5 max-sm:px-3 max-sm:py-2">
        {q.isError ? (
          <Button variant="outline" size="sm" onClick={() => void q.refetch()}>
            Retry locations
          </Button>
        ) : q.data?.unavailable ? (
          <p className="text-sm">Location sharing needs database update 0064.</p>
        ) : q.isPending ? (
          <p className="text-sm" role="status">
            Finding salespeople…
          </p>
        ) : !active ? (
          <p className="text-sm text-muted-foreground">
            No salesperson is sharing. Start sharing from the Sales map to see them here.
          </p>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-1 rounded-xl border bg-muted/30 p-1 max-sm:p-0.5 max-sm:[&_button]:w-11">
              <Button
                size="icon"
                variant="ghost"
                disabled={people.length < 2}
                className="size-8 min-h-8 shrink-0 rounded-lg text-muted-foreground hover:bg-card hover:text-foreground focus-visible:ring-1"
                title="Previous salesperson"
                aria-label="Previous salesperson"
                onClick={() =>
                  pick(
                    people[
                      (people.findIndex((p) => p.userId === active.userId) - 1 + people.length) %
                        people.length
                    ]!.userId,
                  )
                }
              >
                <ChevronLeft className="size-4" />
              </Button>
              <div className="relative min-w-0 flex-1">
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute left-2.5 top-1/2 size-2 -translate-y-1/2 rounded-full ${live ? "bg-emerald-600" : "bg-muted-foreground/50"}`}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center gap-1 pl-7 pr-1 text-sm font-semibold sm:hidden"
                >
                  <span className="flex-1 truncate">{active.name}</span>
                  <ChevronDown className="size-4 shrink-0" />
                </span>
                <select
                  aria-label="Follow salesperson"
                  className="h-8 w-full min-w-0 rounded-lg border-0 bg-transparent py-1 pl-7 pr-2 text-sm font-medium outline-none max-sm:appearance-none max-sm:text-transparent max-sm:[&>option]:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                  value={active.userId}
                  onChange={(e) => pick(e.target.value)}
                >
                  {people.map((l) => (
                    <option key={l.userId} value={l.userId}>
                      {l.name}
                      {locations.some((loc) => loc.userId === l.userId)
                        ? " · Sharing"
                        : " · Offline"}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                size="icon"
                variant="ghost"
                disabled={people.length < 2}
                className="size-8 min-h-8 shrink-0 rounded-lg text-muted-foreground hover:bg-card hover:text-foreground focus-visible:ring-1"
                title="Next salesperson"
                aria-label="Next salesperson"
                onClick={() =>
                  pick(
                    people[
                      (people.findIndex((p) => p.userId === active.userId) + 1) % people.length
                    ]!.userId,
                  )
                }
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
            <div className="flex min-h-7 items-center justify-between gap-2 max-sm:min-h-5 max-sm:px-1 max-sm:[&>*]:text-xs">
              <p className="min-w-0 truncate text-[11px] text-muted-foreground" role="status">
                {homeFocus
                  ? "Viewing home"
                  : followPaused
                    ? "Map paused"
                    : overview
                      ? "All live locations"
                      : live
                        ? "Following"
                        : "Waiting for location"}
                {overview && (
                  <span className="sm:hidden">{live ? " · Sharing" : " · Offline"}</span>
                )}
                {live?.simulated ? " · Simulated" : ""}
              </p>
              <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                {people.findIndex((p) => p.userId === active.userId) + 1} / {people.length}
              </span>
            </div>
          </>
        )}
      </div>
      {active && (
        <>
          <div className="flex items-center justify-between px-3 py-2 text-xs font-medium">
            <span>Assigned homes</span>
            <span>{homes.data?.total ?? "…"}</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 max-sm:flex-none max-sm:overflow-visible">
            {homes.isPending ? (
              <p role="status" className="text-sm">
                Loading homes…
              </p>
            ) : homes.isError ? (
              <Button size="sm" variant="outline" onClick={() => void homes.refetch()}>
                Retry homes
              </Button>
            ) : !homes.data?.total ? (
              <p className="text-sm text-muted-foreground">No active assigned homes.</p>
            ) : (
              <ul className="space-y-1">
                {homes.data.homes.map((h) => (
                  <li key={h.id} className="relative">
                    <button
                      aria-pressed={
                        !!homeFocus &&
                        assigned.data?.records
                          .find((r) => r.id === h.id)
                          ?.parcelKeys.includes(homeFocus.properties.key ?? "")
                      }
                      className={`flex w-full gap-2 rounded-lg border p-2 text-left hover:bg-muted max-sm:items-center ${homeFocus && assigned.data?.records.find((r) => r.id === h.id)?.parcelKeys.includes(homeFocus.properties.key ?? "") ? "border-primary/30 bg-accent pr-11" : "border-transparent bg-muted/50"}`}
                      onClick={() => {
                        const record = assigned.data?.records.find((r) => r.id === h.id);
                        const parcel = assigned.data?.parcels.find((p) =>
                          record?.parcelKeys.includes(p.properties.key ?? ""),
                        );
                        if (parcel) {
                          setFollowPaused(false);
                          setHomeFocus(parcel);
                        }
                      }}
                    >
                      <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium" title={h.address ?? ""}>
                          {h.address || h.name}
                        </p>
                        {h.name.trim().toLowerCase() !== h.address?.trim().toLowerCase() && (
                          <p className="truncate text-xs text-muted-foreground">{h.name}</p>
                        )}
                      </div>
                      <span className="self-center text-[10px] text-muted-foreground max-sm:text-xs max-sm:first-letter:uppercase">
                        {h.outreach_status?.replaceAll("_", " ")}
                      </span>
                    </button>
                    {homeFocus &&
                      assigned.data?.records
                        .find((r) => r.id === h.id)
                        ?.parcelKeys.includes(homeFocus.properties.key ?? "") && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="absolute right-1 top-1/2 size-8 -translate-y-1/2 rounded-md"
                          aria-label="Back to salesperson"
                          title={live ? "Back to salesperson" : "Waiting for location"}
                          disabled={!live}
                          onClick={() => {
                            recenter();
                          }}
                        >
                          <Navigation className="size-4" />
                        </Button>
                      )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!!homes.data?.total && homes.data.total > 25 && (
            <div className="flex items-center justify-between border-t p-2">
              <Button
                size="icon"
                variant="ghost"
                aria-label="Previous homes"
                disabled={page === 1 || homes.isFetching}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="text-xs">
                Page {page} of {Math.ceil(homes.data.total / 25)}
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Next homes"
                disabled={page * 25 >= homes.data.total || homes.isFetching}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          )}
        </>
      )}
    </aside>
  );
  return {
    button,
    mobileBar,
    panel,
    open: enabled && open,
    enabled,
    controls,
    activeId,
    showRoute: (id: string) => {
      dismissResults();
      pick(id);
      setRouteFocus(true);
      setOpen(false);
      setCenterRequest((n) => n + 1);
    },
    centerRequest,
    routeFocus,
    followPaused,
    pauseFollow: () => setFollowPaused(true),
    overview,
    homeFocus,
    parcels: enabled ? (assigned.data?.parcels ?? []) : [],
    close: () => setOpen(false),
    locations,
    routePosition: enabled ? (live?.point ?? null) : null,
    route: enabled && !homeFocus ? (live?.route ?? null) : null,
    follow: enabled && !overview ? live?.point : undefined,
  };
}
