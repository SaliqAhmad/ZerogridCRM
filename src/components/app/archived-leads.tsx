import { formatBusinessDate, formatBusinessTimestamp } from "@/lib/crm-time";
import { ArrowLeft, MapPin, Mail, Phone } from "lucide-react";
import { countLabel } from "@/lib/count-label";
import { userErrorMessage } from "@/lib/user-error";
import { ListSkeleton } from "@/components/ui/skeleton";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { deleteArchivedPreLeads, listArchivedLeads } from "@/lib/bulk-actions.functions";
import { BulkActions } from "./bulk-actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useWorkspace } from "./workspace";
export function ArchivedLeads({
  orgId,
  preleads = false,
  householdArchive = false,
  onBack,
  backLabel = "Back",
}: {
  orgId: string;
  preleads?: boolean;
  householdArchive?: boolean;
  onBack?: () => void;
  backLabel?: string;
}) {
  const { hasPermission, isAdmin } = useWorkspace();
  const client = useQueryClient();
  const [page, setPage] = useState(1),
    [selected, setSelected] = useState<string[]>([]),
    [confirmDelete, setConfirmDelete] = useState(false);
  const read = useServerFn(listArchivedLeads);
  const remove = useServerFn(deleteArchivedPreLeads);
  const query = useQuery({
    queryKey: ["archived-leads", orgId, page, preleads],
    queryFn: () => read({ data: { orgId, page, preleads } }),
    retry: false,
  });
  const deleteMutation = useMutation({
    mutationFn: () => remove({ data: { orgId, ids: selected, preleads } }),
    onSuccess: ({ count }) => {
      setConfirmDelete(false);
      setSelected([]);
      toast.success(
        `Permanently deleted ${count} ${countLabel(count, preleads ? "pre-lead" : "lead")}.`,
      );
      void client.invalidateQueries({ queryKey: ["archived-leads"] });
      void client.invalidateQueries({ queryKey: ["inbox"] });
      void client.invalidateQueries({ queryKey: ["sales-households"] });
      void client.invalidateQueries({ queryKey: ["leads"] });
      void client.invalidateQueries({ queryKey: ["dashboard"] });
      void client.invalidateQueries({ queryKey: ["proposals"] });
    },
    onError: (error) => {
      toast.error(userErrorMessage(error, "Could not delete selected records."));
    },
  });
  const canPermanentDelete = isAdmin && hasPermission("leads.delete");
  return (
    <section
      className={onBack ? "mx-auto max-w-7xl space-y-4 p-4 pb-20 md:p-5" : "space-y-4 p-4 md:p-8"}
    >
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col items-start gap-2">
          {onBack && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 px-2.5 text-xs"
              onClick={onBack}
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              {backLabel}
            </Button>
          )}
          <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">
            {householdArchive ? "Archive" : preleads ? "Recently Deleted" : "Archived leads"}
          </h2>
        </div>
        {(selected.length > 0 || canPermanentDelete) && (
          <div className="flex flex-wrap items-center gap-2">
            {selected.length > 0 && (
              <BulkActions
                compact
                orgId={orgId}
                targets={selected.map((id) => ({ kind: "lead", id }))}
                actions={["restore"]}
                onDone={() => setSelected([])}
              />
            )}
            {canPermanentDelete && selected.length > 0 && (
              <Button
                size="sm"
                variant="destructive"
                className="h-8 px-2.5 text-xs"
                disabled={deleteMutation.isPending}
                onClick={() => setConfirmDelete(true)}
              >
                Delete permanently ({selected.length})
              </Button>
            )}
          </div>
        )}
      </header>
      <Dialog
        open={confirmDelete}
        onOpenChange={(open) => !deleteMutation.isPending && setConfirmDelete(open)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Permanently delete {selected.length}{" "}
              {countLabel(selected.length, preleads ? "pre-lead" : "lead")}?
            </DialogTitle>
            <DialogDescription>
              This permanently removes the selected records and their linked proposals, tasks,
              notes, and activity. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {query.isPending ? (
        <ListSkeleton
          rows={4}
          message={
            householdArchive
              ? "Loading archive…"
              : preleads
                ? "Loading recently deleted…"
                : "Loading archived leads…"
          }
        />
      ) : query.isError ? (
        <p role="alert">
          {userErrorMessage(query.error, "We couldn’t load archived leads. Try again.")}
        </p>
      ) : (
        <>
          {!query.data.rows.length ? (
            <p className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
              {householdArchive
                ? "No archived households."
                : preleads
                  ? "No recently deleted pre-leads."
                  : "No archived leads."}
            </p>
          ) : (
            <div className="flex items-center justify-between gap-2 px-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={query.data.rows.every((r) => selected.includes(r.id))}
                  onChange={(e) =>
                    setSelected(e.target.checked ? query.data.rows.map((r) => r.id) : [])
                  }
                />
                Select this page
              </label>
              <span className="text-xs tabular-nums text-muted-foreground">
                {selected.length > 0 ? `${selected.length} selected · ` : ""}
                {query.data.total.toLocaleString()} {query.data.total === 1 ? "item" : "items"}
              </span>
            </div>
          )}
          <div className="space-y-2">
            {query.data.rows.map((row) => {
              return (
                <div
                  key={row.id}
                  className="flex items-start gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs transition-colors hover:border-border/80"
                >
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 accent-primary"
                    aria-label={`Select ${row.name}`}
                    checked={selected.includes(row.id)}
                    onChange={(e) =>
                      setSelected((ids) =>
                        e.target.checked ? [...ids, row.id] : ids.filter((id) => id !== row.id),
                      )
                    }
                  />
                  <span
                    className={`grid min-w-0 flex-1 gap-3 sm:gap-5 ${householdArchive && row.lost_reason?.trim() ? "sm:grid-cols-2" : ""}`}
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <strong className="break-words text-sm font-semibold">
                          {row.propertyOwner || row.name}
                        </strong>
                        {householdArchive && (
                          <span className="rounded-full border bg-muted/50 px-2 py-0.5 text-xs font-medium text-muted-foreground">
                            Archived
                          </span>
                        )}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
                        {row.address && (
                          <span className="inline-flex min-w-0 items-center gap-1 break-words">
                            <MapPin className="size-3.5 shrink-0" />
                            {row.address}
                          </span>
                        )}
                        {householdArchive && row.email && (
                          <a
                            href={`mailto:${row.email}`}
                            className="inline-flex items-center gap-1 break-all hover:text-foreground hover:underline"
                          >
                            <Mail className="size-3.5 shrink-0" aria-hidden="true" />
                            {row.email}
                          </a>
                        )}
                        {householdArchive && row.phone && (
                          <a
                            href={`tel:${row.phone}`}
                            className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
                          >
                            <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                            {row.phone}
                          </a>
                        )}
                      </span>
                    </span>
                    {householdArchive && row.lost_reason?.trim() && (
                      <span className="min-w-0 rounded-lg bg-muted/50 px-3 py-2">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          Archive reason
                        </span>
                        <span className="mt-1 block whitespace-pre-wrap break-words text-sm font-medium text-foreground">
                          {row.lost_reason}
                        </span>
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-right text-xs text-muted-foreground">
                    <span className="block text-[11px]">
                      {householdArchive ? "Archived" : "Deleted"}
                    </span>
                    {row.deleted_at && (
                      <time
                        dateTime={row.deleted_at}
                        title={formatBusinessTimestamp(row.deleted_at)}
                        className="mt-0.5 block font-medium tabular-nums text-foreground"
                      >
                        {formatBusinessDate(row.deleted_at)}
                      </time>
                    )}
                  </span>
                </div>
              );
            })}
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
    </section>
  );
}
