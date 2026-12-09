import { userErrorMessage } from "@/lib/user-error";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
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
export function ArchivedLeads({ orgId, preleads = false }: { orgId: string; preleads?: boolean }) {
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
    mutationFn: () => remove({ data: { orgId, ids: selected } }),
    onSuccess: ({ count }) => {
      setConfirmDelete(false);
      setSelected([]);
      toast.success(
        count === 1 ? "Deleted 1 archived inquiry." : `Deleted ${count} archived inquiries.`,
      );
      void client.invalidateQueries({ queryKey: ["archived-leads"] });
      void client.invalidateQueries({ queryKey: ["inbox"] });
      void client.invalidateQueries({ queryKey: ["household-sales"] });
    },
    onError: (error) => {
      toast.error(userErrorMessage(error, "Could not delete selected inquiries."));
    },
  });
  const canPermanentDelete = preleads && isAdmin && hasPermission("leads.delete");
  return (
    <section className="space-y-3 p-4 md:p-8">
      <h2 className="text-lg font-semibold">{preleads ? "Deleted inquiries" : "Archived leads"}</h2>
      <div className="flex flex-wrap items-center gap-2">
        <BulkActions
          orgId={orgId}
          targets={selected.map((id) => ({ kind: "lead", id }))}
          actions={["restore"]}
          onDone={() => setSelected([])}
        />
        {canPermanentDelete && (
          <Button
            size="sm"
            variant="destructive"
            disabled={!selected.length || deleteMutation.isPending}
            onClick={() => setConfirmDelete(true)}
          >
            Delete permanently
          </Button>
        )}
      </div>
      <Dialog open={confirmDelete} onOpenChange={(open) => !deleteMutation.isPending && setConfirmDelete(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Permanently delete {selected.length} archived {selected.length === 1 ? "inquiry" : "inquiries"}?</DialogTitle>
            <DialogDescription>
              This permanently removes the selected pre-leads and cannot be undone.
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
        <p role="status" className="flex items-center gap-2">
          <LoadingSpinner /> {preleads ? "Loading deleted inquiries…" : "Loading archived leads…"}
        </p>
      ) : query.isError ? (
        <p role="alert">{userErrorMessage(query.error, "We couldn’t load archived leads. Try again.")}</p>
      ) : (
        <>
          {!query.data.rows.length ? (
            <p>{preleads ? "No deleted inquiries." : "No archived leads."}</p>
          ) : (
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
          {query.data.rows.map((row) => (
            <label key={row.id} className="flex gap-3 rounded-lg border bg-card p-4">
              <input
                type="checkbox"
                checked={selected.includes(row.id)}
                onChange={(e) =>
                  setSelected((ids) =>
                    e.target.checked ? [...ids, row.id] : ids.filter((id) => id !== row.id),
                  )
                }
              />
              <span>
                <strong className="break-words">{row.name}</strong>
                <span className="block break-words text-sm text-muted-foreground">
                  {row.address}
                </span>
              </span>
            </label>
          ))}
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
