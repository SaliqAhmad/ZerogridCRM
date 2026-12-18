import { formatBusinessDate } from "@/lib/crm-time";
import {
  preLeadEstimateGenerationEnabled,
  preLeadEstimatePausedMessage,
} from "@/lib/prelead-estimates";
import { userErrorMessage } from "@/lib/user-error";
import { PreLeadLoading } from "./prelead-feedback";
import { BulkActions } from "./bulk-actions";
import { useWorkspace } from "./workspace";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ListSkeleton } from "@/components/ui/skeleton";
import { listPropertyEvaluations } from "@/lib/property-evaluation.functions";

export function PropertyEvaluationList({ orgId }: { orgId: string }) {
  const { hasPermission, isAdmin } = useWorkspace();
  const canArchive = hasPermission("inbox.qualify") && hasPermission("proposals.view");
  const [selected, setSelected] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [archived, setArchived] = useState(false);
  const list = useServerFn(listPropertyEvaluations);
  const query = useQuery({
    queryKey: ["property-evaluations", orgId, page, archived],
    queryFn: () => list({ data: { orgId, page, archived } }),
    retry: false,
  });
  const rows = query.data?.rows ?? [];
  return (
    <section className="mx-auto max-w-7xl space-y-4 px-3 pb-8 pt-4 md:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Property estimates</h2>
        <div
          className="flex gap-1 rounded-lg border border-border bg-card p-1"
          role="group"
          aria-label="Estimate status"
        >
          <Button
            size="sm"
            variant={!archived ? "default" : "outline"}
            aria-pressed={!archived}
            onClick={() => {
              setArchived(false);
              setPage(1);
              setSelected([]);
            }}
          >
            Active
          </Button>
          <Button
            size="sm"
            variant={archived ? "default" : "outline"}
            aria-pressed={archived}
            onClick={() => {
              setArchived(true);
              setPage(1);
              setSelected([]);
            }}
          >
            Archived
          </Button>
        </div>
      </div>
      {!preLeadEstimateGenerationEnabled && (
        <p role="status" className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          {preLeadEstimatePausedMessage} Saved estimates are available to view.
        </p>
      )}
      <BulkActions
        orgId={orgId}
        targets={rows
          .filter((r) => selected.includes(r.id))
          .map((r) => ({ kind: r.status === "pending" ? "intake" : "household", id: r.id }))}
        actions={archived ? (isAdmin ? ["restore", "delete"] : ["restore"]) : ["archive"]}
        onDone={() => setSelected([])}
      />
      {canArchive && !!rows.length && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={rows.every((r) => selected.includes(r.id))}
            onChange={(e) => setSelected(e.target.checked ? rows.map((r) => r.id) : [])}
          />
          Select this page
        </label>
      )}
      {(query.isPending || (query.isFetching && query.isError)) &&
        (query.fetchStatus === "paused" ? (
          <PreLeadLoading title="Loading estimates…" paused />
        ) : (
          <ListSkeleton rows={4} message="Loading estimates…" />
        ))}
      {query.isError && !query.isFetching && (
        <div className="space-y-2" role="alert">
          <p>{userErrorMessage(query.error, "We couldn’t load the evaluations. Try again.")}</p>
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {query.data?.unavailable && (
        <p role="status">
          {archived
            ? "Apply migration 0018 to view archived estimates."
            : "Apply migration 0017 to enable the estimate queue."}
        </p>
      )}
      {query.isSuccess && !query.data.unavailable && rows.length === 0 && (
        <div className="rounded-lg border border-dashed border-border bg-card p-8 text-center">
          <p className="font-medium">
            {page > 1
              ? "No estimates on this page"
              : archived
                ? "No archived estimates"
                : "No active estimates"}
          </p>
          {preLeadEstimateGenerationEnabled && !archived && page === 1 && (
            <p className="mt-1 text-sm text-muted-foreground">
              Start an estimate from a property or an incoming inquiry.
            </p>
          )}
          {preLeadEstimateGenerationEnabled && !archived && page === 1 && (
            <Button size="sm" variant="outline" asChild className="mt-4">
              <Link to="/inbox" search={{ view: isAdmin ? "discover" : "properties" }}>
                Find a property
              </Link>
            </Button>
          )}
        </div>
      )}
      {rows.length > 0 && (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center gap-1">
              {canArchive && (
                <input
                  className="ml-4"
                  type="checkbox"
                  aria-label={`Select ${row.address || row.label || "estimate"}`}
                  checked={selected.includes(row.id)}
                  onChange={(e) =>
                    setSelected((ids) =>
                      e.target.checked ? [...ids, row.id] : ids.filter((id) => id !== row.id),
                    )
                  }
                />
              )}
              <Link
                to="/property-evaluation"
                search={
                  row.status === "pending"
                    ? { intake: row.id, from: "evaluations" }
                    : { household: row.id, from: "evaluations" }
                }
                className="grid min-w-0 flex-1 items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-muted/40 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9rem_auto]"
              >
                <div className="min-w-0">
                  <p className="break-words font-medium">
                    {row.address || row.label || "Address needed"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {[row.town, row.address ? row.label : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <p className="break-words text-sm">{row.system || "System to be estimated"}</p>
                <div className="flex items-center gap-2 sm:block">
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                    {row.status === "pending"
                      ? "Pending"
                      : row.status === "needs_review"
                        ? "Needs review"
                        : "Completed"}
                  </span>
                  <time
                    className="mt-1 block text-xs text-muted-foreground"
                    dateTime={row.updated_at}
                  >
                    {formatBusinessDate(row.updated_at)}
                  </time>
                </div>
                <ArrowRight className="hidden size-4 text-muted-foreground sm:block" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {(page > 1 || (query.data?.total ?? 0) > 20) && (
        <div className="flex justify-between">
          <Button
            size="sm"
            variant="outline"
            disabled={page === 1}
            onClick={() => {
              setPage(page - 1);
              setSelected([]);
            }}
          >
            Previous
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={page * 20 >= (query.data?.total ?? 0)}
            onClick={() => {
              setPage(page + 1);
              setSelected([]);
            }}
          >
            Next
          </Button>
        </div>
      )}
    </section>
  );
}
