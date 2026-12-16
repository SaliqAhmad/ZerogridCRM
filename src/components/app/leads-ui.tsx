import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { userErrorMessage } from "@/lib/user-error";
import { refreshLeadQueries } from "@/lib/lead-query-refresh";
import { useWorkspace } from "./workspace";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { AssigneeAvatars } from "@/components/app/assignee-avatars";
import { useRef, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { createLead, getNewLeadProperty } from "@/lib/leads.functions";
import { getWorkflowSettings } from "@/lib/workflow.functions";
import { ParcelAddressSearch } from "./parcel-address-search";
import type { AddressSuggestion } from "@/lib/parcels";
import { listAssignableMembers, type AssignableMember } from "@/lib/team.functions";
import { assignableMembers } from "@/lib/assignable-members";
import { manualLeadInputSchema, type ManualLeadInput } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { cn } from "@/lib/utils";
import { workflowOptions, type CustomLeadStatusDefinition } from "@/lib/workflow";

const STATUS_STYLES: Record<string, string> = {
  new: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
  contacted: "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30",
  qualified: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-500/30",
  quoted: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
  won: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
  lost: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
};

export function StatusBadge({
  status,
  customColor,
  leadStatuses,
}: {
  status: string;
  customColor?: string | undefined;
  leadStatuses?: CustomLeadStatusDefinition[] | undefined;
}) {
  const match = leadStatuses?.find((s) => s.id === status);
  const colorClass =
    customColor ??
    match?.color ??
    STATUS_STYLES[status] ??
    "bg-slate-500/15 text-slate-700 dark:text-slate-400 border-slate-500/30";
  const label = match?.name ?? status;

  return (
    <Badge variant="outline" className={cn("capitalize border font-medium text-xs", colorClass)}>
      {label}
    </Badge>
  );
}

/** Active identities for lead owners and task assignees. */
export function useOrgMembers(orgId: string, enabled = true) {
  const fetchMembers = useServerFn(listAssignableMembers);
  return useQuery({
    queryKey: ["members", orgId, "assignable"],
    enabled,
    queryFn: () => fetchMembers({ data: { orgId } }),
    select: (members) => assignableMembers(members),
    staleTime: 60_000,
  });
}

export function memberName(members: AssignableMember[] | undefined, userId: string | null) {
  if (!userId) return null;
  const m = members?.find((x) => x.user_id === userId);
  return m ? (m.full_name ?? m.email) : "Former member";
}

export function LeadOwnerAvatar({
  members,
  ownerId,
  empty = "Unassigned",
}: {
  members: AssignableMember[] | undefined;
  ownerId: string | null;
  empty?: string;
}) {
  if (!ownerId) return <span>{empty}</span>;
  const profile = members?.find((member) => member.user_id === ownerId);
  return (
    <AssigneeAvatars
      label="Owner"
      people={[
        {
          id: ownerId,
          name: (members && memberName(members, ownerId)) ?? "Team member",
          avatarPath: profile?.avatar_path,
        },
      ]}
    />
  );
}

const UNASSIGNED = "__none__";

export function OwnerSelect({
  orgId,
  value,
  onChange,
  id,
  currentOwnerLabel,
  required = false,
  disabled = false,
}: {
  orgId: string;
  value: string;
  onChange: (v: string) => void;
  id?: string;
  currentOwnerLabel?: string | undefined;
  required?: boolean;
  disabled?: boolean;
}) {
  const { data: members } = useOrgMembers(orgId);
  return (
    <Select
      required={required}
      disabled={disabled}
      value={value || (required ? "" : UNASSIGNED)}
      onValueChange={(v) => onChange(v === UNASSIGNED ? "" : v)}
    >
      <SelectTrigger id={id}>
        <SelectValue placeholder={required ? "Choose an owner" : "Unassigned"}>
          {currentOwnerLabel}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {!required && <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>}
        {(members ?? []).map((m) => (
          <SelectItem key={m.user_id} value={m.user_id}>
            <span className="inline-flex items-center gap-2">
              <ProfileAvatar
                name={m.full_name ?? m.email}
                path={m.avatar_path}
                className="size-5 text-xs"
              />
              {m.full_name ?? m.email}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function NewLeadDialog({ orgId }: { orgId: string }) {
  const { isAdmin, session, hasPermission } = useWorkspace();
  const [open, setOpen] = useState(false);
  const canSearch = hasPermission("inbox.view");
  const [details, setDetails] = useState(false);
  const searching = canSearch && !details;
  const [addressSearch, setAddressSearch] = useState("");
  const [workflow, setWorkflow] = useState("general_rebates");
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const lookupId = useRef(0);
  const queryClient = useQueryClient();
  const create = useServerFn(createLead);
  const lookup = useServerFn(getNewLeadProperty);
  const readWorkflows = useServerFn(getWorkflowSettings);
  const workflows = useQuery({
    queryKey: ["workflow-settings", orgId],
    queryFn: () => readWorkflows({ data: { orgId } }),
    enabled: open,
  });

  const form = useForm<ManualLeadInput>({
    // zod defaults make output props required while form inputs stay optional
    resolver: zodResolver(manualLeadInputSchema) as unknown as Resolver<ManualLeadInput>,

    defaultValues: {
      name: "",
      email: "",
      phone: "",
      address: "",
      notes: "",
      assigned_to: session.userId,
    },
  });

  function resetDraft() {
    lookupId.current++;
    setDetails(false);
    setAddressSearch("");
    setWorkflow("general_rebates");
    setLookingUp(false);
    setLookupError("");
    form.reset();
  }

  function stopLookup() {
    lookupId.current++;
    setLookingUp(false);
    setLookupError("");
  }

  function enterManually() {
    stopLookup();
    form.setValue("address", addressSearch.trim(), { shouldDirty: true });
    setDetails(true);
  }

  function changeProperty() {
    stopLookup();
    setAddressSearch(form.getValues("address") ?? "");
    form.resetField("name");
    form.resetField("estimated_value");
    form.clearErrors("address");
    mutation.reset();
    setDetails(false);
  }

  async function pickAddress(suggestion: AddressSuggestion) {
    const request = ++lookupId.current;
    setDetails(true);
    setAddressSearch(suggestion.text);
    form.setValue("address", suggestion.text, { shouldDirty: true });
    setLookingUp(true);
    setLookupError("");
    try {
      const property = await lookup({ data: { orgId, ...suggestion } });
      if (request !== lookupId.current) return;
      form.setValue("address", property?.address || suggestion.text, { shouldDirty: true });
      if (property?.name && !form.getValues("name"))
        form.setValue("name", property.name.slice(0, 160), { shouldDirty: true });
      if (property?.estimatedValue != null && !String(form.getValues("estimated_value") ?? "")) {
        form.setValue("estimated_value", property.estimatedValue, { shouldDirty: true });
      }
    } catch {
      if (request === lookupId.current)
        setLookupError(
          "Could not autofill property details. You can continue entering the lead manually below.",
        );
    } finally {
      if (request === lookupId.current) setLookingUp(false);
    }
  }

  const mutation = useMutation({
    mutationFn: async (values: ManualLeadInput) => {
      await create({ data: { orgId, lead: values, workflowType: workflow } });
      return orgId;
    },
    onSuccess: (createdOrgId) => {
      toast.success("Lead created");
      setOpen(false);
      resetDraft();
      void refreshLeadQueries(queryClient, createdOrgId, { kind: "create" });
    },
  });

  if (!hasPermission("leads.create")) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (mutation.isPending) return;
        if (next) {
          mutation.reset();
          form.reset({
            assigned_to: session.userId,
            name: "",
            email: "",
            phone: "",
            address: "",
            notes: "",
          });
        } else resetDraft();
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button className="bg-[#c6f279] text-[#0c2417] hover:bg-[#b6e968] font-semibold border border-[#b6e968] shadow-sm">
          New lead
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=closed]:slide-out-to-bottom">
        <div
          className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border sm:hidden"
          aria-hidden="true"
        />
        <DialogHeader className="shrink-0 border-b px-4 py-4 pr-14 text-left sm:px-6">
          <DialogTitle>New lead</DialogTitle>
          <DialogDescription>
            {searching
              ? "Select a property to fill in the lead details."
              : "Enter the lead contact details, owner, and workflow."}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          {searching ? (
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
              <Label htmlFor="parcel-search">Find property</Label>
              <ParcelAddressSearch
                orgId={orgId}
                inline
                value={addressSearch}
                placeholder="Search by street address and town…"
                onPick={(suggestion) => void pickAddress(suggestion)}
                onChange={setAddressSearch}
              />
              <Button type="button" variant="link" className="px-0" onClick={enterManually}>
                Enter details manually
              </Button>
            </div>
          ) : (
            <form
              id="new-lead-form"
              className="space-y-3 [&_input]:shadow-none [&_[role=combobox]]:shadow-none"
              onSubmit={form.handleSubmit((values) => {
                if (workflow && !lookingUp && !mutation.isPending) mutation.mutate(values);
              })}
              noValidate
            >
              <div className="space-y-2">
                {lookingUp && (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
                  >
                    <LoadingSpinner className="size-4 shrink-0" />
                    <span>Loading property details…</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="link"
                      className="ml-auto"
                      onClick={stopLookup}
                    >
                      Skip autofill
                    </Button>
                  </div>
                )}
                {lookupError && (
                  <p role="alert" className="text-sm text-destructive">
                    {lookupError}
                  </p>
                )}
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="address">Property address</Label>
                  {canSearch && (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="h-auto p-0"
                      disabled={mutation.isPending}
                      onClick={changeProperty}
                    >
                      Change property
                    </Button>
                  )}
                </div>
                <Input
                  id="address"
                  maxLength={300}
                  autoFocus
                  {...form.register("address", { onChange: stopLookup })}
                />
                {form.formState.errors.address ? (
                  <p className="text-sm text-destructive">
                    {form.formState.errors.address.message}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" maxLength={160} {...form.register("name")} />
                {form.formState.errors.name ? (
                  <p className="text-sm text-destructive">{form.formState.errors.name.message}</p>
                ) : null}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" type="email" maxLength={255} {...form.register("email")} />
                  {form.formState.errors.email ? (
                    <p className="text-sm text-destructive">
                      {form.formState.errors.email.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phone">Phone</Label>
                  <Input id="phone" type="tel" maxLength={40} {...form.register("phone")} />
                  {form.formState.errors.phone ? (
                    <p className="text-sm text-destructive">
                      {form.formState.errors.phone.message}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-lead-owner">Owner</Label>
                <OwnerSelect
                  orgId={orgId}
                  id="new-lead-owner"
                  currentOwnerLabel={
                    !isAdmin || form.watch("assigned_to") === session.userId
                      ? session.fullName || session.email
                      : undefined
                  }
                  disabled={!isAdmin}
                  required
                  value={isAdmin ? form.watch("assigned_to") || session.userId : session.userId}
                  onChange={(v) => form.setValue("assigned_to", v)}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="new-lead-workflow">Workflow</Label>
                  <Select
                    value={workflow}
                    required
                    disabled={workflows.isPending || workflows.isError || mutation.isPending}
                    onValueChange={setWorkflow}
                  >
                    <SelectTrigger id="new-lead-workflow">
                      <SelectValue placeholder="Choose a workflow" />
                    </SelectTrigger>
                    <SelectContent>
                      {workflows.data &&
                        workflowOptions(workflows.data).map((option) => (
                          <SelectItem key={option.id} value={option.id}>
                            {option.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {workflows.isError && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void workflows.refetch()}
                    >
                      Retry loading workflows
                    </Button>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="estimated_value">Est. value</Label>
                  <Input
                    id="estimated_value"
                    type="number"
                    min={0}
                    {...form.register("estimated_value")}
                  />
                  {form.formState.errors.estimated_value ? (
                    <p className="text-sm text-destructive">
                      {form.formState.errors.estimated_value.message}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="notes">Notes</Label>
                <Textarea id="notes" rows={3} maxLength={4000} {...form.register("notes")} />
                {form.formState.errors.notes && (
                  <p className="text-sm text-destructive">{form.formState.errors.notes.message}</p>
                )}
              </div>
              {mutation.isError && (
                <p
                  role="alert"
                  className="rounded-md border border-destructive/30 p-3 text-sm text-destructive"
                >
                  {userErrorMessage(
                    mutation.error,
                    "We couldn’t save the lead. Check the details and try again.",
                  )}
                </p>
              )}
            </form>
          )}
        </div>
        {!searching && (
          <DialogFooter className="shrink-0 border-t bg-card px-4 py-3 sm:px-6 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Button
              type="submit"
              form="new-lead-form"
              className="min-h-11 w-full sm:w-auto"
              disabled={mutation.isPending || lookingUp || !workflow}
            >
              {mutation.isPending ? "Saving…" : "Create lead"}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
