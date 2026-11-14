import { ArchivedLeads } from "./archived-leads";
import { BulkActions } from "./bulk-actions";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useWorkspace } from "./workspace";
import { useOrgMembers } from "./leads-ui";
import { ProfileAvatar } from "./profile-avatar";
import {
  getPropertyAssignments,
  listSalesHouseholds,
  assignSalesHouseholds,
  updateHouseholdOutreach,
  getSalesPerformance,
} from "@/lib/household-sales.functions";
import { logLeadActivity } from "@/lib/leads.functions";
import { OUTREACH_STATUSES, OUTREACH_LABELS, type OutreachStatus } from "@/lib/household-sales";
import { ACTIVITY_TYPES, ACTIVITY_OUTCOMES, type ActivityInput } from "@/lib/lead-activity";
import type { ParcelProperties } from "@/lib/parcels";

function useRefreshSales() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({
      predicate: (q) =>
        [
          "sales-households",
          "sales-performance",
          "leads",
          "inbox-count",
          "property-prospects",
          "dashboard",
          "workspace-notifications",
          "property-assignments",
          "property-evaluation",
        ].includes(String(q.queryKey[0])),
    });
  };
}
export function AssignHouseholds({
  leadIds = [],
  properties = [],
  onDone,
}: {
  leadIds?: string[];
  properties?: { objectId: number; key: string; unit?: string }[];
  onDone?: () => void;
}) {
  const { activeOrg, isAdmin } = useWorkspace();
  const orgId = activeOrg.org_id;
  const [open, setOpen] = useState(false),
    [owner, setOwner] = useState("");
  const { data: members } = useOrgMembers(orgId);
  const assign = useServerFn(assignSalesHouseholds);
  const refresh = useRefreshSales();
  const mutation = useMutation({
    mutationFn: () => assign({ data: { orgId, owner, leadIds, properties } }),
    onSuccess: () => {
      refresh();
      setOpen(false);
      onDone?.();
      toast.success("Households assigned.");
    },
    onError: (e) => toast.error(e.message),
  });
  if (!isAdmin) return null;
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={!leadIds.length && !properties.length}
        onClick={() => setOpen(true)}
      >
        Assign{" "}
        {leadIds.length + properties.length > 1
          ? `${leadIds.length + properties.length} households`
          : "household"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign households</DialogTitle>
            <DialogDescription>
              Assign or reassign {leadIds.length + properties.length} household(s). Earlier
              activities and estimates remain linked.
            </DialogDescription>
          </DialogHeader>
          <label className="text-sm">
            Salesperson
            <select className="field mt-2" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Choose a salesperson</option>
              {members
                ?.filter(
                  (m) =>
                    m.status === "active" &&
                    m.joined_at &&
                    !["admin", "super_admin", "manager", "viewer"].includes(m.role) &&
                    m.permissions?.includes("leads.edit"),
                )
                .map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.full_name || m.email}
                  </option>
                ))}
            </select>
          </label>
          <Button disabled={!owner || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? "Assigning…" : "Confirm assignment"}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
export type AssignmentSelection = { objectId: number; key: string; unit?: string; address: string };
export function AssignExplorerHousehold({
  property,
  basket,
  setBasket,
}: {
  property: ParcelProperties;
  basket: AssignmentSelection[];
  setBasket: import("react").Dispatch<import("react").SetStateAction<AssignmentSelection[]>>;
}) {
  const { isAdmin, activeOrg } = useWorkspace();
  const [unit, setUnit] = useState("");
  const fetchAssignments = useServerFn(getPropertyAssignments);
  const assignments = useQuery({
    queryKey: ["property-assignments", activeOrg.org_id, property.key],
    queryFn: () => fetchAssignments({ data: { orgId: activeOrg.org_id, key: property.key! } }),
    enabled: Boolean(property.key),
    retry: false,
    refetchInterval: 30_000,
  });
  if (!property.key || property.category !== "residential") return null;
  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
      <p className="text-sm font-medium">Sales assignment</p>
      {assignments.isError && (
        <p role="alert" className="text-xs">
          {assignments.error.message}
        </p>
      )}
      {assignments.data?.map((row) => (
        <p key={row.id} className="flex items-center gap-2 text-xs">
          <ProfileAvatar name={row.owner.name} path={row.owner.avatarPath} className="size-5" />
          {row.property_unit === "single"
            ? "Household"
            : row.property_unit?.replace("unit:", "Unit ")}{" "}
          / {row.owner.name}
        </p>
      ))}
      {isAdmin && (
        <>
          <label className="block text-xs">
            Unit identifier (required for multifamily)
            <input
              className="field mt-1"
              value={unit}
              maxLength={80}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="For example, Unit 2"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setBasket((items) =>
                  items.some((i) => i.key === property.key && i.unit === unit.trim())
                    ? items
                    : [
                        ...items,
                        {
                          objectId: property.objectId,
                          key: property.key!,
                          unit: unit.trim(),
                          address: property.address,
                        },
                      ],
                )
              }
              disabled={basket.length >= 100}
            >
              Add to assignment
            </Button>
            <AssignHouseholds properties={basket} onDone={() => setBasket([])} />
          </div>
          {!!basket.length && (
            <details>
              <summary className="cursor-pointer text-xs">
                Selected households ({basket.length})
              </summary>
              <ul className="mt-2 space-y-1 text-xs">
                {basket.map((item, i) => (
                  <li
                    key={item.key + item.unit}
                    className="flex items-center justify-between gap-2"
                  >
                    <span>
                      {item.address} {item.unit}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove ${item.address} from assignment`}
                      onClick={() => setBasket((items) => items.filter((_, j) => i !== j))}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
export function SalesPerformance({ full = false }: { full?: boolean }) {
  const [page, setPage] = useState(1),
    [search, setSearch] = useState("");
  const { activeOrg } = useWorkspace();
  const fetch = useServerFn(getSalesPerformance);
  const report = useQuery({
    queryKey: ["sales-performance", activeOrg.org_id, page, full, search],
    queryFn: () => fetch({ data: { orgId: activeOrg.org_id, page, size: full ? 25 : 5, search } }),
    refetchInterval: 30_000,
    retry: false,
  });
  if (report.isPending) return <p role="status">Loading sales performance…</p>;
  if (report.isError) return <p role="alert">{report.error.message}</p>;
  if (report.data.unavailable)
    return (
      <p className="rounded-lg border p-4 text-sm">
        Apply migration 0027 to enable the paginated performance view.
      </p>
    );
  return (
    <section className="min-w-0 space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Household outreach</h2>
        {!full && (
          <Button variant="outline" size="sm" asChild>
            <Link to="/inbox" search={{ view: "performance" }}>
              View all performance
            </Link>
          </Button>
        )}
      </div>
      {full && (
        <input
          className="field max-w-sm"
          aria-label="Search salespeople"
          placeholder="Search salesperson"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      )}
      <p className="text-xs text-muted-foreground">
        {report.data.total} salesperson(s) · Current assignments and recorded outreach. Counts
        reflect logged activity; conversion credit starts at rollout.
      </p>
      <div className="max-h-[30rem] overflow-auto">
        <table className="mobile-record-cards w-full text-left text-sm">
          <thead className="sticky top-0 bg-card">
            <tr>
              {[
                "Salesperson",
                "Assigned",
                "Contacted",
                "Visited",
                "Reached",
                "Follow-ups",
                "Interested",
                "Converted",
              ].map((x) => (
                <th key={x} className="whitespace-nowrap border-b p-2 font-medium">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.data.rows.map((r) => (
              <tr key={r.user_id}>
                <td data-label="Salesperson" className="p-2">
                  <Link
                    to="/inbox"
                    search={{ view: "assigned", owner: r.user_id }}
                    className="flex items-center gap-2 underline-offset-4 hover:underline"
                  >
                    <ProfileAvatar
                      name={r.profile.name}
                      path={r.profile.avatarPath}
                      className="size-7"
                    />
                    {r.profile.name}
                  </Link>
                </td>
                {[
                  r.assigned,
                  r.contacted,
                  r.visited,
                  r.hits,
                  r.followups,
                  r.interested,
                  r.converted,
                ].map((v, i) => (
                  <td
                    key={i}
                    data-label={
                      [
                        "Assigned",
                        "Contacted",
                        "Visited",
                        "Reached",
                        "Follow-ups",
                        "Interested",
                        "Converted",
                      ][i]
                    }
                    className="p-2 tabular-nums"
                  >
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {full && (
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <span className="text-xs">Page {page}</span>
          <Button
            variant="outline"
            disabled={page * 25 >= report.data.total}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      )}
      {!report.data.rows.length && (
        <p className="text-sm text-muted-foreground">No joined salespersons to report yet.</p>
      )}
    </section>
  );
}
export function AssignedHouseholds({ initialOwner }: { initialOwner?: string | undefined }) {
  const { activeOrg, isAdmin, hasPermission, session } = useWorkspace();
  const orgId = activeOrg.org_id;
  const [archived, setArchived] = useState(false);
  const broad = isAdmin || activeOrg.custom_role === "manager"; // Server always enforces the effective scope.
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [owner, setOwner] = useState(initialOwner ?? ""),
    [status, setStatus] = useState<OutreachStatus | "converted" | "">("");
  const [selected, setSelected] = useState<string[]>([]);
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [next, setNext] = useState<OutreachStatus>("not_contacted"),
    [note, setNote] = useState(""),
    [date, setDate] = useState("");
  const [activity, setActivity] = useState<ActivityInput["type"]>("call"),
    [outcome, setOutcome] = useState("Answered");
  const fetch = useServerFn(listSalesHouseholds),
    update = useServerFn(updateHouseholdOutreach),
    log = useServerFn(logLeadActivity);
  const refresh = useRefreshSales();
  const { data: members } = useOrgMembers(orgId);
  const query = useQuery({
    queryKey: ["sales-households", orgId, session.userId, page, search, owner, status],
    queryFn: () =>
      fetch({
        data: { orgId, page, search, ...(owner ? { owner } : {}), ...(status ? { status } : {}) },
      }),
    enabled: !archived,
    retry: false,
    refetchInterval: 30_000,
  });
  const mutation = useMutation({
    mutationFn: () =>
      update({
        data: {
          orgId,
          leadId: target!.id,
          status: next,
          note,
          ...(date ? { followup: `${date}T12:00:00Z` } : {}),
        },
      }),
    onSuccess: () => {
      setTarget(null);
      refresh();
      toast.success("Outreach updated.");
    },
    onError: (e) => toast.error(e.message),
  });
  const contact = useMutation({
    mutationFn: () =>
      log({ data: { orgId, leadId: target!.id, activity: { type: activity, outcome, note } } }),
    onSuccess: () => {
      refresh();
      toast.success("Activity recorded.");
    },
    onError: (e) => toast.error(e.message),
  });
  if (archived)
    return (
      <div className="space-y-3 p-4">
        <Button variant="outline" onClick={() => setArchived(false)}>
          Back to active households
        </Button>
        <ArchivedLeads orgId={orgId} preleads />
      </div>
    );
  return (
    <div className="space-y-4 p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {broad ? "Household assignments" : "My households"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Manage outreach, follow-ups and property estimates.
          </p>
        </div>
        {hasPermission("leads.delete") && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setArchived(true);
              setSelected([]);
            }}
          >
            Archived households
          </Button>
        )}
        <AssignHouseholds leadIds={selected} onDone={() => setSelected([])} />
        {hasPermission("leads.delete") && (
          <BulkActions
            orgId={orgId}
            targets={selected.map((id) => ({ kind: "lead", id }))}
            actions={["archive"]}
            onDone={() => setSelected([])}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          className="field max-w-sm"
          aria-label="Search households"
          placeholder="Search household name or address"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
            setSelected([]);
          }}
        />
        <select
          className="field max-w-xs"
          aria-label="Outreach status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as OutreachStatus | "converted" | "");
            setPage(1);
            setSelected([]);
          }}
        >
          <option value="">All outreach statuses</option>
          <option value="converted">Converted</option>
          {OUTREACH_STATUSES.map((x) => (
            <option key={x} value={x}>
              {OUTREACH_LABELS[x]}
            </option>
          ))}
        </select>
        {broad && (
          <select
            className="field max-w-xs"
            aria-label="Assigned salesperson"
            value={owner}
            onChange={(e) => {
              setOwner(e.target.value);
              setPage(1);
              setSelected([]);
            }}
          >
            <option value="">All owners</option>
            {members
              ?.filter((m) => m.status === "active")
              .map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name || m.email}
                </option>
              ))}
          </select>
        )}
      </div>
      {query.isPending ? (
        <p role="status">Loading households…</p>
      ) : query.isError ? (
        <p role="alert">{query.error.message}</p>
      ) : query.data.unavailable ? (
        <p>Apply migration 0026 to enable household tracking.</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {query.data.total} household(s) · Page {page}
          </p>
          {!query.data.rows.length && (
            <p className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
              No households match this view. An Admin can assign incoming inquiries or properties
              from Explorer.
            </p>
          )}
          {(isAdmin || hasPermission("leads.delete")) && !!query.data.rows.length && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={query.data.rows.every((r) => selected.includes(r.id))}
                onChange={(e) =>
                  setSelected(e.target.checked ? query.data.rows.map((r) => r.id) : [])
                }
              />
              Select this page
            </label>
          )}
          <div className="space-y-2">
            {query.data.rows.map((row) => (
              <article
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  {(isAdmin || hasPermission("leads.delete")) && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.name}`}
                      checked={selected.includes(row.id)}
                      onChange={(e) =>
                        setSelected((ids) =>
                          e.target.checked ? [...ids, row.id] : ids.filter((id) => id !== row.id),
                        )
                      }
                    />
                  )}
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold">{row.name}</h3>
                    <p className="break-words text-sm text-muted-foreground">{row.address}</p>
                    <p className="break-all text-xs text-muted-foreground">
                      {[row.email, row.phone].filter(Boolean).join(" · ")}
                    </p>
                    <p className="mt-2 flex items-center gap-2 text-xs">
                      <ProfileAvatar
                        name={row.owner.name}
                        path={row.owner.avatarPath}
                        className="size-5"
                      />
                      {row.owner.name}
                      <span className="rounded-full bg-muted px-2 py-1">
                        {!row.is_prelead
                          ? "Converted"
                          : OUTREACH_LABELS[row.outreach_status as OutreachStatus]}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {hasPermission("leads.edit") && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setTarget(row);
                        setNext(row.outreach_status as OutreachStatus);
                        setNote("");
                        setDate("");
                      }}
                    >
                      Record outreach
                    </Button>
                  )}
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/leads/$leadId" params={{ leadId: row.id }}>
                      Details & history
                    </Link>
                  </Button>
                  {row.is_prelead && hasPermission("proposals.view") && (
                    <Button size="sm" asChild>
                      <Link
                        to="/property-evaluation"
                        search={{ inquiry: row.id, from: "inquiries" }}
                      >
                        Open estimate
                      </Link>
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
          <div className="flex justify-between">
            <Button
              variant="outline"
              disabled={page === 1}
              onClick={() => {
                setPage((p) => p - 1);
                setSelected([]);
              }}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={page * 25 >= query.data.total}
              onClick={() => {
                setPage((p) => p + 1);
                setSelected([]);
              }}
            >
              Next
            </Button>
          </div>
        </>
      )}
      <Dialog
        open={!!target}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Outreach · {target?.name}</DialogTitle>
            <DialogDescription>
              Log successful contact separately from the current outreach status. Activity history
              preserves who performed each action.
            </DialogDescription>
          </DialogHeader>
          <label className="text-sm">
            Notes
            <textarea
              className="field mt-1"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <fieldset className="space-y-2 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">Log a contact attempt or visit</legend>
            <div className="flex gap-2">
              <select
                aria-label="Activity type"
                className="field"
                value={activity}
                onChange={(e) => {
                  const t = e.target.value as ActivityInput["type"];
                  setActivity(t);
                  setOutcome(ACTIVITY_OUTCOMES[t][0]);
                }}
              >
                {ACTIVITY_TYPES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <select
                aria-label="Activity outcome"
                className="field"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
              >
                {ACTIVITY_OUTCOMES[activity].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
            <Button variant="outline" disabled={contact.isPending} onClick={() => contact.mutate()}>
              Save activity
            </Button>
          </fieldset>
          <label className="text-sm">
            Current status
            <select
              className="field mt-1"
              value={next}
              onChange={(e) => setNext(e.target.value as OutreachStatus)}
            >
              {OUTREACH_STATUSES.map((x) => (
                <option key={x} value={x}>
                  {OUTREACH_LABELS[x]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Next follow-up (required for Follow-Up Required)
            <input
              type="date"
              className="field mt-1"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <Button
            disabled={mutation.isPending || (next === "follow_up" && !date)}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Saving…" : "Save status"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
