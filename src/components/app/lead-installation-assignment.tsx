import { userErrorMessage } from "@/lib/user-error";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(
    workflow.installer ?? {
      name: "",
      company: "",
      email: "",
      phone: "",
      license: "",
      scope: "",
    },
  );
  const save = useServerFn(updateLeadInstallationAssignment);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (assignment: InstallationAssignmentInput) =>
      save({ data: { orgId, leadId, assignment } }),
    onSuccess: () => {
      setEditing(false);
      void client.invalidateQueries({ queryKey: ["lead", orgId, leadId] });
      toast.success("Installation assignment saved");
    },
    onError: (error) =>
      toast.error(userErrorMessage(error, "We couldn’t save the installation assignment. Try again.")),
  });
  if (!workflow.workflow_type) return null;
  return (
    <section className="rounded-xl border bg-card p-5" aria-label="Installation team">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Installation team</h2>
          <p className="text-sm text-muted-foreground">
            Partner and installer for this lead. Stage progression stays separate.
          </p>
        </div>
        {canEdit && !editing && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setDraft(
                workflow.installer ?? {
                  name: "",
                  company: "",
                  email: "",
                  phone: "",
                  license: "",
                  scope: "",
                },
              );
              setEditing(true);
            }}
          >
            {workflow.installer ? "Edit installer" : "Assign installer"}
          </Button>
        )}
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        {partner && (
          <div className="space-y-2">
            <Label htmlFor={`partner-${leadId}`}>Turnkey partner</Label>
            <select
              id={`partner-${leadId}`}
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
            <p className="text-xs text-muted-foreground">
              Energy Hero is the default. Assign the partner before the document handoff.
            </p>
          </div>
        )}
        {!editing && (
          <div className="space-y-1 text-sm">
            <p className="text-muted-foreground">Assigned installer</p>
            {workflow.installer ? (
              <>
                <p className="font-medium">
                  {workflow.installer.name}
                  {workflow.installer.company ? ` · ${workflow.installer.company}` : ""}
                </p>
                {workflow.installer.phone && <p>{workflow.installer.phone}</p>}
                {workflow.installer.email && (
                  <p className="break-all">{workflow.installer.email}</p>
                )}
                {workflow.installer.license && (
                  <p>License / registration: {workflow.installer.license}</p>
                )}
                {workflow.installer.scope && (
                  <p className="whitespace-pre-wrap">{workflow.installer.scope}</p>
                )}
              </>
            ) : (
              <p>No installer assigned</p>
            )}
          </div>
        )}
      </div>
      {editing && (
        <form
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate({ installer: draft });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                ["name", "Installer name", "text"],
                ["company", "Company", "text"],
                ["email", "Email", "email"],
                ["phone", "Phone", "tel"],
                ["license", "License / registration reference", "text"],
                ["scope", "Installation scope / notes", "text"],
              ] as const
            ).map(([key, label, type]) => (
              <div key={key} className="space-y-1.5">
                <Label htmlFor={`installer-${key}`}>
                  {label}
                  {key === "name" ? " *" : ""}
                </Label>
                <Input
                  id={`installer-${key}`}
                  type={type}
                  required={key === "name"}
                  value={draft[key]}
                  maxLength={
                    key === "scope"
                      ? 500
                      : key === "phone"
                        ? 50
                        : key === "company"
                          ? 160
                          : key === "email"
                            ? 254
                            : 120
                  }
                  onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save installer"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
            {workflow.installer && (
              <Button
                type="button"
                variant="outline"
                disabled={mutation.isPending}
                onClick={() => mutation.mutate({ installer: null })}
              >
                Unassign installer
              </Button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
