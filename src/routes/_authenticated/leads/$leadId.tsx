import { userErrorMessage } from "@/lib/user-error";
import { ContextualHelp } from "@/components/app/contextual-help";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { LeadPipelineProgress } from "@/components/app/lead-pipeline-progress";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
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
} from "lucide-react";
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
  WORKFLOW_LABELS,
  workflowTransitionError,
  workflowCompletionStages,
  stageCompletionPrompts,
  type InstallationStageDefinition,
  type StageHistoryItem,
  type StageDeadlineInfo,
} from "@/lib/workflow";
import { qualifyLegacyDirectLead, updateLeadInstallationStage } from "@/lib/workflow.functions";
import { type LeadWorkflowRecord } from "@/lib/workflow.server";
import { LeadInstallationAssignment } from "@/components/app/lead-installation-assignment";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { leadUpdateSchema, type LeadUpdate } from "@/lib/schemas";
import { useWorkspace, PageHeader, ListSkeleton } from "@/components/app/workspace";
import {
  LeadOwnerAvatar,
  StatusBadge,
  OwnerSelect,
  useOrgMembers,
} from "@/components/app/leads-ui";
import { LeadTasksCard } from "@/components/app/tasks-ui";
import { ActivityLogForm } from "@/components/app/activity-log";
import { AssignmentNavigator } from "@/components/app/assignment-navigator";
import { assignmentNavigationSchema } from "@/lib/assignment-navigation";
import { listAssignmentNavigation } from "@/lib/household-sales.functions";
import { canLogActivity, formatActivityTime } from "@/lib/lead-activity";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  validateSearch: (search: Record<string, unknown>) => {
    const assignment = assignmentNavigationSchema.safeParse(search["assignment"]);
    return assignment.success ? { assignment: assignment.data } : {};
  },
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
  component: LeadDetailRoute,
});

function LeadDetailRoute() {
  const { leadId } = Route.useParams();
  return <LeadDetailPage key={leadId} leadId={leadId} />;
}

function LeadDetailPage({ leadId }: { leadId: string }) {
  const { assignment } = Route.useSearch();
  const { activeOrg, isAdmin, hasPermission } = useWorkspace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const fetchLead = useServerFn(getLead);
  const fetchAssignmentNavigation = useServerFn(listAssignmentNavigation);
  const assignmentQueue = useQuery({
    queryKey: ["property-assignments", activeOrg.org_id, "navigation", assignment],
    enabled: Boolean(assignment) && hasPermission("inbox.view"),
    queryFn: () =>
      fetchAssignmentNavigation({ data: { orgId: activeOrg.org_id, navigation: assignment! } }),
    retry: false,
    staleTime: 30_000,
  });
  const setStatus = useServerFn(updateLeadStatus);
  const saveNote = useServerFn(addLeadNote);
  const removeLead = useServerFn(deleteLead);
  const qualifyLegacy = useServerFn(qualifyLegacyDirectLead);
  const [repairWorkflow, setRepairWorkflow] = useState("");
  const repair = useMutation({
    mutationFn: (workflowType: string) =>
      qualifyLegacy({
        data: { orgId: activeOrg.org_id, leadId, workflowType },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      toast.success("Lead qualified and workflow assigned");
    },
  });

  const [note, setNote] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const activityTabRef = useRef<HTMLButtonElement>(null);
  const [closeAsLostOpen, setCloseAsLostOpen] = useState(false);
  const [lostReason, setLostReason] = useState("");

  const { data, isLoading, isError } = useQuery({
    queryKey: ["lead", activeOrg.org_id, leadId],
    queryFn: () => fetchLead({ data: { orgId: activeOrg.org_id, leadId } }),
  });
  const membersQuery = useOrgMembers(activeOrg.org_id);

  const statusMutation = useMutation({
    mutationFn: (reason: string) =>
      setStatus({
        data: {
          orgId: activeOrg.org_id,
          leadId,
          status: "lost",
          lostReason: reason,
        },
      }),
    onSuccess: () => {
      toast.success("Status updated");
      setCloseAsLostOpen(false);
      setLostReason("");
      queryClient.invalidateQueries();
    },
    onError: (error) => toast.error(userErrorMessage(error, "We couldn’t save the lead change. Try again.")),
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
      toast.success("Lead archived");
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
  const [stageEvidence, setStageEvidence] = useState<Record<string, string>>({});
  const [completeStage, setCompleteStage] = useState(false);
  const stageMutation = useMutation({
    mutationFn: (input: {
      stageId: string;
      stageDueDate?: string | null;
      notes?: string;
      complete: boolean;
      evidence: Record<string, string>;
    }) =>
      updateStageFn({
        data: {
          orgId: activeOrg.org_id,
          leadId,
          stageId: input.stageId,
          stageName: data?.stages.find((s) => s.id === input.stageId)?.name,
          stageDueDate: input.stageDueDate ? input.stageDueDate : null,
          notes: input.notes,
          complete: input.complete,
          evidence: input.evidence,
        },
      }),
    onSuccess: (_, input) => {
      toast.success(input.complete ? "Installation completed" : "Installation stage updated");
      setStageDialogOpen(false);
      setStageNotes("");
      queryClient.invalidateQueries();
    },
    onError: (e: Error) => toast.error(userErrorMessage(e, "We couldn’t update the installation stage. Try again.")),
  });

  const onOpenStageDialog = (stageId?: string) => {
    const current = data?.workflow?.installation_stage ?? "not_started";
    setTargetStageId(stageId ?? current);
    setStageDueDate(!stageId || stageId === current ? (data?.workflow?.stage_due_date ?? "") : "");
    setStageNotes("");
    setStageEvidence({});
    setCompleteStage(false);
    setStageDialogOpen(true);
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

  const { lead, workflow, stages, notes, activities } = data;
  const completionStages = workflowCompletionStages(
    stages,
    workflow.installation_stage,
    targetStageId,
    completeStage,
  );
  const currentStage =
    stages.find((stage) => stage.id === workflow.installation_stage) ??
    DEFAULT_INSTALLATION_STAGES[0];
  const canUpdateStage = hasPermission("leads.edit") && Boolean(workflow.workflow_type);
  const canManageRestricted = isAdmin;
  const members = membersQuery.data;

  return (
    <>
      <PageHeader
        title={lead.name}
        description={`${lead.service_type} · added ${formatDate(lead.created_at)}`}
        action={
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lead actions">
            {hasPermission("proposals.create") && !data.proposalError && (
              <Button
                asChild
                size="sm"
                className="bg-brand text-brand-soft hover:bg-brand/90 max-md:min-h-11"
              >
                <Link to="/proposals/builder" search={{ leadId: lead.id }}>
                  <FileText className="mr-1.5 h-4 w-4" />
                  Create Proposal
                </Link>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="max-md:min-h-11"
              disabled={!hasPermission("leads.edit")}
              onClick={() => setEditOpen(true)}
            >
              <Pencil className="mr-1.5 h-4 w-4" /> Edit
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 md:hidden"
              onClick={() => {
                setActiveTab("activity");
                requestAnimationFrame(() => {
                  activityTabRef.current?.focus({ preventScroll: true });
                  activityTabRef.current?.scrollIntoView({ block: "start" });
                });
              }}
            >
              Activity & tasks
            </Button>
            <StatusBadge status={lead.status} customColor={lead.status_color} />
            {!data.isPrelead &&
              hasPermission("leads.edit") &&
              lead.status !== "lost" &&
              lead.status !== "won" && (
                <Button
                  variant="outline"
                  size="sm"
                  className="max-md:min-h-11"
                  onClick={() => setCloseAsLostOpen(true)}
                >
                  Mark as lost
                </Button>
              )}
            {isAdmin ? (
              <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="max-md:min-h-11"
                      aria-label="More lead actions"
                    >
                      More actions
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setArchiveOpen(true)}>
                      Archive lead
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Archive this lead?</AlertDialogTitle>
                    <AlertDialogDescription>
                      The lead will leave active lists. Its history remains available, and you can
                      restore it from the Archived leads view.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => deleteMutation.mutate()}>
                      Archive
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
          </div>
        }
      />

      <div className="mx-auto max-w-screen-2xl space-y-4 p-4 pb-24 md:p-6">
        {assignment ? (
          <Link
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
            to="/inbox"
            search={{
              view: "assigned",
              ...(assignment.owner === "mine" ? {} : { owner: assignment.owner }),
              ...(assignment.search ? { householdSearch: assignment.search } : {}),
              ...(assignment.status ? { householdStatus: assignment.status } : {}),
            }}
          >
            <ArrowLeft className="h-4 w-4" /> Back to assigned households
          </Link>
        ) : (
          <Link
            to="/leads"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Back to leads
          </Link>
        )}

        {assignment &&
          (assignmentQueue.isError ? (
            <p role="status" className="text-sm text-muted-foreground">
              Could not load the assignment list.
            </p>
          ) : (
            assignmentQueue.data && (
              <>
                <AssignmentNavigator
                  records={assignmentQueue.data}
                  activeId={leadId}
                  disabled={Boolean(note.trim())}
                  onOpen={(id) =>
                    void navigate({
                      to: "/leads/$leadId",
                      params: { leadId: id },
                      search: { assignment },
                    })
                  }
                />
                {note.trim() && (
                  <p className="text-xs text-muted-foreground">
                    Save or clear your note to continue reviewing households.
                  </p>
                )}
              </>
            )
          ))}

        {workflow.workflow_type ? (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
            <div>
              <p className="text-xs text-muted-foreground">Current installation stage</p>
              <h2 className="font-semibold">{currentStage.name}</h2>
              {data.proposalError && (
                <p className="mt-1 text-xs text-muted-foreground">{data.proposalError}</p>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={
                !canUpdateStage ||
                Boolean(
                  workflowTransitionError(
                    stages,
                    workflow.installation_stage,
                    workflow.installation_stage,
                    canManageRestricted,
                  ),
                )
              }
              onClick={() => onOpenStageDialog()}
            >
              Update stage
            </Button>
          </section>
        ) : (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
            Incoming household - choose its workflow when moving it to Leads.
          </p>
        )}
        {isAdmin &&
          lead.source === "manual" &&
          (lead.status === "new" || lead.status === "qualified") &&
          !data.isPrelead &&
          !workflow.workflow_type &&
          (!workflow.installation_stage || workflow.installation_stage === "not_started") && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Set up this direct Lead</CardTitle>
                <CardDescription>Choose the workflow this Lead should follow.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={repairWorkflow}
                    onValueChange={setRepairWorkflow}
                    disabled={repair.isPending}
                  >
                    <SelectTrigger aria-label="Workflow for this direct Lead" className="w-56">
                      <SelectValue placeholder="Choose a workflow" />
                    </SelectTrigger>
                    <SelectContent>
                      {data.workflowOptions.map(({ id, name }) => (
                        <SelectItem key={id} value={id}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    disabled={!repairWorkflow || repair.isPending}
                    onClick={() => repair.mutate(repairWorkflow)}
                  >
                    {repair.isPending
                      ? "Updating…"
                      : lead.status === "new"
                        ? "Qualify and assign workflow"
                        : "Assign workflow"}
                  </Button>
                </div>
                {repair.error && (
                  <p role="alert" className="text-sm text-destructive">
                    {userErrorMessage(repair.error, "We couldn’t repair this lead’s workflow. Try again.")}
                  </p>
                )}
              </CardContent>
            </Card>
          )}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="flex h-auto w-full max-w-full flex-wrap max-md:[&>*]:min-h-11 max-md:[&>*]:grow md:w-fit">
            <TabsTrigger value="overview">Overview & notes</TabsTrigger>
            <TabsTrigger ref={activityTabRef} value="activity" className="max-md:scroll-mt-4">
              Activity & tasks
            </TabsTrigger>
            <TabsTrigger value="installation" disabled={!workflow.workflow_type}>
              Installation workflow
            </TabsTrigger>
          </TabsList>
          <TabsContent value="overview">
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
                        className={cn("text-xs font-medium border", currentStage.color)}
                      >
                        {currentStage.name}
                      </Badge>
                    }
                  />
                  {workflow?.deadline_info &&
                  workflow.installation_stage !== "not_started" &&
                  !currentStage.isTerminal ? (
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
                  <Detail
                    label="Owner"
                    value={<LeadOwnerAvatar members={members} ownerId={lead.assigned_to} />}
                  />
                  <Detail label="Source" value={lead.source} />
                  <Detail
                    label="Estimated value"
                    value={
                      lead.estimated_value ? formatCurrency(Number(lead.estimated_value)) : "—"
                    }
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
                      disabled={!hasPermission("leads.edit")}
                      placeholder="Add a note about this lead…"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        size="sm"
                        disabled={
                          !hasPermission("leads.edit") || !note.trim() || noteMutation.isPending
                        }
                      >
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
                          <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                            <ProfileAvatar
                              name={n.author}
                              path={n.avatarPath}
                              className="size-5 text-xs"
                            />
                            {n.author} · {formatDate(n.created_at)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>
          <TabsContent value="activity" className="space-y-4">
            <LeadTasksCard orgId={activeOrg.org_id} leadId={leadId} />

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Activity timeline</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                {hasPermission("leads.edit") && canLogActivity(activeOrg.role) ? (
                  <ActivityLogForm orgId={activeOrg.org_id} leadId={leadId} />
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
                              <span className="ml-2 inline-flex items-center gap-1 align-middle text-xs text-muted-foreground">
                                <ProfileAvatar
                                  name={a.actor}
                                  path={a.avatarPath}
                                  className="size-4 text-xs"
                                />{" "}
                                by {a.actor}
                              </span>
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
          </TabsContent>
          <TabsContent value="installation" className="space-y-4">
            {workflow.workflow_type && (
              <>
                {" "}
                <LeadInstallationStepperCard
                  workflow={workflow}
                  workflowName={
                    data.workflowOptions.find((o) => o.id === workflow.workflow_type)?.name
                  }
                  lead={lead}
                  stages={stages}
                  canUpdateStage={canUpdateStage}
                  canManageRestricted={canManageRestricted}
                  onOpenStageDialog={onOpenStageDialog}
                />
                <LeadInstallationAssignment
                  orgId={activeOrg.org_id}
                  leadId={lead.id}
                  workflow={workflow}
                  canEdit={isAdmin}
                />
              </>
            )}
          </TabsContent>
        </Tabs>
      </div>

      <EditLeadDialog
        lead={lead}
        isPrelead={data.isPrelead}
        open={editOpen}
        onOpenChange={setEditOpen}
        orgId={activeOrg.org_id}
      />

      <Dialog
        open={closeAsLostOpen}
        onOpenChange={(open) => {
          if (!open) {
            setCloseAsLostOpen(false);
            setLostReason("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Mark as lost</DialogTitle>
            <DialogDescription>
              Record why this Lead was lost. The reason appears in its activity timeline.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="lost-reason">Lost reason</Label>
            <Textarea
              id="lost-reason"
              rows={3}
              maxLength={500}
              placeholder="e.g. Chose a competitor, budget cut…"
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setCloseAsLostOpen(false);
                setLostReason("");
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={!lostReason.trim() || statusMutation.isPending}
              onClick={() => statusMutation.mutate(lostReason.trim())}
            >
              Mark as lost
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Installation Stage Transition Dialog */}
      <Dialog open={stageDialogOpen} onOpenChange={setStageDialogOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-auto sm:max-w-md">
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
              <Select
                value={targetStageId}
                onValueChange={(value) => {
                  setTargetStageId(value);
                  setCompleteStage(false);
                  setStageDueDate(
                    value === workflow.installation_stage ? (workflow.stage_due_date ?? "") : "",
                  );
                }}
              >
                <SelectTrigger id="target-stage">
                  <SelectValue placeholder="Select Stage" />
                </SelectTrigger>
                <SelectContent>
                  {stages.map((s) => (
                    <SelectItem
                      key={s.id}
                      value={s.id}
                      disabled={
                        !!workflowTransitionError(
                          stages,
                          workflow.installation_stage,
                          s.id,
                          canManageRestricted,
                        )
                      }
                    >
                      {s.name} {s.defaultDurationDays > 0 ? `(~${s.defaultDurationDays} days)` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-1">
                <Label htmlFor="stage-due-date">Custom Target Due Date (Optional)</Label>
                <ContextualHelp
                  label="Custom Target Due Date"
                  description="Set a specific deadline for this lead's stage. Leave it blank to use the workflow's default timing."
                />
              </div>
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
            {currentStage.isTerminal &&
              targetStageId === workflow.installation_stage &&
              !workflow.completed_at && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={completeStage}
                    onChange={(event) => setCompleteStage(event.target.checked)}
                  />
                  Complete installation
                </label>
              )}
            {completionStages.map((stage) => (
              <div key={stage.id} className="space-y-1">
                <Label htmlFor={`evidence-${stage.id}`}>{stage.name} completion</Label>
                <p className="text-xs text-muted-foreground">
                  {stageCompletionPrompts[stage.id] ??
                    "Record the completion date and supporting details."}
                </p>
                <Input
                  id={`evidence-${stage.id}`}
                  maxLength={1000}
                  value={
                    stageEvidence[stage.id] ?? workflow.stage_evidence?.[stage.id]?.reference ?? ""
                  }
                  onChange={(event) =>
                    setStageEvidence((previous) => ({
                      ...previous,
                      [stage.id]: event.target.value,
                    }))
                  }
                />
              </div>
            ))}
            {stageMutation.isError && (
              <p role="alert" className="text-sm text-destructive">
                {userErrorMessage(stageMutation.error, "We couldn’t save the workflow stage. Try again.")}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setStageDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                !canUpdateStage ||
                !targetStageId ||
                stageMutation.isPending ||
                !!workflowTransitionError(
                  stages,
                  workflow.installation_stage,
                  targetStageId,
                  canManageRestricted,
                )
              }
              onClick={() =>
                stageMutation.mutate({
                  stageId: targetStageId,
                  stageDueDate: stageDueDate || null,
                  complete: completeStage,
                  evidence: Object.fromEntries(
                    Object.entries(stageEvidence).filter(([, value]) => value.trim()),
                  ),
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
  isPrelead,
  open,
  onOpenChange,
  orgId,
}: {
  lead: Lead;
  isPrelead: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string;
}) {
  const { isAdmin } = useWorkspace();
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
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto sm:max-w-lg">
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
            <Label htmlFor="edit-lead-owner">Owner</Label>
            <OwnerSelect
              orgId={orgId}
              id="edit-lead-owner"
              required={!isPrelead}
              disabled={!isAdmin}
              value={form.watch("assigned_to") ?? ""}
              onChange={(v) => form.setValue("assigned_to", v)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="edit-source">Source</Label>
              <Input id="edit-source" maxLength={60} {...form.register("source")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-value">Est. value</Label>
              <Input id="edit-value" type="number" min={0} {...form.register("estimated_value")} />
              <p className="text-xs text-muted-foreground">
                Carried over from the pre-lead when converted. Update only if the project budget
                changes.
              </p>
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
  workflowName,
  workflow,
  lead,
  onOpenStageDialog,
  stages,
  canUpdateStage,
  canManageRestricted,
}: {
  workflowName?: string | undefined;
  workflow: LeadWorkflowRecord & { deadline_info: StageDeadlineInfo };
  lead: Lead;
  onOpenStageDialog: (stageId?: string) => void;
  stages: InstallationStageDefinition[];
  canUpdateStage: boolean;
  canManageRestricted: boolean;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const currentStageId = workflow?.installation_stage ?? "not_started";
  const deadline = workflow?.deadline_info;

  // Active progression stages (1 to 8)
  const progressionStages = stages.filter((s) => s.id !== "not_started");
  const currentIndex = progressionStages.findIndex((s) => s.id === currentStageId);
  const currentStageObj =
    stages.find((s) => s.id === currentStageId) ?? DEFAULT_INSTALLATION_STAGES[0]!;

  const nextStage =
    currentIndex >= 0 && currentIndex < progressionStages.length - 1
      ? progressionStages[currentIndex + 1]
      : currentStageId === "not_started"
        ? progressionStages[0]
        : null;

  if (!workflow.workflow_type)
    return (
      <Card>
        <CardHeader>
          <CardTitle>Workflow assignment required</CardTitle>
          <CardDescription>
            Recorded stage: {currentStageObj.name}. Assign General Rebates, Turnkey, or a configured
            workflow to continue.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <details>
            <summary className="cursor-pointer">
              Previous stage history ({workflow.stage_history.length})
            </summary>
            {workflow.stage_history.map((item, i) => (
              <p key={i} className="mt-2 text-sm">
                {item.stageName} · {formatDate(item.enteredAt)}
                {item.notes ? ` · ${item.notes}` : ""}
              </p>
            ))}
          </details>
        </CardContent>
      </Card>
    );

  return (
    <Card className="overflow-hidden border-border/80 shadow-xs">
      <CardHeader className="bg-muted/20 border-b border-border/50 py-4 px-6 flex flex-row flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Layers className="h-5 w-5 text-primary" />
            <CardTitle className="text-base font-semibold">
              {workflowName ?? WORKFLOW_LABELS[workflow.workflow_type] ?? "Installation"} Workflow
            </CardTitle>
            <Badge
              variant="outline"
              className={cn("text-xs font-medium border ml-1", currentStageObj.color)}
            >
              {currentStageObj.name}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">{currentStageObj.description}</p>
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

          {nextStage &&
            canUpdateStage &&
            !workflowTransitionError(stages, currentStageId, nextStage.id, canManageRestricted) && (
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
            disabled={
              !canUpdateStage ||
              !!workflowTransitionError(stages, currentStageId, currentStageId, canManageRestricted)
            }
            onClick={() => onOpenStageDialog()}
          >
            Update Stage
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-6 space-y-6">
        {/* Deadline alert banner */}
        {deadline && currentStageId !== "not_started" && !currentStageObj.isTerminal ? (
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
              disabled={
                !canUpdateStage ||
                !!workflowTransitionError(
                  stages,
                  currentStageId,
                  currentStageId,
                  canManageRestricted,
                )
              }
              onClick={() => onOpenStageDialog()}
            >
              Adjust Due Date &rarr;
            </Button>
          </div>
        ) : currentStageObj.isTerminal ? (
          <div className="rounded-xl p-3.5 border border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200 text-xs flex items-center gap-2.5 shadow-xs">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              {workflow.completed_at ? (
                <strong>Installation and compliance completed.</strong>
              ) : (
                <span>Final stage reached. Use Update Stage to confirm completion.</span>
              )}
            </span>
          </div>
        ) : currentStageId === "not_started" ? (
          <div className="rounded-xl p-3.5 border border-muted bg-muted/40 text-xs flex flex-wrap items-center justify-between gap-3">
            <span className="text-muted-foreground">
              Lead captured; installation planning has not started yet. Advance to{" "}
              <strong>{nextStage?.name ?? "the first stage"}</strong> to start tracking.
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs font-medium"
              disabled={!canUpdateStage || !nextStage}
              onClick={() => nextStage && onOpenStageDialog(nextStage.id)}
            >
              Start Workflow &rarr;
            </Button>
          </div>
        ) : null}

        <LeadPipelineProgress
          stages={progressionStages}
          currentId={currentStageId}
          history={workflow.stage_history}
          canEdit={canUpdateStage}
          isAdmin={canManageRestricted}
          onSelect={onOpenStageDialog}
        />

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
