import { OwnerSelect } from "./leads-ui";
import { formatCurrency } from "@/lib/active-org";
import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  archiveEvaluation,
  deleteArchivedEvaluation,
  getEvaluationActions,
  moveEvaluationToLeads,
} from "@/lib/evaluation-actions.functions";
import { leadInputSchema } from "@/lib/schemas";
import { DEFAULT_WORKFLOW_CONFIG, workflowOptions, type WorkflowType } from "@/lib/workflow";
import { getWorkflowSettings } from "@/lib/workflow.functions";
import { useWorkspace } from "./workspace";

export function EvaluationActions({
  orgId,
  id,
  kind,
  recordedOwner,
}: {
  orgId: string;
  id: string;
  kind: "intake" | "household";
  recordedOwner: string;
}) {
  const { hasPermission, isAdmin } = useWorkspace();
  const navigate = useNavigate();
  const canManage = hasPermission("inbox.qualify");
  const canCreate = hasPermission("leads.create");
  const canLink = hasPermission("leads.edit");
  const target = { id, kind };
  const client = useQueryClient();
  const read = useServerFn(getEvaluationActions);
  const archive = useServerFn(archiveEvaluation);
  const move = useServerFn(moveEvaluationToLeads);
  const remove = useServerFn(deleteArchivedEvaluation);
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [workflow, setWorkflow] = useState<WorkflowType | "">("general_rebates");
  const readWorkflow = useServerFn(getWorkflowSettings);
  const workflowConfig = useQuery({
    queryKey: ["workflow-settings", orgId],
    queryFn: () => readWorkflow({ data: { orgId } }),
    enabled: open,
  });
  const [assignedTo, setAssignedTo] = useState("");
  const [editedName, setEditedName] = useState<string | null>(null);
  const ownerName = recordedOwner.trim();
  const name = editedName ?? ownerName;
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const key = ["evaluation-actions", orgId, kind, id];
  const query = useQuery({
    queryKey: key,
    queryFn: () => read({ data: { orgId, target } }),
    retry: false,
  });
  const state = query.data;
  const deletion = useMutation({
    mutationFn: () => remove({ data: { orgId, target } }),
    onSuccess: async () => {
      setConfirmDelete(false);
      await navigate({ to: "/inbox", search: { view: "evaluations" } });
      client.removeQueries({ queryKey: ["evaluation-actions", orgId, kind, id], exact: true });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["property-evaluations", orgId] }),
        client.invalidateQueries({ queryKey: ["property-evaluation", orgId] }),
        client.invalidateQueries({ queryKey: ["household-estimates", orgId] }),
        client.invalidateQueries({ queryKey: ["workspace-search", orgId] }),
      ]);
      toast.success("Estimate permanently deleted");
    },
  });
  const changeArchive = useMutation({
    mutationFn: (archived: boolean) => archive({ data: { orgId, target, archived } }),
    onSuccess: async ({ archived }) => {
      client.setQueryData<typeof state>(key, (previous) => previous && { ...previous, archived });
      await client.invalidateQueries({ queryKey: ["property-evaluations", orgId] });
      toast.success(archived ? "Estimate archived" : "Estimate restored");
    },
  });
  const handoff = useMutation({
    mutationFn: (existingId?: string) => {
      if (!workflow) throw new Error("Choose a workflow.");
      if (!assignedTo) throw new Error("Assign an owner before moving to Leads.");
      // A contact name is only needed for new leads. Use a placeholder solely for validation
      // when staff are searching for an existing contact.
      const parsed = state?.inquiry
        ? null
        : leadInputSchema.safeParse({
            name: name.trim() || (existingId || !canCreate ? "Existing contact" : ""),
            email,
            phone,
            service_type: "hvac",
          });
      if (parsed && !parsed.success) throw new Error(parsed.error.issues[0]?.message);
      return move({
        data: {
          orgId,
          target,
          workflow,
          assignedTo,
          ...(parsed?.success ? { contact: parsed.data } : {}),
          ...(existingId ? { existingId } : {}),
        },
      });
    },
    onSuccess: (result) => {
      if ("leadId" in result) {
        client.setQueryData<typeof state>(
          key,
          (previous) => previous && { ...previous, leadId: result.leadId, inquiry: false },
        );
        setOpen(false);
        void client.invalidateQueries();
        toast.success("Estimate linked to Lead");
      }
    },
  });
  const matches = handoff.data && "matches" in handoff.data ? handoff.data.matches : [];
  const error = changeArchive.error ?? query.error;
  if (state?.unavailable)
    return (
      <p className="text-xs text-muted-foreground">Apply migration 0018 to manage estimates.</p>
    );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {state?.archived && (
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs">Archived</span>
        )}
        {isAdmin && state?.archived && (
          <Button
            size="sm"
            variant="outline"
            className="text-destructive"
            onClick={() => {
              deletion.reset();
              setConfirmDelete(true);
            }}
          >
            Delete permanently
          </Button>
        )}
        {state?.leadId && (
          <Button size="sm" asChild>
            <Link to="/leads/$leadId" params={{ leadId: state.leadId }}>
              Open Lead
            </Link>
          </Button>
        )}
        {canManage &&
          state &&
          !state.leadId &&
          !state.archived &&
          !state.needsUnit &&
          !state.inquiryArchived &&
          (state.inquiry || canCreate || canLink) && (
            <Button
              size="sm"
              onClick={() => {
                handoff.reset();
                setWorkflow("general_rebates");
                setAssignedTo(state?.assignedTo ?? "");
                setEditedName(null);
                setOpen(true);
              }}
            >
              Move to Leads
            </Button>
          )}
        {canManage && state && (
          <Button
            size="sm"
            variant="outline"
            disabled={changeArchive.isPending}
            onClick={() => changeArchive.mutate(!state.archived)}
          >
            {state.archived ? "Restore estimate" : "Archive estimate"}
          </Button>
        )}
      </div>
      <AlertDialog
        open={confirmDelete}
        onOpenChange={(open) => {
          if (!deletion.isPending) setConfirmDelete(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Permanently delete this estimate?</AlertDialogTitle>
            <AlertDialogDescription>
              The estimate and all its saved estimate versions will be deleted. Any linked Lead will
              remain in the CRM.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deletion.error && (
            <p role="alert" className="text-sm text-destructive">
              {deletion.error.message}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletion.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deletion.isPending}
              onClick={(event) => {
                event.preventDefault();
                deletion.mutate();
              }}
            >
              {deletion.isPending ? "Deleting…" : "Delete estimate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {state?.needsUnit && !state.archived && (
        <p className="text-xs text-muted-foreground">
          Save an estimate for the specific unit before moving it to Leads.
        </p>
      )}
      {state?.inquiryArchived && !state.leadId && (
        <p className="text-xs text-muted-foreground">The original inquiry is archived.</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!handoff.isPending) setOpen(value);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move to Leads</DialogTitle>
            <DialogDescription>
              {state?.inquiry
                ? "Convert the original inquiry and keep its notes and estimate history."
                : "Enter confirmed contact details. The CRM checks for a matching lead or inquiry before creating one."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              handoff.mutate(undefined);
            }}
          >
            {!state?.inquiry && (
              <>
                {canCreate && (
                  <div className="space-y-1">
                    <Label htmlFor="evaluation-contact-name">Contact name</Label>
                    <Input
                      id="evaluation-contact-name"
                      aria-describedby={ownerName ? "evaluation-contact-name-source" : undefined}
                      value={name}
                      onChange={(e) => {
                        setEditedName(e.target.value);
                        handoff.reset();
                      }}
                      maxLength={160}
                      disabled={handoff.isPending}
                    />
                    {ownerName && (
                      <p
                        id="evaluation-contact-name-source"
                        className="text-xs text-muted-foreground"
                      >
                        Prefilled from the property’s recorded owner. Edit if the contact is
                        different.
                      </p>
                    )}
                  </div>
                )}
                <div className="space-y-1">
                  <Label htmlFor="evaluation-contact-email">Email</Label>
                  <Input
                    id="evaluation-contact-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      handoff.reset();
                    }}
                    disabled={handoff.isPending}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="evaluation-contact-phone">Phone</Label>
                  <Input
                    id="evaluation-contact-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      handoff.reset();
                    }}
                    maxLength={40}
                    disabled={handoff.isPending}
                  />
                </div>
              </>
            )}
            <div className="space-y-1">
              <Label htmlFor="evaluation-lead-workflow">Workflow for new or converted leads</Label>
              <select
                id="evaluation-lead-workflow"
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={workflow}
                onChange={(e) => setWorkflow(e.target.value as WorkflowType | "")}
                required
                disabled={handoff.isPending}
              >
                <option value="">Choose workflow</option>
                {workflowOptions(workflowConfig.data ?? DEFAULT_WORKFLOW_CONFIG).map(
                  ({ id: type, name }) => (
                    <option key={type} value={type}>
                      {name}
                    </option>
                  ),
                )}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evaluation-lead-owner">
                Lead owner <span aria-hidden="true">*</span>
              </Label>
              <OwnerSelect
                id="evaluation-lead-owner"
                orgId={orgId}
                value={assignedTo}
                onChange={setAssignedTo}
                required
                disabled={!isAdmin || handoff.isPending}
              />
              <p className="text-xs text-muted-foreground">
                Required for new or converted leads. Linking an existing Lead preserves its current
                owner and workflow.
              </p>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3 text-sm">
              <p className="font-medium">
                Estimated project value:{" "}
                {state?.estimatedValue != null
                  ? formatCurrency(state.estimatedValue)
                  : "Not available yet"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Carried over from the saved installation estimate before incentives, or the existing
                inquiry value. Annual savings are not used as lead value.
              </p>
            </div>
            {matches.length > 0 && (
              <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border p-3">
                <p className="text-sm font-medium">Matching contacts</p>
                {matches.map((match) => (
                  <div
                    key={match.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      <p>{match.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {match.address || "Address unavailable"}
                        {match.archived ? " · Archived inquiry" : ""}
                      </p>
                    </div>
                    {canLink && !match.archived && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={handoff.isPending || !workflow || !assignedTo}
                        onClick={() => handoff.mutate(match.id)}
                      >
                        {match.isPrelead ? "Convert and link" : "Link Lead"}
                      </Button>
                    )}
                  </div>
                ))}
                {!canLink && (
                  <p className="text-xs text-muted-foreground">
                    Linking a match requires Leads edit permission.
                  </p>
                )}
              </div>
            )}
            {handoff.error && (
              <p role="alert" className="text-sm text-destructive">
                {handoff.error.message}
              </p>
            )}
            <DialogFooter>
              <Button
                type="submit"
                disabled={handoff.isPending || !workflow || !assignedTo || matches.length > 0}
              >
                {handoff.isPending
                  ? "Checking…"
                  : state?.inquiry
                    ? "Convert inquiry"
                    : canCreate
                      ? "Check and create Lead"
                      : "Find matching Lead"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
