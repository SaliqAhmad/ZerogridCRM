import { userErrorMessage } from "@/lib/user-error";
import { ContextualHelp } from "@/components/app/contextual-help";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { LeadPipelineProgress } from "@/components/app/lead-pipeline-progress";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { useLeadListBack } from "@/components/app/lead-list-memory";
import { LeadSaveFeedback } from "@/components/app/lead-save-feedback";
import { PendingLabel } from "@/components/app/prelead-feedback";
import { createFileRoute, Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowLeft,
  Pencil,
  MapPin,
  MessageSquare,
  Mail,
  NotebookPen,
  UserRound,
  ListChecks,
  Phone,
  Calendar,
  Clock,
  History,
  ChevronDown,
  FileText,
  Layers,
  MoreHorizontal,
  ArrowRight,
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
  ASSESSMENT_STAGE_ID,
  MANUAL_J_STAGE_ID,
  MANUAL_J_WAIT_MESSAGE,
  nextInstallationStage,
  SKIPPED_INSTALLATION_STAGE,
  workflowCompletionStages,
  stageCompletionPrompts,
  type InstallationStageDefinition,
} from "@/lib/workflow";
import {
  inspectionResults,
  fieldsForInstallationStage,
  isInstallerReportStage,
  validateInstallationStageFields,
} from "@/lib/installation-stage-fields";
import {
  qualifyLegacyDirectLead,
  resetInstallationDemoStage,
  syncManualJTestDrive,
  updateLeadInstallationStage,
} from "@/lib/workflow.functions";
import { type LeadWorkflowRecord } from "@/lib/workflow.server";
import { LeadInstallationAssignment } from "@/components/app/lead-installation-assignment";
import { TURNKEY_PARTNERS } from "@/lib/lead-installation";
import { cn } from "@/lib/utils";
import { leadUpdateSchema, type LeadUpdate } from "@/lib/schemas";
import { useWorkspace } from "@/components/app/workspace";
import { memberName, useOrgMembers } from "@/components/app/use-org-members";
import { LeadOwnerAvatar, StatusBadge, OwnerSelect } from "@/components/app/leads-ui";
import { LeadTasksCard } from "@/components/app/tasks-ui";
import { ActivityLogForm } from "@/components/app/activity-log";
import { AssignmentNavigator } from "@/components/app/assignment-navigator";
import { assignmentNavigationSchema } from "@/lib/assignment-navigation";
import { listAssignmentNavigation } from "@/lib/household-sales.functions";
import { canLogActivity, formatActivityTime } from "@/lib/lead-activity";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/leads/$leadId")({
  validateSearch: (search: Record<string, unknown>) => {
    const assignment = assignmentNavigationSchema.safeParse(search["assignment"]);
    return assignment.success ? { assignment: assignment.data } : {};
  },
  head: () => ({
    meta: [
      { title: "Lead detail — ZeroGrid CRM" },
      { name: "description", content: "Lead timeline, notes and status history." },
      { property: "og:title", content: "Lead detail — ZeroGrid CRM" },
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

const backLinkClass =
  "inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function LeadDetailPage({ leadId }: { leadId: string }) {
  const { assignment } = Route.useSearch();
  const { activeOrg, isAdmin, hasPermission, session } = useWorkspace();
  const listBack = useLeadListBack(`${activeOrg.org_id}:${session.userId}`);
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
  const [noteExpanded, setNoteExpanded] = useState(false);
  const [activityPage, setActivityPage] = useState(1);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const stageTrigger = useRef<HTMLElement>(null);
  const nextActionHeading = useRef<HTMLHeadingElement>(null);
  const [headerFeedback, setHeaderFeedback] = useState("");
  const hash = useLocation({ select: (location) => location.hash });
  const installationTab = useRef<HTMLButtonElement>(null);
  const [tabSelection, setTabSelection] = useState<{ hash: string; value: string }>();
  const activeTab =
    tabSelection?.hash === hash
      ? tabSelection.value
      : hash.startsWith("task-")
        ? "activity"
        : "overview";
  const [closeAsLostOpen, setCloseAsLostOpen] = useState(false);
  const [lostReason, setLostReason] = useState("");

  const { data, isPending, isFetching, isError, fetchStatus, refetch } = useQuery({
    queryKey: [
      "lead",
      activeOrg.org_id,
      leadId,
      session.userId,
      activeOrg.role,
      activeOrg.custom_role,
    ],
    queryFn: () => fetchLead({ data: { orgId: activeOrg.org_id, leadId } }),
  });
  const checkManualJ = useServerFn(syncManualJTestDrive);
  const usesGoogleDrive = data?.manualJDemo === "google_drive";
  const manualJCheckLabel = usesGoogleDrive ? "Check Google Drive" : "Simulate report upload";
  const waitingForManualJ =
    !!data?.manualJDemo &&
    data.workflow.installation_stage === MANUAL_J_STAGE_ID &&
    !data.workflow.completed_at &&
    !data.isPrelead &&
    data.lead.status !== "lost";
  const manualJCheck = useQuery({
    queryKey: ["manual-j-test-drive", activeOrg.org_id, leadId, data?.workflow.stage_updated_at],
    enabled: usesGoogleDrive && waitingForManualJ && hasPermission("leads.edit"),
    queryFn: () =>
      checkManualJ({ data: { orgId: activeOrg.org_id, leadId, simulateUpload: !usesGoogleDrive } }),
    refetchInterval: (query) =>
      query.state.data === "advanced" ||
      query.state.data === "inactive" ||
      query.state.data === "disabled" ||
      query.state.data === "misconfigured"
        ? false
        : 30_000,
    retry: false,
  });
  const manualJResult = manualJCheck.data;
  useEffect(() => {
    if (manualJResult !== "advanced" && manualJResult !== "inactive") return;
    void queryClient.invalidateQueries({ queryKey: ["lead", activeOrg.org_id, leadId] });
    if (manualJResult === "advanced") {
      void queryClient.invalidateQueries({ queryKey: ["leads", activeOrg.org_id] });
      toast.success("Manual J complete. The lead moved to the next stage.");
    }
  }, [activeOrg.org_id, leadId, manualJResult, queryClient]);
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
    onError: (error) =>
      toast.error(userErrorMessage(error, "We couldn’t save the lead change. Try again.")),
  });

  const noteMutation = useMutation({
    mutationFn: (content: string) =>
      saveNote({ data: { orgId: activeOrg.org_id, leadId, note: { content } } }),
    onSuccess: async () => {
      setNote("");
      setNoteExpanded(false);
      toast.success("Note saved", { duration: 2500 });
      await queryClient.invalidateQueries({ queryKey: ["lead", activeOrg.org_id, leadId] });
    },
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
  const resetStageFn = useServerFn(resetInstallationDemoStage);
  const [stageDialogOpen, setStageDialogOpen] = useState(false);
  const [resetStageOpen, setResetStageOpen] = useState(false);
  const [targetStageId, setTargetStageId] = useState("");
  const [stageDueDate, setStageDueDate] = useState("");
  const [assessmentDate, setAssessmentDate] = useState("");
  const [stageNotes, setStageNotes] = useState("");
  const [manualJReference, setManualJReference] = useState("");
  const [completionFields, setCompletionFields] = useState<Record<string, string>>({});
  const [stageEvidence, setStageEvidence] = useState<Record<string, string>>({});
  const [completeStage, setCompleteStage] = useState(false);
  const stageReset = useMutation({
    mutationFn: (input: { stageId: string; expectedUpdatedAt: string }) =>
      resetStageFn({ data: { orgId: activeOrg.org_id, leadId, ...input } }),
    onSuccess: async () => {
      setResetStageOpen(false);
      setStageDialogOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["lead", activeOrg.org_id, leadId] }),
        queryClient.invalidateQueries({ queryKey: ["leads", activeOrg.org_id] }),
      ]);
      toast.success("Demo stage reset");
    },
    onError: (error: Error) =>
      toast.error(userErrorMessage(error, "Couldn’t reset the demo stage.")),
  });
  const stageMutation = useMutation({
    mutationFn: (input: {
      stageId: string;
      stageDueDate?: string | null;
      assessmentDate?: string;
      manualJCompletion?: { reference: string; stageUpdatedAt: string };
      stageCompletion?: {
        stageId: string;
        stageUpdatedAt: string;
        fields: Record<string, string>;
        skip?: boolean;
      };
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
          stageDueDate: input.stageDueDate,
          assessmentDate: input.assessmentDate,
          manualJCompletion: input.manualJCompletion,
          stageCompletion: input.stageCompletion,
          notes: input.notes,
          complete: input.complete,
          evidence: input.evidence,
        },
      }),
    onSuccess: async (updated, input) => {
      await queryClient.invalidateQueries();
      setHeaderFeedback(
        input.assessmentDate
          ? "Assessment date saved"
          : input.manualJCompletion
            ? "Manual J complete. The lead moved to the next stage."
            : input.stageCompletion
              ? input.stageCompletion.skip
                ? "Stage skipped"
                : updated.completed_at
                  ? "Installation completed"
                  : "Installation stage completed"
              : input.complete
                ? "Installation completed"
                : "Installation stage updated",
      );
      setStageDialogOpen(false);
      setStageNotes("");
    },
  });

  const onOpenStageDialog = (stageId?: string, complete = false) => {
    if (stageMutation.isPending) return;
    stageTrigger.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const current = data?.workflow?.installation_stage ?? "not_started";
    setTargetStageId(stageId ?? current);
    setAssessmentDate(data?.workflow.stage_evidence?.[ASSESSMENT_STAGE_ID]?.assessmentDate ?? "");
    setStageDueDate(!stageId || stageId === current ? (data?.workflow?.stage_due_date ?? "") : "");
    setStageNotes("");
    setManualJReference(data?.workflow.stage_evidence?.[MANUAL_J_STAGE_ID]?.reference ?? "");
    const selected = stageId ?? current;
    const selectedStage = data?.stages.find((stage) => stage.id === selected);
    const details = data?.workflow.stage_evidence?.[selected]?.details;
    const hasInstaller = fieldsForInstallationStage(selectedStage)?.some(
      (field) => field.id === "installer",
    );
    setCompletionFields({
      ...details,
      ...(hasInstaller
        ? {
            installer:
              details?.["installer"] ||
              data?.workflow.installer?.name ||
              TURNKEY_PARTNERS.energy_hero,
          }
        : {}),
    });
    setStageEvidence({});
    setCompleteStage(complete);
    stageMutation.reset();
    setStageDialogOpen(true);
  };

  const backLink = assignment ? (
    <Link
      className={backLinkClass}
      to="/inbox"
      search={{
        view: "assigned",
        ...(assignment.owner === "mine" ? {} : { owner: assignment.owner }),
        ...(assignment.search ? { householdSearch: assignment.search } : {}),
        ...(assignment.status ? { householdStatus: assignment.status } : {}),
      }}
    >
      <ArrowLeft aria-hidden="true" className="size-4" /> Assigned households
    </Link>
  ) : listBack.list === "inquiries" || (!listBack.list && data?.isPrelead) ? (
    <Link
      to="/inbox"
      search={{ view: "inquiries" }}
      className={backLinkClass}
      onClick={listBack.back}
    >
      <ArrowLeft aria-hidden="true" className="size-4" /> Back to inquiries
    </Link>
  ) : (
    <Link to="/leads" className={backLinkClass} onClick={listBack.back}>
      <ArrowLeft aria-hidden="true" className="size-4" /> Back to leads
    </Link>
  );
  const retryLead = (
    <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>
      <PendingLabel pending={isFetching} label="Retrying…">
        Retry
      </PendingLabel>
    </Button>
  );

  if (!data) {
    return (
      <div className="mx-auto max-w-screen-xl space-y-3 px-4 pt-3 sm:px-6 lg:px-8">
        {backLink}
        {isPending ? (
          <>
            <p role="status" className="text-sm font-medium">
              {fetchStatus === "paused" ? "Waiting for a connection…" : "Loading lead…"}
            </p>
            <div aria-hidden="true" className="space-y-3">
              <Skeleton className="h-6 w-40 motion-reduce:animate-none" />
              <Skeleton className="h-16 w-full max-w-md motion-reduce:animate-none" />
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <LeadSaveFeedback message="Couldn’t load this lead." error />
            {retryLead}
          </div>
        )}
      </div>
    );
  }

  const { lead, workflow, stages, notes, activities } = data;
  const targetStage = stages.find((stage) => stage.id === targetStageId);
  const targetFields = fieldsForInstallationStage(targetStage);
  const isStructuredDialog = Boolean(
    targetFields || targetStage?.proposalStage || targetStageId === SKIPPED_INSTALLATION_STAGE,
  );
  const isCurrentStructuredDialog =
    isStructuredDialog && targetStageId === workflow.installation_stage;
  const isNextStepForm = isStructuredDialog && !isCurrentStructuredDialog;
  const selectedEvidence = workflow.stage_evidence?.[targetStageId];
  const reviewStructured =
    isStructuredDialog &&
    Boolean(selectedEvidence) &&
    (!isCurrentStructuredDialog || Boolean(workflow.completed_at));
  const isAssessmentDialog = targetStageId === ASSESSMENT_STAGE_ID;
  const manualJEvidence = workflow.stage_evidence?.[MANUAL_J_STAGE_ID];
  const googleReport =
    manualJEvidence?.manualJReport?.source === "google_drive"
      ? manualJEvidence.manualJReport
      : null;
  const isCurrentManualJ = workflow.installation_stage === MANUAL_J_STAGE_ID;
  const isCurrentManualJDialog = targetStageId === MANUAL_J_STAGE_ID && isCurrentManualJ;
  const showManualJStatus = isCurrentManualJDialog && waitingForManualJ;
  const enteringManualJDemo =
    !!data.manualJDemo &&
    targetStageId === MANUAL_J_STAGE_ID &&
    workflow.installation_stage !== MANUAL_J_STAGE_ID &&
    !manualJEvidence;
  const showManualJReport =
    targetStageId === MANUAL_J_STAGE_ID && !!manualJEvidence && !isCurrentManualJDialog;
  const viewAssessment =
    isAssessmentDialog &&
    (Boolean(workflow.completed_at) ||
      stages.findIndex((stage) => stage.id === workflow.installation_stage) >
        stages.findIndex((stage) => stage.id === ASSESSMENT_STAGE_ID));
  const needsAssessmentDate =
    workflow.installation_stage === ASSESSMENT_STAGE_ID &&
    !workflow.stage_evidence?.[ASSESSMENT_STAGE_ID];
  const completionStages = workflowCompletionStages(
    stages,
    workflow.installation_stage,
    targetStageId,
    completeStage,
  ).filter((stage) => stage.id !== ASSESSMENT_STAGE_ID);
  const currentStage =
    stages.find((stage) => stage.id === workflow.installation_stage) ??
    DEFAULT_INSTALLATION_STAGES[0];
  const canEditLead = hasPermission("leads.edit");
  const canUpdateStage = canEditLead && Boolean(workflow.workflow_type);
  const canResetDemoStage = Boolean(data.installationDemo) && isAdmin && canUpdateStage;
  const canManageRestricted = isAdmin;
  const members = membersQuery.data;
  const canMarkLost =
    !data.isPrelead && canEditLead && lead.status !== "lost" && lead.status !== "won";
  const canCreateProposal = hasPermission("proposals.create") && !data.proposalError;
  const canSetUpWorkflow =
    isAdmin &&
    lead.source === "manual" &&
    (lead.status === "new" || lead.status === "qualified") &&
    !data.isPrelead &&
    !workflow.workflow_type &&
    (!workflow.installation_stage || workflow.installation_stage === "not_started");
  const workflowName =
    data.workflowOptions.find(({ id }) => id === workflow.workflow_type)?.name ??
    (workflow.workflow_type && WORKFLOW_LABELS[workflow.workflow_type]) ??
    "Installation workflow";
  const progressionStages = stages.filter(({ id }) => id !== "not_started");
  const stagePosition = progressionStages.findIndex(({ id }) => id === workflow.installation_stage);
  const nextStage = nextInstallationStage(progressionStages, workflow.installation_stage);
  const canEditCurrentStage =
    canUpdateStage &&
    !workflowTransitionError(
      stages,
      workflow.installation_stage,
      workflow.installation_stage,
      canManageRestricted,
    );
  const canMoveToNextStage =
    canUpdateStage &&
    !needsAssessmentDate &&
    !workflow.completed_at &&
    nextStage &&
    !workflowTransitionError(
      stages,
      workflow.installation_stage,
      nextStage.id,
      canManageRestricted,
    );
  const currentStructured = Boolean(
    fieldsForInstallationStage(currentStage) ||
    currentStage.proposalStage ||
    currentStage.id === SKIPPED_INSTALLATION_STAGE,
  );
  const canAdvance = canMoveToNextStage && !isCurrentManualJ && !currentStructured;
  const canCompleteStructured =
    canEditCurrentStage &&
    !workflow.completed_at &&
    lead.status !== "lost" &&
    (Boolean(canMoveToNextStage) || currentStage.isTerminal);
  const saveStructured = (skip = false) =>
    stageMutation.mutate({
      stageId: nextStage?.id ?? currentStage.id,
      stageDueDate: null,
      complete: false,
      evidence: {},
      stageCompletion: {
        stageId: currentStage.id,
        stageUpdatedAt: workflow.stage_updated_at,
        fields: completionFields,
        skip,
      },
    });
  let validStageFields = false;
  if (targetFields && isCurrentStructuredDialog) {
    try {
      validateInstallationStageFields(targetFields, completionFields);
      validStageFields = true;
    } catch {
      // The form identifies required inputs before submission.
    }
  }
  const deadline = workflow.deadline_info;
  const proposalAction = canCreateProposal && (
    <Button asChild className="min-h-11">
      <Link to="/proposals/builder" search={{ leadId: lead.id }}>
        <FileText aria-hidden="true" /> Create proposal
      </Link>
    </Button>
  );
  const currentEvidence = workflow.stage_evidence?.[currentStage.id];
  const savedProposal =
    currentStage.proposalStage && currentEvidence?.proposalId ? currentEvidence : null;
  const advanceBlockedReason = needsAssessmentDate
    ? "Save the assessment date to move to the next stage."
    : isCurrentManualJ
      ? waitingForManualJ
        ? MANUAL_J_WAIT_MESSAGE
        : "Record the Manual J report to move to the next stage."
      : currentStructured
        ? "Open the current step to continue."
        : undefined;
  const advanceRestriction =
    advanceBlockedReason ??
    (canUpdateStage && nextStage
      ? workflowTransitionError(
          stages,
          workflow.installation_stage,
          nextStage.id,
          canManageRestricted,
        )
      : null);
  const manualJStatus = () => {
    if (!canUpdateStage) return MANUAL_J_WAIT_MESSAGE;
    const drive = usesGoogleDrive ? "Google Drive" : "the test Drive";
    if (manualJCheck.isFetching) return `Checking ${drive}…`;
    if (manualJResult === "misconfigured")
      return "The Google Drive connection needs to be configured.";
    if (manualJCheck.isError || manualJResult === "unavailable")
      return `Couldn’t check ${drive}. Try again.`;
    if (manualJResult === "folder_missing") return "Waiting for a folder matching the lead name.";
    if (manualJResult === "folder_ambiguous") return "Multiple folders match this lead name.";
    if (manualJResult === "report_missing")
      return "Waiting for a Manual J PDF in the client folder.";
    if (manualJResult === "report_ambiguous") return "Multiple Manual J PDFs match in this folder.";
    if (manualJResult === "advanced" || manualJResult === "inactive")
      return "Refreshing the stage…";
    return `Waiting for a report in ${drive}.`;
  };
  const advanceAction = !canCreateProposal && canAdvance && nextStage && (
    <Button className="min-h-11" onClick={() => onOpenStageDialog(nextStage.id)}>
      {stagePosition < 0 ? "Start workflow" : "Advance stage"}
      <ArrowRight aria-hidden="true" />
    </Button>
  );
  const manualJAction = waitingForManualJ && canUpdateStage && (
    <Button
      variant="outline"
      className="min-h-11"
      disabled={manualJCheck.isFetching}
      onClick={() => void manualJCheck.refetch()}
    >
      <PendingLabel pending={manualJCheck.isFetching} label="Checking…">
        {manualJCheckLabel}
      </PendingLabel>
    </Button>
  );
  const currentStepAction = canEditCurrentStage && !waitingForManualJ && !workflow.completed_at && (
    <Button
      variant={canCreateProposal || canAdvance ? "outline" : "default"}
      className="min-h-11 shadow-none"
      onClick={() =>
        onOpenStageDialog(undefined, currentStage.isTerminal && !workflow.completed_at)
      }
    >
      {currentStructured
        ? savedProposal
          ? "Continue workflow"
          : "Open current step"
        : isCurrentManualJ
          ? "Open Manual J"
          : currentStage.id === ASSESSMENT_STAGE_ID
            ? currentEvidence?.assessmentDate
              ? "Edit assessment date"
              : "Record assessment date"
            : currentStage.isTerminal
              ? "Confirm completion"
              : "Update stage"}
    </Button>
  );
  const nextAction =
    lead.status !== "lost" &&
    !workflow.completed_at &&
    (canSetUpWorkflow ? (
      <Button
        className="min-h-11"
        onClick={() => document.getElementById("lead-workflow-setup")?.focus()}
      >
        Choose a workflow
      </Button>
    ) : workflow.workflow_type ? (
      proposalAction || advanceAction || manualJAction || currentStepAction
    ) : null);
  const nextActionDetail =
    lead.status === "lost"
      ? "This lead is closed."
      : workflow.completed_at
        ? "Installation complete."
        : waitingForManualJ
          ? manualJStatus()
          : needsAssessmentDate
            ? "Assessment date needed."
            : !workflow.workflow_type
              ? data.isPrelead
                ? "Choose an installation workflow when moving this household to Leads."
                : "No installation workflow assigned."
              : (advanceRestriction ?? (nextStage ? `Up next · ${nextStage.name}` : undefined));
  const stageWorkspace = (
    <section
      aria-labelledby="lead-stage-heading"
      className="min-w-0 overflow-hidden rounded-xl border bg-card"
    >
      <div className="space-y-3 p-3 sm:space-y-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs text-muted-foreground sm:text-sm">
          <span className="inline-flex items-center gap-2">
            <Layers aria-hidden="true" className="size-4" /> {workflowName}
          </span>
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
            {workflow.completed_at
              ? "Installation complete"
              : stagePosition >= 0
                ? `Stage ${stagePosition + 1} of ${progressionStages.length}`
                : "Ready to start"}
          </span>
        </div>
        <div className="space-y-2">
          <h2
            id="lead-stage-heading"
            className="break-words text-lg font-semibold tracking-tight sm:text-2xl"
          >
            {currentStage.name}
          </h2>
          {deadline.dueDateFormatted &&
            !workflow.completed_at &&
            !currentEvidence?.assessmentDate && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground sm:text-sm">
                <Calendar aria-hidden="true" className="size-4" />
                <span>Target {deadline.dueDateFormatted}</span>
                {deadline.isOverdue && deadline.daysRemaining !== null && (
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-xs font-medium",
                      deadline.badgeClass,
                    )}
                  >
                    {Math.abs(deadline.daysRemaining)}{" "}
                    {Math.abs(deadline.daysRemaining) === 1 ? "day" : "days"} overdue
                  </span>
                )}
              </p>
            )}
          {currentStage.proposalStage && data.proposalError && (
            <p className="text-sm text-muted-foreground">{data.proposalError}</p>
          )}
          {!workflow.completed_at && currentStage.isTerminal && (
            <p className="text-sm text-muted-foreground">
              Confirm completion to finish the installation.
            </p>
          )}
        </div>
        {currentEvidence?.reference && (
          <dl className="rounded-lg border bg-muted/25 px-3 py-2.5 text-sm">
            <dt className="text-xs font-medium text-muted-foreground">
              {currentEvidence.assessmentDate ? "Assessment date" : "Recorded evidence"}
            </dt>
            <dd className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
              {currentEvidence.assessmentDate
                ? formatDate(currentEvidence.assessmentDate)
                : currentEvidence.reference}
            </dd>
          </dl>
        )}
        <div className="flex flex-wrap items-center gap-2 max-sm:[&>a]:min-h-11 max-sm:[&>a]:px-3 max-sm:[&>a]:text-xs max-sm:[&>button]:min-h-11 max-sm:[&>button]:px-3 max-sm:[&>button]:text-xs">
          {proposalAction}
          {advanceAction}
          {waitingForManualJ && (
            <p className="text-sm text-muted-foreground" role="status">
              {manualJStatus()}
            </p>
          )}
          {manualJAction}
          {currentStepAction}
          {canResetDemoStage && stagePosition >= 0 && (
            <Button
              variant="outline"
              disabled={stageMutation.isPending || stageReset.isPending || manualJCheck.isFetching}
              onClick={() => {
                setTargetStageId(currentStage.id);
                setResetStageOpen(true);
              }}
            >
              Reset stage
            </Button>
          )}
        </div>
      </div>
      {!workflow.completed_at && nextStage && (
        <div className="space-y-1 border-t bg-muted/30 px-3 py-2 sm:px-6 sm:py-3">
          <p className="text-xs font-medium text-muted-foreground">Up next</p>
          <p className="break-words text-sm font-medium">{nextStage.name}</p>
          {advanceRestriction && (
            <p className="text-xs text-muted-foreground">{advanceRestriction}</p>
          )}
        </div>
      )}
    </section>
  );

  const activityPageCount = Math.max(1, Math.ceil(activities.length / 15));
  const currentActivityPage = Math.min(activityPage, activityPageCount);
  const activityOffset = (currentActivityPage - 1) * 15;
  const activityPaging = activities.length > 15 && (
    <nav
      aria-label="Activity pages"
      className="flex shrink-0 items-center justify-between gap-2 border-t px-4 py-3 sm:px-5"
    >
      <Button
        variant="outline"
        size="sm"
        className="min-h-11"
        disabled={currentActivityPage === 1}
        onClick={() => setActivityPage(currentActivityPage - 1)}
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Previous
      </Button>
      <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
        {currentActivityPage} / {activityPageCount}
      </span>
      <Button
        variant="outline"
        size="sm"
        className="min-h-11"
        disabled={currentActivityPage === activityPageCount}
        onClick={() => setActivityPage(currentActivityPage + 1)}
      >
        Next
        <ArrowRight className="size-4" aria-hidden="true" />
      </Button>
    </nav>
  );
  const activityTimeline = (
    limit = activities.length,
    offset = 0,
    recent = false,
    scrollAfterTen = false,
  ) =>
    activities.length === 0 ? (
      <p className="py-2 text-sm text-muted-foreground">No activity recorded.</p>
    ) : (
      <ul
        className={cn(
          "relative space-y-0",
          recent &&
            "max-sm:[&>li:nth-child(n+6)]:hidden max-sm:[&>li:nth-child(5)]:pb-0 max-sm:[&>li:nth-child(5)]:before:hidden",
        )}
        tabIndex={scrollAfterTen ? 0 : undefined}
        aria-label={scrollAfterTen ? "Scrollable activity timeline" : undefined}
        ref={(list) => {
          if (!list || !scrollAfterTen) return;
          const measure = () => {
            const eleventh = list.children[10] as HTMLElement | undefined;
            const first = list.children[0] as HTMLElement | undefined;
            list.style.maxHeight =
              eleventh && first ? `${eleventh.offsetTop - first.offsetTop}px` : "";
            list.style.overflowY = eleventh ? "auto" : "";
            list.style.overscrollBehavior = "contain";
          };
          measure();
          const observer = new ResizeObserver(measure);
          observer.observe(list);
          Array.from(list.children)
            .slice(0, 10)
            .forEach((child) => observer.observe(child));
          return () => observer.disconnect();
        }}
      >
        {activities.slice(offset, offset + limit).map((a) => {
          const contact = ["call_logged", "text_logged", "visit_logged"].includes(a.event_type);
          const Icon =
            a.event_type === "call_logged"
              ? Phone
              : a.event_type === "text_logged"
                ? MessageSquare
                : a.event_type === "visit_logged"
                  ? MapPin
                  : a.event_type === "note_added"
                    ? NotebookPen
                    : Layers;
          return (
            <li
              key={a.id}
              className="relative flex gap-3 pb-5 text-sm last:pb-0 before:absolute before:bottom-0 before:left-4 before:top-8 before:w-px before:bg-border last:before:hidden"
            >
              <span
                className={cn(
                  "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full",
                  contact
                    ? "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"
                    : a.event_type === "note_added"
                      ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                      : "bg-brand-soft text-primary",
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="whitespace-pre-wrap font-medium leading-relaxed [overflow-wrap:anywhere]">
                  {a.description ?? a.event_type.replaceAll("_", " ")}
                </p>
                {a.note &&
                  a.description !== `Call: ${a.note}` &&
                  a.description !== `Text: ${a.note}` &&
                  a.description !== `Visit: ${a.note}` && (
                    <p className="mt-1 rounded-md bg-muted/40 px-2.5 py-2 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                      {a.note}
                    </p>
                  )}
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <ProfileAvatar
                      name={a.actor}
                      path={a.avatarPath}
                      className="size-4 text-[9px]"
                    />
                    {a.actor}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {contact ? formatActivityTime(a.occurredAt) : formatDate(a.created_at)}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    );

  return (
    <>
      <div
        data-leads-page
        className="mx-auto max-w-screen-xl space-y-3 px-4 pt-2 pb-24 sm:px-6 lg:px-8"
      >
        <div className="-mb-1">{backLink}</div>
        <header className="space-y-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-2 sm:gap-x-3 sm:gap-y-4">
            <div className="min-w-0">
              <h1 className="break-words text-xl font-semibold leading-tight tracking-tight sm:text-2xl md:text-3xl">
                {lead.name}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                <StatusBadge status={lead.status} customColor={lead.status_color} />
                {lead.service_type && lead.service_type !== "hvac" && (
                  <span className="capitalize">{lead.service_type}</span>
                )}
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <UserRound className="size-3.5 shrink-0" aria-hidden="true" />
                  {members
                    ? memberName(members, lead.assigned_to) || "Unassigned"
                    : lead.assigned_to
                      ? "Team member"
                      : "Unassigned"}
                </span>
              </div>
            </div>
            <section
              aria-labelledby="lead-next-action"
              className="col-span-2 row-start-2 space-y-2 overflow-hidden rounded-xl border border-border bg-card px-4 py-4 shadow-none sm:px-5"
            >
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="min-w-0 space-y-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-brand-soft px-2 py-1 font-semibold text-primary">
                      <Layers className="size-3.5" aria-hidden="true" />
                      Current stage
                    </span>
                    {workflow.workflow_type && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{workflowName}</span>
                      </>
                    )}
                  </p>
                  <h2
                    id="lead-next-action"
                    ref={nextActionHeading}
                    tabIndex={-1}
                    className="break-words text-lg font-semibold leading-snug tracking-tight sm:text-xl"
                  >
                    {workflow.workflow_type ? currentStage.name : "Workflow"}
                  </h2>
                  <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {nextActionDetail}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:pt-1 max-sm:[&>a]:flex-1 max-sm:[&>button]:flex-1 sm:border-l sm:border-border sm:pl-5">
                  {nextAction}
                </div>
              </div>
              <LeadSaveFeedback message={headerFeedback} />
            </section>
            {(canEditLead || isAdmin) && (
              <div
                className="col-start-2 row-start-1 flex items-center gap-0 sm:gap-1"
                role="group"
                aria-label="Lead actions"
              >
                {canEditLead && (
                  <Button
                    ref={editTrigger}
                    variant="outline"
                    className="size-11 p-0 shadow-none max-sm:border-transparent max-sm:bg-transparent sm:h-9 sm:w-auto sm:px-3"
                    aria-label="Edit lead"
                    onClick={() => setEditOpen(true)}
                  >
                    <Pencil className="size-4" aria-hidden="true" />{" "}
                    <span className="hidden sm:inline">Edit lead</span>
                  </Button>
                )}
                {(canMarkLost || isAdmin) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-11"
                        aria-label="More lead actions"
                        title="More lead actions"
                      >
                        <MoreHorizontal aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {canMarkLost && (
                        <DropdownMenuItem onSelect={() => setCloseAsLostOpen(true)}>
                          Mark as lost
                        </DropdownMenuItem>
                      )}
                      {isAdmin && (
                        <DropdownMenuItem onSelect={() => setArchiveOpen(true)}>
                          Archive lead
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            )}
          </div>
          {lead.status === "lost" && lead.lost_reason && (
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
              Lost reason: {lead.lost_reason}
            </p>
          )}
          {isError && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="status" className="text-sm text-muted-foreground">
                Couldn’t refresh this lead. Showing the last loaded details.
              </p>
              {retryLead}
            </div>
          )}
        </header>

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

        {canSetUpWorkflow && (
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
                  <SelectTrigger
                    id="lead-workflow-setup"
                    aria-label="Workflow for this direct Lead"
                    className="w-56"
                  >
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
                  {userErrorMessage(
                    repair.error,
                    "We couldn’t repair this lead’s workflow. Try again.",
                  )}
                </p>
              )}
            </CardContent>
          </Card>
        )}
        <Tabs
          value={activeTab}
          onValueChange={(value) => setTabSelection({ hash, value })}
          className="min-w-0 space-y-4"
        >
          <TabsList
            aria-label="Lead sections"
            className="flex h-auto w-full max-w-full flex-nowrap justify-start gap-0 rounded-none border-b border-border bg-transparent p-0 md:h-auto md:justify-start [&>button]:min-h-11 [&>button]:flex-col [&>button]:flex-1 [&>button]:gap-0.5 sm:[&>button]:min-h-11 sm:[&>button]:flex-row sm:[&>button]:gap-2 [&>button]:rounded-none [&>button]:border-b-2 [&>button]:border-transparent [&>button]:px-2 [&>button]:text-[10px] [&>button]:data-[state=active]:border-primary [&>button]:data-[state=active]:bg-transparent [&>button]:data-[state=active]:shadow-none sm:[&>button]:flex-none sm:[&>button]:px-4 sm:[&>button]:text-sm"
          >
            <TabsTrigger value="overview">
              <UserRound className="size-3.5 sm:size-4" aria-hidden="true" />
              Overview
            </TabsTrigger>
            <TabsTrigger value="activity">
              <ListChecks className="size-3.5 sm:size-4" aria-hidden="true" />
              <span className="sm:hidden">Tasks</span>
              <span className="hidden sm:inline">Activity &amp; tasks</span>
            </TabsTrigger>
            {workflow.workflow_type && (
              <TabsTrigger ref={installationTab} value="installation">
                <Layers className="size-3.5 sm:size-4" aria-hidden="true" />
                Installation
              </TabsTrigger>
            )}
          </TabsList>
          <TabsContent value="overview">
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="min-w-0 space-y-4">
                <Card className="min-w-0 shadow-none">
                  <CardHeader className="border-b px-4 py-3 sm:px-5">
                    <h2 className="flex items-center gap-2 text-sm font-semibold">
                      <UserRound className="size-4 text-muted-foreground" aria-hidden="true" />
                      Contact &amp; lead details
                    </h2>
                  </CardHeader>
                  <CardContent className="p-4 sm:p-5">
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                      <Detail
                        className="col-span-2"
                        label="Property address"
                        value={
                          <span className="flex items-start gap-2">
                            <MapPin
                              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                            {lead.address ?? "Not provided"}
                          </span>
                        }
                      />
                      <Detail
                        className="min-w-0"
                        label="Phone"
                        value={
                          lead.phone ? (
                            <a
                              href={`tel:${lead.phone.replace(/[^+\d]/g, "")}`}
                              className="inline-flex min-h-11 max-w-full items-center gap-1.5 [overflow-wrap:anywhere] hover:underline sm:min-h-0"
                            >
                              <Phone
                                className="size-4 shrink-0 text-muted-foreground"
                                aria-hidden="true"
                              />
                              {lead.phone}
                            </a>
                          ) : (
                            "Not provided"
                          )
                        }
                      />
                      <Detail
                        className="min-w-0"
                        label="Email"
                        value={
                          lead.email ? (
                            <a
                              href={`mailto:${lead.email}`}
                              className="inline-flex min-h-11 max-w-full items-center gap-2 hover:underline sm:min-h-0"
                            >
                              <Mail
                                className="size-4 shrink-0 text-muted-foreground"
                                aria-hidden="true"
                              />
                              <span className="min-w-0 [overflow-wrap:anywhere]">{lead.email}</span>
                            </a>
                          ) : (
                            "Not provided"
                          )
                        }
                      />
                    </dl>
                    <div className="my-4 border-t" />
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
                      <Detail
                        className="col-span-2"
                        label="Lead owner"
                        value={
                          lead.assigned_to ? (
                            <div className="flex items-center gap-2">
                              <LeadOwnerAvatar members={members} ownerId={lead.assigned_to} />
                              <span>
                                {members ? memberName(members, lead.assigned_to) : "Team member"}
                              </span>
                            </div>
                          ) : (
                            "Unassigned"
                          )
                        }
                      />
                      <Detail
                        label="Source"
                        value={
                          <span className="capitalize">{lead.source.replace(/[-_]/g, " ")}</span>
                        }
                      />
                      <Detail
                        label="Estimated value"
                        value={
                          lead.estimated_value != null
                            ? formatCurrency(Number(lead.estimated_value))
                            : "Not set"
                        }
                      />
                      <Detail label="Added" value={formatDate(lead.created_at)} />
                      {lead.notes && (
                        <Detail
                          className="col-span-2 rounded-lg bg-muted/40 p-3"
                          label="Intake notes"
                          value={lead.notes}
                        />
                      )}
                    </dl>
                  </CardContent>
                </Card>
                <Card className="min-w-0 shadow-none">
                  <CardHeader className="flex-row items-center justify-between space-y-0 border-b px-4 py-3 sm:px-5">
                    <h2 className="flex items-center gap-2 text-sm font-semibold">
                      <NotebookPen className="size-4 text-muted-foreground" aria-hidden="true" />
                      Notes
                    </h2>
                    <span className="rounded-md bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                      {notes.length}
                    </span>
                  </CardHeader>
                  <CardContent className="space-y-3 p-3 sm:p-4">
                    {canEditLead && (
                      <form
                        className="space-y-2"
                        aria-busy={noteMutation.isPending}
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (note.trim() && !noteMutation.isPending)
                            noteMutation.mutate(note.trim());
                        }}
                      >
                        <Textarea
                          aria-label="New lead note"
                          className="min-h-11 resize-y rounded-lg border-border bg-background/50 p-3 shadow-none focus-visible:ring-2"
                          rows={noteExpanded || note.trim() ? 2 : 1}
                          placeholder="Add a note…"
                          onFocus={() => setNoteExpanded(true)}
                          onBlur={() => {
                            if (!note.trim()) setNoteExpanded(false);
                          }}
                          value={note}
                          disabled={noteMutation.isPending}
                          onChange={(e) => {
                            if (!noteMutation.isIdle) noteMutation.reset();
                            setNote(e.target.value);
                          }}
                        />
                        <LeadSaveFeedback
                          error={noteMutation.isError}
                          message={
                            noteMutation.isError
                              ? userErrorMessage(
                                  noteMutation.error,
                                  "Couldn’t save the note. Try again.",
                                )
                              : undefined
                          }
                        />
                        {(noteExpanded || note.trim()) && (
                          <div className="flex justify-end">
                            <Button
                              type="submit"
                              size="sm"
                              className="min-h-11"
                              disabled={!note.trim() || noteMutation.isPending}
                            >
                              <PendingLabel pending={noteMutation.isPending} label="Saving…">
                                {noteMutation.isError ? "Try again" : "Add note"}
                              </PendingLabel>
                            </Button>
                          </div>
                        )}
                      </form>
                    )}

                    {notes.length === 0 ? (
                      <p className="border-t pt-3 text-sm text-muted-foreground">No notes yet.</p>
                    ) : (
                      <ul className="divide-y divide-border border-t">
                        {notes.map((n) => (
                          <li key={n.id} className="py-3 last:pb-0">
                            <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
                              {n.content}
                            </p>
                            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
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
              <Card className="min-w-0 shadow-none">
                <CardHeader className="flex-row items-center justify-between space-y-0 border-b px-4 py-3 sm:px-5">
                  <h2 className="text-sm font-semibold">Recent activity</h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="hidden min-h-11 sm:inline-flex"
                    onClick={() => {
                      setActivityPage(1);
                      setTabSelection({ hash, value: "activity" });
                    }}
                  >
                    View all <ArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                  <Sheet
                    onOpenChange={(open) => {
                      if (open) setActivityPage(1);
                    }}
                  >
                    <SheetTrigger asChild>
                      <Button variant="ghost" size="sm" className="min-h-11 sm:hidden">
                        View all <ArrowRight className="size-4" aria-hidden="true" />
                      </Button>
                    </SheetTrigger>
                    <SheetContent
                      side="bottom"
                      className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-t-2xl bg-card p-0"
                    >
                      <div
                        className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border"
                        aria-hidden="true"
                      />
                      <SheetHeader className="shrink-0 border-b px-4 py-4 pr-14 text-left">
                        <SheetTitle className="flex items-center gap-2">
                          <span className="flex size-8 items-center justify-center rounded-lg bg-brand-soft text-primary">
                            <Clock className="size-4" aria-hidden="true" />
                          </span>
                          Activity
                          <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">
                            {activities.length}
                          </span>
                        </SheetTitle>
                        <SheetDescription>{lead.name} · Full activity history</SheetDescription>
                      </SheetHeader>
                      <div className="min-h-0 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                        {activityTimeline()}
                      </div>
                      {hasPermission("leads.edit") && canLogActivity(activeOrg.role) && (
                        <div className="shrink-0 border-t bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [&_button]:w-full [&_button]:justify-center [&_button]:border-primary/20 [&_button]:bg-brand-soft [&_button]:text-primary [&_button]:shadow-none">
                          <ActivityLogForm orgId={activeOrg.org_id} leadId={leadId} />
                        </div>
                      )}
                    </SheetContent>
                  </Sheet>
                </CardHeader>
                <CardContent className="p-4 sm:p-5">{activityTimeline(8, 0, true)}</CardContent>
              </Card>
            </div>
          </TabsContent>
          <TabsContent value="activity">
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <Card className="hidden min-w-0 shadow-none sm:block">
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b px-4 py-3 sm:px-5">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
                    Activity timeline
                  </h2>
                  {hasPermission("leads.edit") && canLogActivity(activeOrg.role) ? (
                    <div>
                      <ActivityLogForm orgId={activeOrg.org_id} leadId={leadId} />
                    </div>
                  ) : null}
                </CardHeader>
                <CardContent className="p-4 sm:p-5">
                  {activityTimeline(15, activityOffset, false, true)}
                </CardContent>
                {activityPaging}
              </Card>
              <LeadTasksCard orgId={activeOrg.org_id} leadId={leadId} />
            </div>
          </TabsContent>
          <TabsContent value="installation" className="space-y-4">
            {workflow.workflow_type && (
              <>
                {stageWorkspace}
                <LeadInstallationStepperCard
                  workflow={workflow}
                  stages={progressionStages}
                  canUpdateStage={canUpdateStage}
                  canManageRestricted={canManageRestricted}
                  canReviewForReset={canResetDemoStage}
                  advanceBlockedReason={advanceBlockedReason}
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

      <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive this lead?</AlertDialogTitle>
            <AlertDialogDescription>
              The lead will leave active lists. Its history remains available, and you can restore
              it from the Archived leads view.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteMutation.mutate()}>Archive</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <EditLeadDialog
        lead={lead}
        isPrelead={data.isPrelead}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={() => setHeaderFeedback("Lead changes saved")}
        restoreFocus={() => editTrigger.current?.focus({ preventScroll: true })}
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
      <AlertDialog open={resetStageOpen} onOpenChange={setResetStageOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset test workflow to {targetStage?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This clears workflow history and evidence for this step and later steps on the demo
              lead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={stageReset.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={stageReset.isPending || !canResetDemoStage}
              onClick={(event) => {
                event.preventDefault();
                stageReset.mutate({
                  stageId: targetStageId,
                  expectedUpdatedAt: workflow.stage_updated_at,
                });
              }}
            >
              {stageReset.isPending ? "Resetting…" : "Reset stage"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Installation Stage Transition Dialog */}
      <Dialog
        open={stageDialogOpen}
        onOpenChange={(open) => {
          if (!stageMutation.isPending) setStageDialogOpen(open);
        }}
      >
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-auto motion-reduce:animate-none sm:max-w-md"
          aria-busy={stageMutation.isPending}
          onCloseAutoFocus={(event) => {
            const target = stageTrigger.current?.isConnected
              ? stageTrigger.current
              : nextActionHeading.current;
            if (target) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-primary" />
              {isAssessmentDialog
                ? "Assessment"
                : completeStage
                  ? "Confirm installation completion"
                  : targetStage?.name}
            </DialogTitle>
            <DialogDescription>
              {showManualJStatus
                ? usesGoogleDrive
                  ? "Upload the PDF to the client’s Google Drive folder. The CRM advances when it finds one matching report."
                  : "Simulate adding a report to the client’s Drive folder to see how the CRM advances the lead."
                : isCurrentManualJDialog
                  ? "Enter the report filename or link to complete Manual J and move to the next step."
                  : showManualJReport
                    ? "The CRM completed this stage after matching a report."
                    : enteringManualJDemo
                      ? usesGoogleDrive
                        ? "Google Drive checking starts when you enter Manual J."
                        : "Enter Manual J, then use Simulate report upload to try the demo."
                      : isAssessmentDialog
                        ? viewAssessment
                          ? "Review the recorded assessment."
                          : "Enter the assessment date to mark this stage complete."
                        : completeStage
                          ? "Review the final stage details before completing the installation."
                          : isCurrentStructuredDialog
                            ? nextStage
                              ? `Next step · ${nextStage.name}`
                              : "Record the details to finish the installation."
                            : isNextStepForm
                              ? "Open this step in the workflow."
                              : "Record deadline or progress updates for this stage."}
            </DialogDescription>
          </DialogHeader>

          <fieldset disabled={stageMutation.isPending} className="min-w-0 space-y-4 py-2">
            {showManualJStatus ? (
              <p className="text-sm text-muted-foreground" role="status">
                {manualJStatus()}
              </p>
            ) : isCurrentManualJDialog ? (
              <div className="space-y-2">
                <Label htmlFor="manual-j-report">Report filename or link</Label>
                <Input
                  id="manual-j-report"
                  value={manualJReference}
                  onChange={(event) => setManualJReference(event.target.value)}
                  maxLength={1000}
                  disabled={!canMoveToNextStage || lead.status === "lost"}
                />
                {nextStage && (
                  <p className="text-sm text-muted-foreground">Next step · {nextStage.name}</p>
                )}
              </div>
            ) : showManualJReport ? (
              <dl>
                <dt className="text-sm font-medium">
                  {googleReport
                    ? "Report matched in Google Drive"
                    : manualJEvidence.manualJReport
                      ? "Report matched in test Drive"
                      : "Recorded report"}
                </dt>
                <dd className="mt-1 break-words text-sm text-muted-foreground">
                  {googleReport ? (
                    <a
                      className="underline"
                      href={`https://drive.google.com/open?id=${encodeURIComponent(googleReport.fileId)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {googleReport.fileName}
                    </a>
                  ) : (
                    manualJEvidence.reference
                  )}
                </dd>
              </dl>
            ) : reviewStructured ? (
              <p className="whitespace-pre-wrap break-words text-sm">
                {selectedEvidence?.reference}
              </p>
            ) : isCurrentStructuredDialog ? (
              <div className="space-y-4">
                {targetStage?.proposalStage ? (
                  savedProposal ? (
                    <p className="text-sm">Saved proposal · {savedProposal.reference}</p>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-sm">
                        Save a proposal for this lead to complete this step.
                      </p>
                      {proposalAction}
                    </div>
                  )
                ) : targetStageId === SKIPPED_INSTALLATION_STAGE ? (
                  <p className="text-sm">This step can be skipped for the current workflow.</p>
                ) : (
                  targetFields?.map((field) => {
                    const id = `installation-field-${field.id}`;
                    const value = completionFields[field.id] ?? "";
                    const options =
                      field.id === "installer"
                        ? [
                            ...new Set([
                              TURNKEY_PARTNERS.colt_home_services,
                              TURNKEY_PARTNERS.energy_hero,
                              ...(data.installerOptions ?? []),
                              ...(value ? [value] : []),
                            ]),
                          ]
                        : inspectionResults;
                    const change = (next: string) =>
                      setCompletionFields((previous) => ({ ...previous, [field.id]: next }));
                    return (
                      <div key={field.id} className="space-y-1.5">
                        <Label htmlFor={id}>
                          {field.label}
                          {field.required ? "" : " (optional)"}
                        </Label>
                        {field.type === "textarea" ? (
                          <Textarea
                            id={id}
                            value={value}
                            rows={3}
                            maxLength={1000}
                            required={!!field.required}
                            onChange={(event) => change(event.target.value)}
                          />
                        ) : field.type === "result" || field.id === "installer" ? (
                          <select
                            id={id}
                            className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                            value={value}
                            required
                            onChange={(event) => change(event.target.value)}
                          >
                            <option value="">
                              {field.id === "installer" ? "Select an installer" : "Select result"}
                            </option>
                            {options.map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <Input
                            id={id}
                            type={field.type}
                            value={value}
                            required={!!field.required}
                            onChange={(event) => change(event.target.value)}
                          />
                        )}
                      </div>
                    );
                  })
                )}
                {targetStageId === "material_order" && (
                  <>
                    <p className="text-sm text-muted-foreground">
                      Open the draft in your email app, then mark the order sent after sending it.
                    </p>
                    {validStageFields && canCompleteStructured && (
                      <Button asChild variant="outline">
                        <a
                          href={`mailto:${encodeURIComponent(completionFields["email"]!.trim())}?subject=${encodeURIComponent("Material order")}&body=${encodeURIComponent(completionFields["message"]!.trim())}`}
                        >
                          Open email draft
                        </a>
                      </Button>
                    )}
                  </>
                )}
              </div>
            ) : isNextStepForm ? (
              <p className="text-sm text-muted-foreground">
                You can enter completion details once this step is active.
              </p>
            ) : isAssessmentDialog ? (
              viewAssessment ? (
                <dl>
                  <dt className="text-sm font-medium">Assessment details</dt>
                  <dd className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm text-muted-foreground">
                    {assessmentDate
                      ? formatDate(assessmentDate)
                      : (workflow.stage_evidence?.[ASSESSMENT_STAGE_ID]?.reference ??
                        "No date recorded.")}
                  </dd>
                </dl>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="assessment-date">Assessment date</Label>
                  <Input
                    id="assessment-date"
                    type="date"
                    required
                    value={assessmentDate}
                    onChange={(event) => setAssessmentDate(event.target.value)}
                  />
                </div>
              )
            ) : (
              <>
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
                    Leave blank to use the stage’s standard duration.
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
                        stageEvidence[stage.id] ??
                        workflow.stage_evidence?.[stage.id]?.reference ??
                        ""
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
              </>
            )}
          </fieldset>
          <LeadSaveFeedback
            error
            message={
              stageMutation.isError
                ? userErrorMessage(
                    stageMutation.error,
                    "Couldn’t save the workflow update. Try again.",
                  )
                : undefined
            }
          />
          <DialogFooter>
            {canResetDemoStage && targetStage && targetStage.id !== "not_started" && (
              <Button
                variant="ghost"
                className="sm:mr-auto"
                disabled={
                  stageMutation.isPending || stageReset.isPending || manualJCheck.isFetching
                }
                onClick={() => setResetStageOpen(true)}
              >
                Reset stage
              </Button>
            )}
            <Button
              variant="outline"
              disabled={stageMutation.isPending}
              onClick={() => setStageDialogOpen(false)}
            >
              {viewAssessment || isCurrentManualJDialog || showManualJReport ? "Close" : "Cancel"}
            </Button>
            {showManualJStatus && canUpdateStage && (
              <Button
                disabled={manualJCheck.isFetching}
                onClick={() => void manualJCheck.refetch()}
              >
                {manualJCheckLabel}
              </Button>
            )}
            {isCurrentManualJDialog &&
              !showManualJStatus &&
              canMoveToNextStage &&
              nextStage &&
              lead.status !== "lost" && (
                <Button
                  disabled={!manualJReference.trim() || stageMutation.isPending}
                  onClick={() =>
                    stageMutation.mutate({
                      stageId: nextStage.id,
                      stageDueDate: null,
                      manualJCompletion: {
                        reference: manualJReference.trim(),
                        stageUpdatedAt: workflow.stage_updated_at,
                      },
                      complete: false,
                      evidence: {},
                    })
                  }
                >
                  <PendingLabel pending={stageMutation.isPending} label="Saving…">
                    {stageMutation.isError ? "Try again" : "Complete Manual J"}
                  </PendingLabel>
                </Button>
              )}
            {isCurrentStructuredDialog && !reviewStructured && canCompleteStructured && (
              <>
                {(targetStageId === SKIPPED_INSTALLATION_STAGE ||
                  (targetStage?.proposalStage && isAdmin && !savedProposal)) && (
                  <Button
                    variant="outline"
                    disabled={stageMutation.isPending}
                    onClick={() => saveStructured(true)}
                  >
                    <PendingLabel
                      pending={
                        stageMutation.isPending &&
                        stageMutation.variables?.stageCompletion?.skip === true
                      }
                      label="Saving…"
                    >
                      {stageMutation.isError && stageMutation.variables?.stageCompletion?.skip
                        ? "Retry skip"
                        : "Skip stage"}
                    </PendingLabel>
                  </Button>
                )}
                {targetStageId !== SKIPPED_INSTALLATION_STAGE && (
                  <Button
                    disabled={
                      stageMutation.isPending ||
                      (targetStage?.proposalStage ? !savedProposal : !validStageFields)
                    }
                    onClick={() => saveStructured()}
                  >
                    <PendingLabel
                      pending={
                        stageMutation.isPending && !stageMutation.variables?.stageCompletion?.skip
                      }
                      label="Saving…"
                    >
                      {stageMutation.isError && !stageMutation.variables?.stageCompletion?.skip
                        ? "Try again"
                        : targetStageId === "material_order"
                          ? "Mark order sent"
                          : targetStage?.proposalStage
                            ? "Continue workflow"
                            : targetStage && isInstallerReportStage(targetStage)
                              ? "Save report and continue"
                              : "Complete stage"}
                    </PendingLabel>
                  </Button>
                )}
              </>
            )}
            {!viewAssessment &&
              !isCurrentManualJDialog &&
              !showManualJReport &&
              !isCurrentStructuredDialog &&
              !reviewStructured && (
                <Button
                  disabled={
                    !canUpdateStage ||
                    !targetStageId ||
                    (isAssessmentDialog && !assessmentDate) ||
                    stageMutation.isPending ||
                    (Boolean(advanceBlockedReason) &&
                      stages.indexOf(targetStage!) > stages.indexOf(currentStage)) ||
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
                      ...(!isAssessmentDialog || targetStageId !== workflow.installation_stage
                        ? { stageDueDate: stageDueDate || null }
                        : {}),
                      ...(isAssessmentDialog ? { assessmentDate } : {}),
                      complete: completeStage,
                      evidence: Object.fromEntries(
                        Object.entries(stageEvidence).filter(([, value]) => value.trim()),
                      ),
                      ...(stageNotes.trim() ? { notes: stageNotes.trim() } : {}),
                    })
                  }
                >
                  <PendingLabel pending={stageMutation.isPending} label="Saving…">
                    {stageMutation.isError
                      ? "Try again"
                      : completeStage
                        ? "Complete installation"
                        : isAssessmentDialog
                          ? workflow.stage_evidence?.[ASSESSMENT_STAGE_ID]?.assessmentDate
                            ? "Save date"
                            : "Mark assessment complete"
                          : enteringManualJDemo
                            ? "Enter Manual J"
                            : isNextStepForm
                              ? "Enter stage"
                              : "Save stage"}
                  </PendingLabel>
                </Button>
              )}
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
  onSaved,
  restoreFocus,
  orgId,
}: {
  lead: Lead;
  isPrelead: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  restoreFocus: () => void;
  orgId: string;
}) {
  const { isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const save = useServerFn(updateLead);

  const form = useForm<LeadUpdate>({
    resolver: zodResolver(leadUpdateSchema) as unknown as Resolver<LeadUpdate>,
    resetOptions: { keepDirtyValues: true },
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
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      form.reset();
      onSaved();
      onOpenChange(false);
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (mutation.isPending) return;
        if (!next) {
          form.reset();
          mutation.reset();
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto motion-reduce:animate-none sm:max-w-lg max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:max-h-[92dvh] max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Edit lead</DialogTitle>
          <DialogDescription>Update this lead&apos;s details.</DialogDescription>
        </DialogHeader>
        <form
          id="edit-lead-form"
          aria-busy={mutation.isPending}
          onSubmit={form.handleSubmit((values) => {
            if (!mutation.isPending) mutation.mutate(values);
          })}
          noValidate
        >
          <fieldset disabled={mutation.isPending} className="min-w-0 space-y-4">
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
                disabled={!isAdmin || isPrelead}
                value={form.watch("assigned_to") ?? ""}
                onChange={(v) => form.setValue("assigned_to", v)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-source">Source</Label>
                <Input
                  id="edit-source"
                  readOnly={isPrelead}
                  maxLength={60}
                  {...form.register("source")}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-value">Est. value</Label>
                <Input
                  id="edit-value"
                  type="number"
                  min={0}
                  {...form.register("estimated_value")}
                />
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
          </fieldset>
        </form>
        <LeadSaveFeedback
          error
          message={
            mutation.isError
              ? userErrorMessage(mutation.error, "Couldn’t save lead changes. Try again.")
              : undefined
          }
        />
        <DialogFooter>
          <Button
            type="submit"
            form="edit-lead-form"
            className="min-h-11"
            disabled={mutation.isPending}
          >
            <PendingLabel pending={mutation.isPending} label="Saving…">
              {mutation.isError ? "Try again" : "Save changes"}
            </PendingLabel>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Detail({
  label,
  value,
  className,
}: {
  label: string;
  value: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-1", className)}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

function LeadInstallationStepperCard({
  workflow,
  onOpenStageDialog,
  stages,
  canUpdateStage,
  canManageRestricted,
  canReviewForReset,
  advanceBlockedReason,
}: {
  workflow: LeadWorkflowRecord;
  onOpenStageDialog: (stageId?: string) => void;
  stages: InstallationStageDefinition[];
  canUpdateStage: boolean;
  canManageRestricted: boolean;
  canReviewForReset: boolean;
  advanceBlockedReason?: string | undefined;
}) {
  return (
    <div className="space-y-4">
      <LeadPipelineProgress
        stages={stages}
        currentId={workflow.installation_stage}
        history={workflow.stage_history}
        installationComplete={Boolean(workflow.completed_at)}
        canEdit={canUpdateStage}
        isAdmin={canManageRestricted}
        canReviewForReset={canReviewForReset}
        advanceBlockedReason={advanceBlockedReason}
        onSelect={onOpenStageDialog}
      />
      {workflow.stage_history.length > 0 && (
        <details className="group overflow-hidden rounded-xl border bg-card">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-primary">
              <History className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Stage history</span>
              <span className="block text-xs text-muted-foreground">
                Recorded progress and notes
              </span>
            </span>
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
              {workflow.stage_history.length}
            </span>
            <ChevronDown
              className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <ol className="border-t px-4 py-4 sm:px-5">
            {workflow.stage_history.map((item, index) => (
              <li
                key={index}
                className="relative flex gap-3 pb-5 last:pb-0 before:absolute before:bottom-0 before:left-3.5 before:top-7 before:w-px before:bg-border last:before:hidden"
              >
                <span className="relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-brand-soft text-primary">
                  <Clock className="size-3.5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="break-words text-sm font-semibold">{item.stageName}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      Started{" "}
                      <time dateTime={item.enteredAt} className="font-medium text-foreground">
                        {formatDate(item.enteredAt)}
                      </time>
                    </span>
                    {item.completedAt && (
                      <span>
                        Finished{" "}
                        <time dateTime={item.completedAt} className="font-medium text-foreground">
                          {formatDate(item.completedAt)}
                        </time>
                      </span>
                    )}
                  </div>
                  {item.notes && (
                    <p className="mt-2 rounded-lg bg-muted/40 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {item.notes}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
