import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowLeft,
  Pencil,
  MapPin,
  MessageSquare,
  Phone,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  FileText,
  Layers,
  ChevronRight,
  History,
  ArrowRight,
  Sparkles,
  Check,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toast } from "sonner";

import {
  addLeadNote,
  deleteLead,
  getLead,
  updateLead,
  updateLeadStatus,
  type Lead,
} from "@/lib/leads.functions";
import {
  DEFAULT_INSTALLATION_STAGES,
  type InstallationStageDefinition,
  type StageHistoryItem,
  type StageDeadlineInfo,
} from "@/lib/workflow";
import { updateLeadInstallationStage } from "@/lib/workflow.functions";
import { type LeadWorkflowRecord } from "@/lib/workflow.server";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import {
  LEAD_STATUSES,
  SERVICE_TYPES,
  leadUpdateSchema,
  type LeadStatus,
  type LeadUpdate,
} from "@/lib/schemas";
import { useWorkspace, PageHeader, ListSkeleton } from "@/components/app/workspace";
import { StatusBadge, OwnerSelect, useOrgMembers, memberName } from "@/components/app/leads-ui";
import { LeadTasksCard } from "@/components/app/tasks-ui";
import { ActivityLogForm } from "@/components/app/activity-log";
import { canLogActivity, formatActivityTime } from "@/lib/lead-activity";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/leads/$leadId")({
  head: () => ({
    meta: [
      { title: "Lead detail — Servn CRM" },
      { name: "description", content: "Lead timeline, notes and status history." },
      { property: "og:title", content: "Lead detail — Servn CRM" },
      { property: "og:description", content: "Lead timeline, notes and status history." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: LeadDetailPage,
});

function LeadDetailPage() {
  const { leadId } = Route.useParams();
  const { activeOrg, isAdmin, hasPermission } = useWorkspace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const fetchLead = useServerFn(getLead);
  const setStatus = useServerFn(updateLeadStatus);
  const saveNote = useServerFn(addLeadNote);
  const removeLead = useServerFn(deleteLead);

  const [note, setNote] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<LeadStatus | null>(null);
  const [lostReason, setLostReason] = useState("");
  const [suggestContacted, setSuggestContacted] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["lead", activeOrg.org_id, leadId],
    queryFn: () => fetchLead({ data: { orgId: activeOrg.org_id, leadId } }),
  });
  const membersQuery = useOrgMembers(activeOrg.org_id);

  const statusMutation = useMutation({
    mutationFn: (input: { status: LeadStatus; lostReason?: string | undefined }) =>
      setStatus({
        data: {
          orgId: activeOrg.org_id,
          leadId,
          status: input.status,
          lostReason: input.lostReason,
        },
      }),
    onSuccess: () => {
      toast.success("Status updated");
      setPendingStatus(null);
      setLostReason("");
      setSuggestContacted(false);
      queryClient.invalidateQueries();
    },
    onError: () => toast.error("Could not update the status"),
  });

  const noteMutation = useMutation({
    mutationFn: (content: string) =>
      saveNote({ data: { orgId: activeOrg.org_id, leadId, note: { content } } }),
    onSuccess: () => {
      setNote("");
      queryClient.invalidateQueries();
    },
    onError: () => toast.error("Could not save the note"),
  });

  const deleteMutation = useMutation({
    mutationFn: () => removeLead({ data: { orgId: activeOrg.org_id, leadId } }),
    onSuccess: () => {
      toast.success("Lead deleted");
      queryClient.invalidateQueries();
      navigate({ to: "/leads" });
    },
    onError: () => toast.error("Could not delete the lead"),
  });

  const updateStageFn = useServerFn(updateLeadInstallationStage);
  const [stageDialogOpen, setStageDialogOpen] = useState(false);
  const [targetStageId, setTargetStageId] = useState("");
  const [stageDueDate, setStageDueDate] = useState("");
  const [stageNotes, setStageNotes] = useState("");

  const stageMutation = useMutation({
    mutationFn: (input: { stageId: string; stageDueDate?: string | null; notes?: string }) =>
      updateStageFn({
        data: {
          orgId: activeOrg.org_id,
          leadId,
          stageId: input.stageId,
          stageName: DEFAULT_INSTALLATION_STAGES.find((s) => s.id === input.stageId)?.name,
          stageDueDate: input.stageDueDate ? input.stageDueDate : null,
          notes: input.notes,
        },
      }),
    onSuccess: () => {
      toast.success("Installation stage updated");
      setStageDialogOpen(false);
      setStageNotes("");
      queryClient.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message || "Could not update installation stage"),
  });

  const onOpenStageDialog = (stageId?: string) => {
    const current = data?.workflow?.installation_stage ?? "not_started";
    setTargetStageId(stageId ?? current);
    setStageDueDate(data?.workflow?.stage_due_date ?? "");
    setStageNotes("");
    setStageDialogOpen(true);
  };

  const onStatusChange = (status: LeadStatus) => {
    if (status === "lost") {
      setPendingStatus("lost");
      return;
    }
    statusMutation.mutate({ status });
  };

  if (isLoading) {
    return (
      <div className="p-8">
        <ListSkeleton rows={6} />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="p-8">
        <p className="text-sm text-muted-foreground">This lead could not be found.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/leads">Back to leads</Link>
        </Button>
      </div>
    );
  }

  const { lead, workflow, notes, activities } = data;
  const members = membersQuery.data;

  return (
    <>
      <PageHeader
        title={lead.name}
        description={`${lead.service_type} · added ${formatDate(lead.created_at)}`}
        action={
          <div className="flex items-center gap-2">
            {hasPermission("proposals.view") && (
              <Button asChild size="sm" className="bg-brand text-brand-soft hover:bg-brand/90">
                <Link to="/proposals/builder" search={{ leadId: lead.id }}>
                  <FileText className="mr-1.5 h-4 w-4" />
                  Proposal
                </Link>
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="mr-1.5 h-4 w-4" /> Edit
            </Button>
            <Select
              value={lead.status}
              onValueChange={(v) => onStatusChange(v as LeadStatus)}
              disabled={statusMutation.isPending}
            >
              <SelectTrigger className="w-36">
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
            {isAdmin ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" disabled={deleteMutation.isPending}>
                    {deleteMutation.isPending ? "Deleting…" : "Delete"}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this lead?</AlertDialogTitle>
                    <AlertDialogDescription>
                      The lead is archived and removed from your pipeline. This can&apos;t be undone
                      from the app.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => deleteMutation.mutate()}>
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
          </div>
        }
      />

      <div className="space-y-6 p-8">
        <Link
          to="/leads"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to leads
        </Link>

        {/* Installation Workflow Progress Stepper */}
        <LeadInstallationStepperCard
          workflow={workflow}
          lead={lead}
          onOpenStageDialog={onOpenStageDialog}
        />

        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-1">
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Detail
                label="Status"
                value={<StatusBadge status={lead.status} customColor={lead.status_color} />}
              />
              {lead.status === "lost" && lead.lost_reason ? (
                <Detail label="Lost reason" value={lead.lost_reason} />
              ) : null}
              <Detail
                label="Installation stage"
                value={
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-xs font-medium border",
                      (
                        DEFAULT_INSTALLATION_STAGES.find(
                          (s) => s.id === (workflow?.installation_stage ?? "not_started"),
                        ) ?? DEFAULT_INSTALLATION_STAGES[0]
                      ).color,
                    )}
                  >
                    {
                      (
                        DEFAULT_INSTALLATION_STAGES.find(
                          (s) => s.id === (workflow?.installation_stage ?? "not_started"),
                        ) ?? DEFAULT_INSTALLATION_STAGES[0]
                      ).name
                    }
                  </Badge>
                }
              />
              {workflow?.deadline_info &&
              workflow.installation_stage !== "not_started" &&
              workflow.installation_stage !== "completed" ? (
                <Detail
                  label="Deadline status"
                  value={
                    <span
                      className={cn(
                        "text-xs font-semibold inline-flex items-center gap-1",
                        workflow.deadline_info.textClass,
                      )}
                    >
                      {workflow.deadline_info.label}
                    </span>
                  }
                />
              ) : null}
              <Detail label="Email" value={lead.email ?? "—"} />
              <Detail label="Phone" value={lead.phone ?? "—"} />
              <Detail label="Address" value={lead.address ?? "—"} />
              <Detail label="Owner" value={memberName(members, lead.assigned_to) ?? "Unassigned"} />
              <Detail label="Source" value={lead.source} />
              <Detail
                label="Estimated value"
                value={lead.estimated_value ? formatCurrency(Number(lead.estimated_value)) : "—"}
              />
              {lead.notes ? <Detail label="Intake notes" value={lead.notes} /> : null}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Notes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (note.trim()) noteMutation.mutate(note.trim());
                }}
              >
                <Textarea
                  rows={3}
                  placeholder="Add a note about this lead…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <div className="flex justify-end">
                  <Button type="submit" size="sm" disabled={!note.trim() || noteMutation.isPending}>
                    Add note
                  </Button>
                </div>
              </form>

              {notes.length === 0 ? (
                <p className="text-sm text-muted-foreground">No notes yet.</p>
              ) : (
                <ul className="space-y-3">
                  {notes.map((n) => (
                    <li key={n.id} className="rounded-md border border-border p-3">
                      <p className="text-sm">{n.content}</p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {n.author} · {formatDate(n.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <LeadTasksCard orgId={activeOrg.org_id} leadId={leadId} />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Activity timeline</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {canLogActivity(activeOrg.role) ? (
              <ActivityLogForm
                orgId={activeOrg.org_id}
                leadId={leadId}
                onLogged={setSuggestContacted}
              />
            ) : null}
            {suggestContacted && lead.status === "new" ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={statusMutation.isPending}
                  onClick={() => onStatusChange("contacted")}
                >
                  {statusMutation.isPending ? "Updating…" : "Mark as Contacted?"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={statusMutation.isPending}
                  onClick={() => setSuggestContacted(false)}
                >
                  Dismiss
                </Button>
              </div>
            ) : null}
            {activities.length === 0 ? (
              <p className="text-sm text-muted-foreground">No activity recorded.</p>
            ) : (
              <ul className="space-y-3">
                {activities.map((a) => {
                  const Icon =
                    a.event_type === "call_logged"
                      ? Phone
                      : a.event_type === "text_logged"
                        ? MessageSquare
                        : a.event_type === "visit_logged"
                          ? MapPin
                          : null;
                  return (
                    <li key={a.id} className="flex items-start justify-between gap-4 text-sm">
                      <div className="flex min-w-0 items-start gap-2">
                        {Icon ? (
                          <Icon
                            aria-label={a.event_type.replace("_logged", "")}
                            className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                          />
                        ) : null}
                        <span className="min-w-0 whitespace-pre-wrap break-words">
                          {a.description ?? a.event_type}
                          <span className="ml-2 text-xs text-muted-foreground">by {a.actor}</span>
                          {a.note &&
                          a.description !== `Call: ${a.note}` &&
                          a.description !== `Text: ${a.note}` &&
                          a.description !== `Visit: ${a.note}` ? (
                            <span className="mt-1 block text-muted-foreground">{a.note}</span>
                          ) : null}
                        </span>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {Icon ? formatActivityTime(a.occurredAt) : formatDate(a.created_at)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <EditLeadDialog
        lead={lead}
        open={editOpen}
        onOpenChange={setEditOpen}
        orgId={activeOrg.org_id}
      />

      <Dialog
        open={pendingStatus === "lost"}
        onOpenChange={(open) => {
          if (!open) {
            setPendingStatus(null);
            setLostReason("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Mark as lost</DialogTitle>
            <DialogDescription>
              Optionally record why this lead was lost. It shows on the lead and in the timeline.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="lost-reason">Lost reason</Label>
            <Textarea
              id="lost-reason"
              rows={3}
              placeholder="e.g. Chose a competitor, budget cut…"
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setPendingStatus(null);
                setLostReason("");
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={statusMutation.isPending}
              onClick={() =>
                statusMutation.mutate({
                  status: "lost",
                  lostReason: lostReason.trim() || undefined,
                })
              }
            >
              Mark as lost
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Installation Stage Transition Dialog */}
      <Dialog open={stageDialogOpen} onOpenChange={setStageDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-primary" />
              Update Installation Workflow Stage
            </DialogTitle>
            <DialogDescription>
              Advance or adjust whole-home installation status, target completion deadline, and
              transition notes.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="target-stage">Workflow Stage</Label>
              <Select value={targetStageId} onValueChange={setTargetStageId}>
                <SelectTrigger id="target-stage">
                  <SelectValue placeholder="Select Stage" />
                </SelectTrigger>
                <SelectContent>
                  {DEFAULT_INSTALLATION_STAGES.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} {s.defaultDurationDays > 0 ? `(~${s.defaultDurationDays} days)` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="stage-due-date">Custom Target Due Date (Optional)</Label>
              <Input
                id="stage-due-date"
                type="date"
                value={stageDueDate}
                onChange={(e) => setStageDueDate(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                Leave blank to automatically calculate using the stage's standard duration.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="stage-notes">Transition Notes</Label>
              <Textarea
                id="stage-notes"
                rows={3}
                placeholder="e.g. Blower door diagnostic booked with homeowner for Thursday at 10 AM…"
                value={stageNotes}
                onChange={(e) => setStageNotes(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setStageDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!targetStageId || stageMutation.isPending}
              onClick={() =>
                stageMutation.mutate({
                  stageId: targetStageId,
                  stageDueDate: stageDueDate || null,
                  ...(stageNotes.trim() ? { notes: stageNotes.trim() } : {}),
                })
              }
            >
              {stageMutation.isPending ? "Updating Stage…" : "Save Stage"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function EditLeadDialog({
  lead,
  open,
  onOpenChange,
  orgId,
}: {
  lead: Lead;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string;
}) {
  const queryClient = useQueryClient();
  const save = useServerFn(updateLead);

  const form = useForm<LeadUpdate>({
    resolver: zodResolver(leadUpdateSchema) as unknown as Resolver<LeadUpdate>,
    values: {
      name: lead.name,
      email: lead.email ?? "",
      phone: lead.phone ?? "",
      address: lead.address ?? "",
      service_type: lead.service_type,
      source: lead.source,
      estimated_value: lead.estimated_value ?? undefined,
      notes: lead.notes ?? "",
      assigned_to: lead.assigned_to ?? "",
    },
  });

  const mutation = useMutation({
    mutationFn: (values: LeadUpdate) => save({ data: { orgId, leadId: lead.id, lead: values } }),
    onSuccess: () => {
      toast.success("Lead updated");
      onOpenChange(false);
      queryClient.invalidateQueries();
    },
    onError: () => toast.error("Could not update the lead"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit lead</DialogTitle>
          <DialogDescription>Update this lead&apos;s details.</DialogDescription>
        </DialogHeader>
        <form
          id="edit-lead-form"
          className="space-y-4"
          onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
          noValidate
        >
          <div className="space-y-2">
            <Label htmlFor="edit-name">Name</Label>
            <Input id="edit-name" maxLength={160} {...form.register("name")} />
            {form.formState.errors.name ? (
              <p className="text-sm text-destructive">{form.formState.errors.name.message}</p>
            ) : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="edit-email">Email</Label>
              <Input id="edit-email" type="email" maxLength={255} {...form.register("email")} />
              {form.formState.errors.email ? (
                <p className="text-sm text-destructive">{form.formState.errors.email.message}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-phone">Phone</Label>
              <Input id="edit-phone" type="tel" maxLength={40} {...form.register("phone")} />
              {form.formState.errors.phone ? (
                <p className="text-sm text-destructive">{form.formState.errors.phone.message}</p>
              ) : null}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-address">Address</Label>
            <Input id="edit-address" maxLength={300} {...form.register("address")} />
            {form.formState.errors.address ? (
              <p className="text-sm text-destructive">{form.formState.errors.address.message}</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label>Owner</Label>
            <OwnerSelect
              orgId={orgId}
              value={form.watch("assigned_to") ?? ""}
              onChange={(v) => form.setValue("assigned_to", v)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label>Service</Label>
              <Select
                value={form.watch("service_type")}
                onValueChange={(v) =>
                  form.setValue("service_type", v as LeadUpdate["service_type"])
                }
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
              <Label htmlFor="edit-source">Source</Label>
              <Input id="edit-source" maxLength={60} {...form.register("source")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-value">Est. value</Label>
              <Input id="edit-value" type="number" min={0} {...form.register("estimated_value")} />
              {form.formState.errors.estimated_value ? (
                <p className="text-sm text-destructive">
                  {form.formState.errors.estimated_value.message}
                </p>
              ) : null}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-notes">Notes</Label>
            <Textarea id="edit-notes" rows={3} {...form.register("notes")} />
          </div>
        </form>
        <DialogFooter>
          <Button type="submit" form="edit-lead-form" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

function LeadInstallationStepperCard({
  workflow,
  lead,
  onOpenStageDialog,
}: {
  workflow: LeadWorkflowRecord & { deadline_info: StageDeadlineInfo };
  lead: Lead;
  onOpenStageDialog: (stageId?: string) => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const currentStageId = workflow?.installation_stage ?? "not_started";
  const deadline = workflow?.deadline_info;

  // Active progression stages (1 to 8)
  const progressionStages = DEFAULT_INSTALLATION_STAGES.filter((s) => s.id !== "not_started");
  const currentIndex = progressionStages.findIndex((s) => s.id === currentStageId);
  const currentStageObj =
    DEFAULT_INSTALLATION_STAGES.find((s) => s.id === currentStageId) ??
    DEFAULT_INSTALLATION_STAGES[0]!;

  const nextStage =
    currentIndex >= 0 && currentIndex < progressionStages.length - 1
      ? progressionStages[currentIndex + 1]
      : currentStageId === "not_started"
        ? progressionStages[0]
        : null;

  return (
    <Card className="overflow-hidden border-border/80 shadow-xs">
      <CardHeader className="bg-muted/20 border-b border-border/50 py-4 px-6 flex flex-row flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Layers className="h-5 w-5 text-primary" />
            <CardTitle className="text-base font-semibold">
              Whole-Home Installation Workflow
            </CardTitle>
            <Badge
              variant="outline"
              className={cn("text-xs font-medium border ml-1", currentStageObj.color)}
            >
              {currentStageObj.name}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Standard 8-stage electrification & weatherization pipeline from initial assessment to
            final HPC rebate approval.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {workflow?.stage_history?.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="text-xs h-8 text-muted-foreground hover:text-foreground"
              onClick={() => setShowHistory(!showHistory)}
            >
              <History className="h-3.5 w-3.5 mr-1.5" />
              {showHistory ? "Hide History" : `History (${workflow.stage_history.length})`}
            </Button>
          )}

          {nextStage && (
            <Button
              size="sm"
              className="h-8 text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 gap-1.5"
              onClick={() => onOpenStageDialog(nextStage.id)}
            >
              Advance to {nextStage.name}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => onOpenStageDialog()}
          >
            Update Stage
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-6 space-y-6">
        {/* Deadline alert banner */}
        {deadline && currentStageId !== "not_started" && currentStageId !== "completed" ? (
          <div
            className={cn(
              "rounded-xl p-3.5 border text-xs flex flex-wrap items-center justify-between gap-3 shadow-xs",
              deadline.severity === "critical"
                ? "bg-rose-500/10 border-rose-500/30 text-rose-950 dark:text-rose-200"
                : deadline.severity === "overdue"
                  ? "bg-amber-500/10 border-amber-500/30 text-amber-950 dark:text-amber-200"
                  : deadline.severity === "warning"
                    ? "bg-yellow-500/10 border-yellow-500/30 text-yellow-950 dark:text-yellow-200"
                    : "bg-emerald-500/10 border-emerald-500/30 text-emerald-950 dark:text-emerald-200",
            )}
          >
            <div className="flex items-center gap-2.5">
              {deadline.severity === "critical" || deadline.severity === "overdue" ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              ) : deadline.severity === "warning" ? (
                <Clock className="h-4 w-4 shrink-0 text-yellow-600 dark:text-yellow-400" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              )}
              <span>
                <strong>{deadline.label}</strong>
                {deadline.dueDateFormatted
                  ? ` · Target deadline: ${deadline.dueDateFormatted}`
                  : ""}
                {deadline.daysInStage > 0
                  ? ` (${deadline.daysInStage} ${deadline.daysInStage === 1 ? "day" : "days"} elapsed in this stage)`
                  : ""}
              </span>
            </div>

            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs font-medium bg-white/70 dark:bg-card/70 border-current"
              onClick={() => onOpenStageDialog()}
            >
              Adjust Due Date &rarr;
            </Button>
          </div>
        ) : currentStageId === "completed" ? (
          <div className="rounded-xl p-3.5 border border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200 text-xs flex items-center gap-2.5 shadow-xs">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              <strong>All Installation & Compliance Stages Completed!</strong> Whole-home
              weatherization and HPC documentation packages have been finalized.
            </span>
          </div>
        ) : currentStageId === "not_started" ? (
          <div className="rounded-xl p-3.5 border border-muted bg-muted/40 text-xs flex flex-wrap items-center justify-between gap-3">
            <span className="text-muted-foreground">
              Lead captured; whole-home installation planning has not started yet. Advance to{" "}
              <strong>Initial Qualification</strong> to start the tracking timer.
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs font-medium"
              onClick={() => onOpenStageDialog("initial_qualification")}
            >
              Start Workflow &rarr;
            </Button>
          </div>
        ) : null}

        {/* 8-Stage Progression Stepper */}
        {(() => {
          const isAllCompleted = currentStageId === "completed";
          const completedStagesCount = isAllCompleted
            ? progressionStages.length
            : Math.max(0, currentIndex);
          const progressPercent = Math.round(
            (completedStagesCount / progressionStages.length) * 100,
          );

          return (
            <div className="rounded-2xl border border-border/70 bg-card p-4 sm:p-5 shadow-2xs space-y-4">
              {/* Stepper Header Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs border-b border-border/50 pb-3">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-foreground">Pipeline Progress</span>
                  <span className="text-muted-foreground/60">·</span>
                  <span className="text-muted-foreground">
                    {isAllCompleted
                      ? "All 8 installation milestones completed"
                      : currentIndex >= 0
                        ? `Stage ${currentIndex + 1} of ${progressionStages.length}: ${currentStageObj.name}`
                        : "Installation planning not started"}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="h-2 w-28 rounded-full bg-muted/80 overflow-hidden border border-border/60">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-primary rounded-full transition-all duration-500"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-bold text-muted-foreground tabular-nums">
                    {progressPercent}%
                  </span>
                </div>
              </div>

              {/* Interactive Stepper Track */}
              <div className="overflow-x-auto pb-1">
                <div className="min-w-[840px] pt-1 relative">
                  {/* Connecting track line through node centers */}
                  <div className="absolute top-[22px] left-[6.25%] right-[6.25%] h-1 bg-border/70 rounded-full overflow-hidden -z-0">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-primary transition-all duration-500 ease-out"
                      style={{
                        width: `${
                          isAllCompleted
                            ? 100
                            : currentIndex > 0
                              ? Math.min(100, (currentIndex / (progressionStages.length - 1)) * 100)
                              : 0
                        }%`,
                      }}
                    />
                  </div>

                  <TooltipProvider delayDuration={150}>
                    <div className="grid grid-cols-8 gap-1 relative">
                      {progressionStages.map((stage, idx) => {
                        const isPast = isAllCompleted ? true : currentIndex > idx;
                        const isCurrent = !isAllCompleted && currentIndex === idx;
                        const isFuture =
                          !isAllCompleted && (currentIndex < idx || currentIndex === -1);
                        const isOverdue =
                          isCurrent &&
                          (deadline?.severity === "critical" || deadline?.severity === "overdue");

                        return (
                          <Tooltip key={stage.id}>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                onClick={() => onOpenStageDialog(stage.id)}
                                className="group relative z-10 flex flex-col items-center text-center focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary rounded-xl p-1.5 transition-transform hover:-translate-y-0.5 cursor-pointer"
                              >
                                {/* Step Node Container with Solid Opaque Mask */}
                                <div className="relative flex items-center justify-center">
                                  {/* Solid backdrop disc prevents the background line from ever showing through */}
                                  <div className="absolute -inset-1 rounded-full bg-card" />

                                  {/* Step Node Circle */}
                                  <div
                                    className={cn(
                                      "relative z-10 h-9 w-9 rounded-full flex items-center justify-center font-bold text-xs transition-all",
                                      isPast
                                        ? "bg-emerald-600 text-white shadow-xs ring-4 ring-emerald-500/20 group-hover:ring-emerald-500/35"
                                        : isCurrent
                                          ? isOverdue
                                            ? "bg-rose-600 text-white ring-4 ring-rose-500/25 shadow-sm"
                                            : "bg-primary text-primary-foreground ring-4 ring-primary/20 shadow-sm"
                                          : "bg-background border-2 border-border/80 text-muted-foreground group-hover:border-primary/60 group-hover:text-foreground shadow-2xs",
                                    )}
                                  >
                                    {isPast ? (
                                      <Check className="h-4 w-4 stroke-[2.5]" />
                                    ) : isCurrent ? (
                                      isOverdue ? (
                                        <AlertTriangle className="h-4 w-4" />
                                      ) : (
                                        <span className="h-2 w-2 rounded-full bg-primary-foreground" />
                                      )
                                    ) : (
                                      idx + 1
                                    )}
                                  </div>
                                </div>

                                {/* Status Label */}
                                {isPast ? (
                                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-2">
                                    Done
                                  </span>
                                ) : isCurrent ? (
                                  <span
                                    className={cn(
                                      "text-[10px] font-bold mt-2",
                                      isOverdue
                                        ? "text-rose-600 dark:text-rose-400"
                                        : "text-primary",
                                    )}
                                  >
                                    {isOverdue ? "Overdue" : "In Progress"}
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-medium text-muted-foreground/70 mt-2">
                                    Step {idx + 1}
                                  </span>
                                )}

                                {/* Stage Name */}
                                <span
                                  className={cn(
                                    "text-xs mt-1 font-semibold leading-tight transition-colors line-clamp-2 px-0.5",
                                    isCurrent
                                      ? "text-primary font-bold"
                                      : isPast
                                        ? "text-foreground"
                                        : "text-muted-foreground group-hover:text-foreground",
                                  )}
                                >
                                  {stage.name}
                                </span>

                                {/* Duration Subtext */}
                                <span className="text-[10px] text-muted-foreground/75 mt-0.5 font-medium inline-flex items-center gap-1">
                                  <Clock className="h-2.5 w-2.5 opacity-60" />
                                  {stage.defaultDurationDays > 0
                                    ? `~${stage.defaultDurationDays}d`
                                    : "Final"}
                                </span>
                              </button>
                            </TooltipTrigger>
                            <TooltipContent
                              side="bottom"
                              className="max-w-xs space-y-1 p-2.5 bg-popover text-popover-foreground border border-border shadow-md"
                            >
                              <p className="font-semibold text-xs text-foreground">{stage.name}</p>
                              <p className="text-[11px] text-muted-foreground leading-relaxed">
                                {stage.description}
                              </p>
                              <div className="flex items-center justify-between pt-1.5 text-[10px] text-muted-foreground border-t border-border/50">
                                <span>
                                  Duration:{" "}
                                  {stage.defaultDurationDays > 0
                                    ? `~${stage.defaultDurationDays} days`
                                    : "Final milestone"}
                                </span>
                                <span className="text-primary font-semibold">
                                  Click to manage &rarr;
                                </span>
                              </div>
                            </TooltipContent>
                          </Tooltip>
                        );
                      })}
                    </div>
                  </TooltipProvider>
                </div>
              </div>
            </div>
          );
        })()}

        {/* History drawer if expanded */}
        {showHistory && workflow?.stage_history?.length > 0 && (
          <div className="pt-4 border-t border-border/60 space-y-2">
            <h5 className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
              <History className="h-3.5 w-3.5" /> Stage Transition Timeline
            </h5>
            <div className="space-y-2 max-h-48 overflow-y-auto pr-2">
              {workflow.stage_history.map((hist, i) => (
                <div
                  key={i}
                  className="rounded-lg border bg-muted/20 p-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-semibold text-foreground">{hist.stageName}</span>
                    {hist.notes && (
                      <p className="text-muted-foreground text-[11px] mt-0.5">{hist.notes}</p>
                    )}
                  </div>
                  <div className="text-right text-[11px] text-muted-foreground">
                    <span>Entered: {new Date(hist.enteredAt).toLocaleDateString()}</span>
                    {hist.completedAt && (
                      <span className="ml-2">
                        · Completed: {new Date(hist.completedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
