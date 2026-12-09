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
  Phone,
  Calendar,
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
    queryKey: ["lead", activeOrg.org_id, leadId, session.userId, activeOrg.role, activeOrg.custom_role],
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
      <PendingLabel pending={isFetching} label="Retrying…">Retry</PendingLabel>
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
  const openInstallation = () => {
    setTabSelection({ hash, value: "installation" });
    installationTab.current?.focus();
  };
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
      onClick={() => onOpenStageDialog(undefined, currentStage.isTerminal && !workflow.completed_at)}
    >
      {currentStructured
        ? savedProposal ? "Continue workflow" : "Open current step"
        : isCurrentManualJ ? "Open Manual J"
        : currentStage.id === ASSESSMENT_STAGE_ID
          ? currentEvidence?.assessmentDate ? "Edit assessment date" : "Record assessment date"
          : currentStage.isTerminal ? "Confirm completion" : "Update stage"}
    </Button>
  );
  const nextAction = lead.status !== "lost" && !workflow.completed_at && (
    canSetUpWorkflow ? (
      <Button
        className="min-h-11"
        onClick={() => document.getElementById("lead-workflow-setup")?.focus()}
      >
        Choose a workflow
      </Button>
    ) : workflow.workflow_type ? (
      proposalAction || advanceAction || manualJAction || currentStepAction
    ) : null
  );
  const nextActionDetail = lead.status === "lost" ? "This lead is closed."
    : workflow.completed_at ? "Installation complete."
    : waitingForManualJ ? manualJStatus()
    : needsAssessmentDate ? "Assessment date needed."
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
      <div className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm text-muted-foreground">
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
          <h2 id="lead-stage-heading" className="break-words text-2xl font-semibold tracking-tight">
            {currentStage.name}
          </h2>
          {deadline.dueDateFormatted &&
            !workflow.completed_at &&
            !currentEvidence?.assessmentDate && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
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
                ? formatDate(`${currentEvidence.assessmentDate}T12:00:00`)
                : currentEvidence.reference}
            </dd>
          </dl>
        )}
        <div className="flex flex-wrap items-center gap-2">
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
        <div className="space-y-1 border-t bg-muted/30 px-4 py-3 sm:px-6">
          <p className="text-xs font-medium text-muted-foreground">Up next</p>
          <p className="break-words text-sm font-medium">{nextStage.name}</p>
          {advanceRestriction && (
            <p className="text-xs text-muted-foreground">{advanceRestriction}</p>
          )}
        </div>
      )}
    </section>
  );

  return (
    <>
      <div className="mx-auto max-w-screen-xl space-y-5 px-4 pt-3 pb-24 sm:px-6 lg:px-8">
        <div className="max-sm:sticky max-sm:top-0 max-sm:z-10 max-sm:bg-background">
          {backLink}
        </div>
        <header className="space-y-3 border-b pb-5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-semibold tracking-tight md:text-3xl">
                {lead.name}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                <StatusBadge status={lead.status} customColor={lead.status_color} />
                {lead.service_type && lead.service_type !== "hvac" && (
                  <span className="capitalize">{lead.service_type}</span>
                )}
                <span>Added {formatDate(lead.created_at)}</span>
              </div>
            </div>
            <section
              aria-labelledby="lead-next-action"
              className="space-y-2 rounded-lg border bg-card p-3 sm:col-span-2 sm:row-start-2 sm:p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 space-y-1">
                  <h2
                    id="lead-next-action"
                    ref={nextActionHeading}
                    tabIndex={-1}
                    className="break-words text-base font-semibold"
                  >
                    {workflow.workflow_type ? currentStage.name : "Workflow"}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {workflow.workflow_type && <>{workflowName}{nextActionDetail && " · "}</>}
                    {nextActionDetail}
                  </p>
                </div>
                {nextAction}
              </div>
              <LeadSaveFeedback message={headerFeedback} />
            </section>
            {(canEditLead || isAdmin) && (
              <div
                className="flex flex-wrap items-center gap-2 sm:col-start-2 sm:row-start-1"
                role="group"
                aria-label="Lead actions"
              >
                {canEditLead && (
                  <Button
                    ref={editTrigger}
                    variant="outline"
                    className="min-h-11 shadow-none"
                    onClick={() => setEditOpen(true)}
                  >
                    <Pencil aria-hidden="true" /> Edit lead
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
                <SelectTrigger id="lead-workflow-setup" aria-label="Workflow for this direct Lead" className="w-56">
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
            mobileRail
            aria-label="Lead sections"
            className="flex h-auto w-full max-w-full justify-start gap-1 [&>button]:min-h-11 sm:w-fit"
          >
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="activity">Activity &amp; tasks</TabsTrigger>
            {workflow.workflow_type && (
              <TabsTrigger ref={installationTab} value="installation">
                Installation
              </TabsTrigger>
            )}
          </TabsList>
          {workflow.workflow_type && activeTab !== "installation" && (
            <section
              aria-label="Installation summary"
              className="hidden flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 sm:flex"
            >
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  {workflowName} · {workflow.completed_at ? "Complete" : "Current stage"}
                </p>
                <p className="mt-0.5 break-words text-sm font-semibold">{currentStage.name}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  className="min-h-11 shadow-none"
                  onClick={openInstallation}
                >
                  Open installation <ArrowRight aria-hidden="true" />
                </Button>
              </div>
            </section>
          )}

          <TabsContent value="overview">
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="min-w-0 space-y-4">
                <Card>
                  <CardHeader>
                    <h2 className="text-base font-semibold">Contact &amp; property</h2>
                  </CardHeader>
                  <CardContent>
                    <dl className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                      <Detail
                        label="Phone"
                        value={
                          lead.phone ? (
                            <a
                              href={`tel:${lead.phone.replace(/[^+\d]/g, "")}`}
                              className="inline-flex min-h-11 items-center hover:underline sm:min-h-0"
                            >
                              {lead.phone}
                            </a>
                          ) : (
                            "Not provided"
                          )
                        }
                      />
                      <Detail
                        label="Email"
                        value={
                          lead.email ? (
                            <a
                              href={`mailto:${lead.email}`}
                              className="inline-flex min-h-11 items-center break-all hover:underline sm:min-h-0"
                            >
                              {lead.email}
                            </a>
                          ) : (
                            "Not provided"
                          )
                        }
                      />
                      <Detail
                        className="sm:col-span-2 lg:col-span-1 xl:col-span-2"
                        label="Property address"
                        value={lead.address ?? "Not provided"}
                      />
                    </dl>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <h2 className="text-base font-semibold">Lead details</h2>
                  </CardHeader>
                  <CardContent>
                    <dl className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                      <Detail
                        label="Owner"
                        value={<LeadOwnerAvatar members={members} ownerId={lead.assigned_to} />}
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
                      {lead.notes && (
                        <Detail
                          className="sm:col-span-2 lg:col-span-1 xl:col-span-2"
                          label="Intake notes"
                          value={lead.notes}
                        />
                      )}
                    </dl>
                  </CardContent>
                </Card>
              </div>

              <Card className="min-w-0">
                <CardHeader>
                  <h2 className="text-base font-semibold">Notes</h2>
                </CardHeader>
                <CardContent className="space-y-4">
                  {canEditLead && (
                    <form
                      className="space-y-2"
                      aria-busy={noteMutation.isPending}
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (note.trim() && !noteMutation.isPending) noteMutation.mutate(note.trim());
                      }}
                    >
                      <Textarea
                        aria-label="New lead note"
                        rows={2}
                        placeholder="Write a note…"
                        value={note}
                        disabled={noteMutation.isPending}
                        onChange={(e) => {
                          if (!noteMutation.isIdle) noteMutation.reset();
                          setNote(e.target.value);
                        }}
                      />
                      <LeadSaveFeedback
                        error={noteMutation.isError}
                        message={noteMutation.isError
                          ? userErrorMessage(noteMutation.error, "Couldn’t save the note. Try again.")
                          : noteMutation.isSuccess ? "Note saved" : undefined}
                      />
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
                    </form>
                  )}

                  {notes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No notes yet.</p>
                  ) : (
                    <ul className="space-y-3">
                      {notes.map((n) => (
                        <li key={n.id} className="rounded-md border border-border p-3">
                          <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
                            {n.content}
                          </p>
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
          <TabsContent value="activity">
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <LeadTasksCard orgId={activeOrg.org_id} leadId={leadId} />
              <Card>
                <CardHeader>
                  <h2 className="text-base font-semibold">Activity timeline</h2>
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
                          <li
                            key={a.id}
                            className="flex flex-col gap-1 text-sm sm:flex-row sm:justify-between sm:gap-4"
                          >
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
                      ? formatDate(`${assessmentDate}T12:00:00`)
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
            message={stageMutation.isError
              ? userErrorMessage(stageMutation.error, "Couldn’t save the workflow update. Try again.")
              : undefined}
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
                    <PendingLabel pending={stageMutation.isPending && stageMutation.variables?.stageCompletion?.skip === true} label="Saving…">
                      {stageMutation.isError && stageMutation.variables?.stageCompletion?.skip ? "Retry skip" : "Skip stage"}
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
                    <PendingLabel pending={stageMutation.isPending && !stageMutation.variables?.stageCompletion?.skip} label="Saving…">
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
        className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto motion-reduce:animate-none sm:max-w-lg"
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
          </fieldset>
        </form>
        <LeadSaveFeedback
          error
          message={mutation.isError
            ? userErrorMessage(mutation.error, "Couldn’t save lead changes. Try again.")
            : undefined}
        />
        <DialogFooter>
          <Button type="submit" form="edit-lead-form" className="min-h-11" disabled={mutation.isPending}>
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
    <Card>
      <CardContent className="space-y-4 pt-5">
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
          <details className="rounded-lg border">
            <summary className="cursor-pointer rounded-lg px-4 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
              Stage history ({workflow.stage_history.length})
            </summary>
            <ol className="divide-y border-t">
              {workflow.stage_history.map((item, index) => (
                <li key={index} className="space-y-1 px-4 py-3 text-sm">
                  <p className="font-medium">{item.stageName}</p>
                  <p className="text-xs text-muted-foreground">
                    Entered {formatDate(item.enteredAt)}
                    {item.completedAt && <span> · Completed {formatDate(item.completedAt)}</span>}
                  </p>
                  {item.notes && (
                    <p className="whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
                      {item.notes}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
