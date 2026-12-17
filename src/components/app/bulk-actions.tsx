import { userErrorMessage } from "@/lib/user-error";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { bulkCrmAction } from "@/lib/bulk-actions.functions";
import { Button } from "@/components/ui/button";
import { countLabel } from "@/lib/count-label";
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
export type BulkTarget = { kind: "lead" | "household" | "intake" | "key" | "inquiry"; id: string };
export function BulkActions({
  orgId,
  targets,
  actions,
  onDone,
  compact = false,
  archiveLabel,
}: {
  compact?: boolean;
  orgId: string;
  targets: BulkTarget[];
  actions: ("archive" | "restore" | "delete")[];
  onDone: () => void;
  archiveLabel?: string;
}) {
  const toolbar = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState<"archive" | "restore" | "delete" | null>(null);
  const run = useServerFn(bulkCrmAction);
  const client = useQueryClient();
  const deletingInquiries = targets[0]?.kind === "inquiry";
  const mutation = useMutation({
    mutationFn: (action: "archive" | "restore" | "delete") =>
      run({ data: { orgId, action, targets } }),
    onSuccess: (r) => {
      if (deletingInquiries || archiveLabel) {
        toast.success(
          archiveLabel
            ? `${r.count} ${countLabel(r.count, "record")} moved to Recently deleted.`
            : `${r.count} ${countLabel(r.count, "inquiry", "inquiries")} moved to Deleted inquiries.`,
        );
        if (r.count < targets.length)
          toast.info("Some selected inquiries were already removed or are no longer available.");
      } else {
        toast.success(`${r.count} record(s) updated`);
      }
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
        "inbox-leads",
        "sales-households",
        "sales-performance",
        "property-evaluations",
        "property-evaluation",
        "household-estimates",
        "property-prospects",
        "property-assignments",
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
    onError: (e) =>
      toast.error(userErrorMessage(e, "We couldn’t complete the bulk action. Try again.")),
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
          variant={
            deletingInquiries || (action === "archive" && archiveLabel) ? "destructive" : "outline"
          }
          size="sm"
          disabled={mutation.isPending}
          onClick={() => setConfirm(action)}
        >
          {deletingInquiries
            ? "Delete selected"
            : action === "delete"
              ? "Delete permanently"
              : action === "archive"
                ? (archiveLabel ?? "Archive")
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
              {deletingInquiries
                ? `Delete ${targets.length} selected ${countLabel(targets.length, "inquiry", "inquiries")}?`
                : archiveLabel && confirm === "archive"
                  ? `Delete ${targets.length} selected ${countLabel(targets.length, "record")}?`
                  : `${confirm === "delete" ? "Permanently delete" : "Update"} ${targets.length} selected record(s)?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deletingInquiries
                ? "These records will be removed from Incoming inquiries. You can restore them from Deleted inquiries."
                : confirm === "delete"
                  ? "This cannot be undone. Archived estimates and their estimate history will be removed; linked Leads will be kept. For revoked keys, only the revoked key record and its rate-limit counters are removed. Audit history remains."
                  : confirm === "archive"
                    ? archiveLabel
                      ? "Move these records to Recently deleted. You can restore them later from Recently deleted."
                      : "Hide these records from active lists. Their data and history remain available for restoration."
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
              {deletingInquiries
                ? mutation.isPending
                  ? "Deleting…"
                  : "Delete inquiries"
                : mutation.isPending
                  ? "Updating…"
                  : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
