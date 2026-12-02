import { userErrorMessage } from "@/lib/user-error";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import {
  TURNKEY_PARTNERS,
  effectiveTurnkeyPartner,
  type InstallationAssignmentInput,
} from "@/lib/lead-installation";
import { updateLeadInstallationAssignment } from "@/lib/workflow.functions";
import type { LeadWorkflowRecord } from "@/lib/workflow.server";

export function LeadInstallationAssignment({
  orgId,
  leadId,
  workflow,
  canEdit,
}: {
  orgId: string;
  leadId: string;
  workflow: LeadWorkflowRecord;
  canEdit: boolean;
}) {
  const partner = effectiveTurnkeyPartner(workflow);
  const save = useServerFn(updateLeadInstallationAssignment);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (assignment: InstallationAssignmentInput) =>
      save({ data: { orgId, leadId, assignment } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["lead", orgId, leadId] });
      toast.success("Installation partner saved");
    },
    onError: (error) =>
      toast.error(userErrorMessage(error, "Couldn’t save the installation partner.")),
  });
  if (!partner && !workflow.installer) return null;
  return (
    <section className="rounded-xl border bg-card p-5" aria-label="Installation team">
      <h2 className="mb-4 font-semibold">Installation team</h2>
      <div className="grid gap-5 md:grid-cols-2">
        {partner && (
          <div className="space-y-2">
            <Label htmlFor={"partner-" + leadId}>Turnkey partner</Label>
            <select
              id={"partner-" + leadId}
              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={partner}
              disabled={!canEdit || mutation.isPending}
              onChange={(event) =>
                mutation.mutate({
                  turnkeyPartner: event.target.value as keyof typeof TURNKEY_PARTNERS,
                })
              }
            >
              {Object.entries(TURNKEY_PARTNERS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}
        {workflow.installer && (
          <div className="space-y-1 text-sm">
            <p className="text-muted-foreground">Assigned installer</p>
            <p className="font-medium">
              {workflow.installer.name}
              {workflow.installer.company ? " · " + workflow.installer.company : ""}
            </p>
            {workflow.installer.phone && <p>{workflow.installer.phone}</p>}
            {workflow.installer.email && <p className="break-all">{workflow.installer.email}</p>}
            {workflow.installer.license && (
              <p>License / registration: {workflow.installer.license}</p>
            )}
            {workflow.installer.scope && (
              <p className="whitespace-pre-wrap">{workflow.installer.scope}</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
