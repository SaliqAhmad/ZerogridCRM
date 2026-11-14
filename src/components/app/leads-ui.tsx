import { useWorkspace } from "./workspace";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { createLead } from "@/lib/leads.functions";
import { listMembers, type Member } from "@/lib/team.functions";
import { assignableMembers } from "@/lib/assignable-members";
import {
  LEAD_STATUSES,
  SERVICE_TYPES,
  leadInputSchema,
  type LeadInput,
  type LeadStatus,
} from "@/lib/schemas";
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
import { type CustomLeadStatusDefinition } from "@/lib/workflow";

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

/** Team members of the org, shared cache with the Team page. */
export function useOrgMembers(orgId: string) {
  const fetchMembers = useServerFn(listMembers);
  return useQuery({
    queryKey: ["members", orgId],
    queryFn: () => fetchMembers({ data: { orgId } }),
    select: (members) => assignableMembers(members),
    staleTime: 60_000,
  });
}

export function memberName(members: Member[] | undefined, userId: string | null) {
  if (!userId) return null;
  const m = members?.find((x) => x.user_id === userId);
  return m ? (m.full_name ?? m.email) : "Former member";
}

const UNASSIGNED = "__none__";

export function OwnerSelect({
  orgId,
  value,
  onChange,
  id,
  required = false,
  disabled = false,
}: {
  orgId: string;
  value: string;
  onChange: (v: string) => void;
  id?: string;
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
        <SelectValue placeholder={required ? "Choose an owner" : "Unassigned"} />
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
  const queryClient = useQueryClient();
  const create = useServerFn(createLead);

  const form = useForm<LeadInput>({
    // zod defaults make output props required while form inputs stay optional
    resolver: zodResolver(leadInputSchema) as unknown as Resolver<LeadInput>,

    defaultValues: {
      name: "",
      email: "",
      phone: "",
      address: "",
      service_type: "solar",
      status: "new",
      source: "manual",
      notes: "",
      assigned_to: isAdmin ? "" : session.userId,
    },
  });

  const mutation = useMutation({
    mutationFn: (values: LeadInput) => create({ data: { orgId, lead: values } }),
    onSuccess: () => {
      toast.success("Lead created");
      setOpen(false);
      form.reset();
      queryClient.invalidateQueries();
    },
    onError: () => toast.error("Could not create the lead"),
  });

  if (!hasPermission("leads.create")) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="bg-[#c6f279] text-[#0c2417] hover:bg-[#b6e968] font-semibold border border-[#b6e968] shadow-sm">
          New lead
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New lead</DialogTitle>
          <DialogDescription>Add a lead to this organization&apos;s pipeline.</DialogDescription>
        </DialogHeader>
        <form
          id="new-lead-form"
          className="space-y-4"
          onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
          noValidate
        >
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
                <p className="text-sm text-destructive">{form.formState.errors.email.message}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">Phone</Label>
              <Input id="phone" type="tel" maxLength={40} {...form.register("phone")} />
              {form.formState.errors.phone ? (
                <p className="text-sm text-destructive">{form.formState.errors.phone.message}</p>
              ) : null}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="address">Address</Label>
            <Input id="address" maxLength={300} {...form.register("address")} />
            {form.formState.errors.address ? (
              <p className="text-sm text-destructive">{form.formState.errors.address.message}</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label>Owner</Label>
            <OwnerSelect
              orgId={orgId}
              disabled={!isAdmin}
              value={isAdmin ? (form.watch("assigned_to") ?? "") : session.userId}
              onChange={(v) => form.setValue("assigned_to", v)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label>Service</Label>
              <Select
                defaultValue="solar"
                onValueChange={(v) => form.setValue("service_type", v as LeadInput["service_type"])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SERVICE_TYPES.map((s) => (
                    <SelectItem key={s} value={s} className="capitalize">
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select
                defaultValue="new"
                onValueChange={(v) => form.setValue("status", v as LeadStatus)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEAD_STATUSES.map((s) => (
                    <SelectItem key={s} value={s} className="capitalize">
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
            <Textarea id="notes" rows={3} {...form.register("notes")} />
          </div>
        </form>
        <DialogFooter>
          <Button type="submit" form="new-lead-form" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving…" : "Create lead"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
