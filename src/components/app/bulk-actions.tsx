import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { bulkCrmAction } from "@/lib/bulk-actions.functions";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
export type BulkTarget = { kind: "lead" | "household" | "intake" | "key"; id: string };
export function BulkActions({
  orgId,
  targets,
  actions,
  onDone,
  compact = false,
}: {
  compact?: boolean;
  orgId: string;
  targets: BulkTarget[];
  actions: ("archive" | "restore" | "delete")[];
  onDone: () => void;
}) {
  const toolbar = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState<"archive" | "restore" | "delete" | null>(null);
  const run = useServerFn(bulkCrmAction);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (action: "archive" | "restore" | "delete") =>
      run({ data: { orgId, action, targets } }),
    onSuccess: (r) => {
      toast.success(`${r.count} record(s) updated`);
      const heading = (
        toolbar.current?.closest("section") ?? toolbar.current?.closest("main")
      )?.querySelector<HTMLElement>("h1,h2");
      setConfirm(null);
      onDone();
      if (heading)
        requestAnimationFrame(() => {
          heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
        });
      const onlyKeys = targets.every((target) => target.kind === "key");
      const families = [
        "leads",
        "archived-leads",
        "inbox-count",
        "sales-households",
        "sales-performance",
        "property-evaluations",
        "property-evaluation",
        "household-estimates",
        "property-prospects",
        "evaluation-actions",
        "dashboard",
        "api-keys",
        "workspace-notifications",
      ];
      void client.invalidateQueries({
        predicate: (q) =>
          onlyKeys
            ? q.queryKey[0] === "api-keys"
            : families.includes(String(q.queryKey[0])) || String(q.queryKey[0]).startsWith("task"),
      });
    },
    onError: (e) => toast.error(e.message),
  });
  if (!targets.length) return null;
  return (
    <div
      ref={toolbar}
      className={
        compact
          ? "inline-flex"
          : "sticky top-[var(--page-header-height,0px)] z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 shadow-sm"
      }
      aria-label="Selected records"
    >
      {!compact && <span className="mr-auto text-sm font-medium">{targets.length} selected</span>}
      {actions.map((action) => (
        <Button
          key={action}
          variant="outline"
          size="sm"
          disabled={mutation.isPending}
          onClick={() => setConfirm(action)}
        >
          {action === "delete"
            ? "Delete permanently"
            : action === "archive"
              ? "Archive"
              : "Restore"}
        </Button>
      ))}
      {!compact && (
        <>
          <Button size="sm" variant="ghost" onClick={onDone} disabled={mutation.isPending}>
            Clear selection
          </Button>
        </>
      )}
      <AlertDialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) setConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === "delete" ? "Permanently delete" : "Update"} {targets.length} selected
              record(s)?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "delete"
                ? "This cannot be undone. Archived estimates and their estimate history will be removed; linked Leads will be kept. For revoked keys, only the revoked key record and its rate-limit counters are removed. Audit history remains."
                : confirm === "archive"
                  ? "Hide these records from active lists. Their data and history remain available for restoration."
                  : "Return these records to the active list. Existing ownership and workflows are preserved."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={mutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (confirm) mutation.mutate(confirm);
              }}
            >
              {mutation.isPending ? "Updating…" : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
