import { useOrgMembers, memberName } from "@/components/app/use-org-members";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { userErrorMessage } from "@/lib/user-error";
import { refreshLeadQueries } from "@/lib/lead-query-refresh";
import { useWorkspace } from "./workspace";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { AssigneeAvatars } from "@/components/app/assignee-avatars";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, MapPin, PencilLine, Search } from "lucide-react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { createLead, getNewLeadProperty } from "@/lib/leads.functions";
import { getWorkflowSettings } from "@/lib/workflow.functions";
import { ParcelAddressSearch } from "./parcel-address-search";
import type { AddressSuggestion } from "@/lib/parcels";
import { type AssignableMember } from "@/lib/team.functions";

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

const newLeadMobileQuery = "(max-width: 639px)";

function subscribeToNewLeadViewport(notify: () => void) {
  const media = window.matchMedia(newLeadMobileQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

function isNewLeadMobileViewport() {
  return window.matchMedia(newLeadMobileQuery).matches;
}

const serverNewLeadViewport = () => false;

export function NewLeadDialog({
  orgId,
  dashboardMobile = false,
}: {
  orgId: string;
  dashboardMobile?: boolean;
}) {
  const { isAdmin, session, hasPermission } = useWorkspace();
  const mobileViewport = useSyncExternalStore(
    subscribeToNewLeadViewport,
    isNewLeadMobileViewport,
    serverNewLeadViewport,
  );
  const [open, setOpen] = useState(false);
  const canSearch = hasPermission("inbox.view");
  const [details, setDetails] = useState(false);
  const [pickedProperty, setPickedProperty] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    if (!dashboardMobile || !open || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const media = window.matchMedia(newLeadMobileQuery);
    const clear = (sheet: HTMLDivElement) => {
      sheet.style.removeProperty("bottom");
      sheet.style.removeProperty("max-height");
    };
    let lastSheet: HTMLDivElement | null = null;
    const sync = () => {
      const sheet = sheetRef.current;
      if (!sheet) return;
      if (lastSheet && lastSheet !== sheet) clear(lastSheet);
      lastSheet = sheet;
      const inset = window.innerHeight - viewport.height - viewport.offsetTop;
      if (!media.matches || viewport.scale !== 1 || inset < 75) {
        clear(sheet);
        return;
      }
      // Override the shared draggable sheet bounds only while a mobile keyboard covers them.
      sheet.style.setProperty("bottom", String(Math.round(inset)) + "px", "important");
      sheet.style.setProperty(
        "max-height",
        String(Math.floor(viewport.height)) + "px",
        "important",
      );
    };
    const frame = window.requestAnimationFrame(sync);
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    media.addEventListener("change", sync);
    return () => {
      window.cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      media.removeEventListener("change", sync);
      if (lastSheet) clear(lastSheet);
    };
  }, [dashboardMobile, open]);

  useEffect(() => {
    if (!dashboardMobile || !open || !pickedProperty) return;
    if (!window.matchMedia(newLeadMobileQuery).matches) return;
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    summaryRef.current?.focus({ preventScroll: true });
  }, [dashboardMobile, open, pickedProperty]);

  function resetDraft() {
    setPickedProperty(false);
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
    setPickedProperty(false);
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
    if (dashboardMobile) setPickedProperty(true);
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
      <DialogContent
        ref={dashboardMobile ? sheetRef : undefined}
        onOpenAutoFocus={
          dashboardMobile
            ? (event) => {
                if (!window.matchMedia(newLeadMobileQuery).matches || !headingRef.current) return;
                event.preventDefault();
                headingRef.current.focus({ preventScroll: true });
              }
            : undefined
        }
        className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=closed]:slide-out-to-bottom"
      >
        <div
          className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border sm:hidden"
          aria-hidden="true"
        />
        <DialogHeader className="shrink-0 border-b px-4 py-4 pr-14 text-left sm:px-6">
          <DialogTitle
            ref={dashboardMobile ? headingRef : undefined}
            tabIndex={dashboardMobile ? -1 : undefined}
            className={dashboardMobile ? "max-sm:text-xl max-sm:leading-tight" : undefined}
          >
            New lead
          </DialogTitle>
          <DialogDescription>
            <span className={dashboardMobile ? "max-sm:hidden" : undefined}>
              {searching
                ? "Select a property to fill in the lead details."
                : "Enter the lead contact details, owner, and workflow."}
            </span>
            {dashboardMobile && (
              <span className="hidden max-sm:inline">
                {searching
                  ? "Search for an address to fill in property details."
                  : "Add the contact details and choose a workflow."}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>
        <div
          ref={dashboardMobile ? bodyRef : undefined}
          className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
        >
          {searching ? (
            <div
              className={cn(
                "space-y-1.5 rounded-lg border bg-muted/20 p-3",
                dashboardMobile &&
                  "max-sm:space-y-2.5 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:[&_[role=option]]:min-h-12 max-sm:[&_[role=option]]:px-3 max-sm:[&_[role=option]]:text-sm",
              )}
            >
              <Label htmlFor="parcel-search">Find property</Label>
              <div
                className={cn(
                  "relative",
                  dashboardMobile &&
                    "max-sm:[&_[role=combobox]+button]:top-0 max-sm:[&_[role=combobox]+button]:bottom-auto max-sm:[&_[role=combobox]+button]:my-0 max-sm:[&_[role=combobox]+button]:h-12",
                )}
              >
                {dashboardMobile && (
                  <Search
                    className="pointer-events-none absolute top-3.5 left-3.5 z-10 hidden size-5 text-muted-foreground max-sm:block"
                    aria-hidden="true"
                  />
                )}
                <ParcelAddressSearch
                  orgId={orgId}
                  inline
                  value={addressSearch}
                  placeholder={
                    dashboardMobile && mobileViewport
                      ? "Street address and town"
                      : "Search by street address and town."
                  }
                  inputClassName={
                    dashboardMobile
                      ? "max-sm:h-12 max-sm:rounded-xl max-sm:bg-background max-sm:pl-11 max-sm:text-base"
                      : undefined
                  }
                  onPick={(suggestion) => void pickAddress(suggestion)}
                  onChange={setAddressSearch}
                />
              </div>
              {dashboardMobile && (
                <div className="hidden border-t pt-3 max-sm:block">
                  <button
                    type="button"
                    onClick={enterManually}
                    aria-labelledby="new-lead-manual-label"
                    aria-describedby="new-lead-manual-help"
                    className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-xl border bg-muted/30 px-3 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:bg-muted"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-background text-primary">
                      <PencilLine className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span id="new-lead-manual-label" className="block text-sm font-semibold">
                        Enter details manually
                      </span>
                      <span
                        id="new-lead-manual-help"
                        className="block text-xs text-muted-foreground"
                      >
                        Use this if you can’t find the property.
                      </span>
                    </span>
                    <ArrowRight
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </button>
                </div>
              )}
              <Button
                type="button"
                variant="link"
                className={cn("px-0", dashboardMobile && "max-sm:hidden")}
                onClick={enterManually}
              >
                Enter details manually
              </Button>
            </div>
          ) : (
            <form
              id="new-lead-form"
              className={cn(
                "space-y-3 [&_input]:shadow-none [&_[role=combobox]]:shadow-none",
                dashboardMobile &&
                  "max-sm:space-y-4 max-sm:[&_input]:min-h-11 max-sm:[&_input]:text-base max-sm:[&_textarea]:text-base max-sm:[&_[role=combobox]]:min-h-11",
              )}
              onSubmit={form.handleSubmit((values) => {
                if (workflow && !lookingUp && !mutation.isPending) mutation.mutate(values);
              })}
              noValidate
            >
              <div className="space-y-2">
                {dashboardMobile && pickedProperty && (
                  <div
                    ref={summaryRef}
                    tabIndex={-1}
                    className="hidden items-center gap-3 rounded-xl border bg-muted/30 p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:flex"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-primary">
                      <MapPin className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-muted-foreground">Selected property</p>
                      <p className="break-words text-sm font-semibold">{form.watch("address")}</p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-11 shrink-0 px-2"
                      aria-label="Change property"
                      disabled={mutation.isPending}
                      onClick={changeProperty}
                    >
                      Change
                    </Button>
                  </div>
                )}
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
                <div
                  className={cn(
                    "flex items-center justify-between gap-2",
                    dashboardMobile && pickedProperty && "max-sm:hidden",
                  )}
                >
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
                  className={dashboardMobile && pickedProperty ? "max-sm:hidden" : undefined}
                  autoFocus={
                    !dashboardMobile ||
                    !pickedProperty ||
                    (typeof window !== "undefined" &&
                      !window.matchMedia(newLeadMobileQuery).matches)
                  }
                  {...form.register("address", { onChange: stopLookup })}
                />
                {form.formState.errors.address ? (
                  <p className="text-sm text-destructive">
                    {form.formState.errors.address.message}
                  </p>
                ) : null}
              </div>
              {dashboardMobile && (
                <div className="hidden border-t pt-3 max-sm:block">
                  <h3 className="text-sm font-semibold">Contact details</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Add an email or a phone number.
                  </p>
                </div>
              )}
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
              {dashboardMobile && (
                <div className="hidden border-t pt-3 max-sm:block">
                  <h3 className="text-sm font-semibold">Lead setup</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Set the owner and workflow.
                  </p>
                </div>
              )}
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
              className={cn("min-h-11 w-full sm:w-auto", dashboardMobile && "max-sm:min-h-12")}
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
