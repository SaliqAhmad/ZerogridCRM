import { userErrorMessage } from "@/lib/user-error";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ContextualHelp } from "@/components/app/contextual-help";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Plus,
  CheckCircle2,
  Clock,
  Sliders,
  AlertTriangle,
  Save,
  RefreshCw,
  Eye,
  Palette,
  Tag,
} from "lucide-react";
import { getWorkflowSettings, updateWorkflowSettings } from "@/lib/workflow.functions";
import {
  stagesForWorkflow,
  workflowOptions,
  type WorkflowType,
  DEFAULT_LEAD_STATUSES,
  DEFAULT_WORKFLOW_CONFIG,
  COLOR_PRESETS,
  getColorPreset,
  getDeadlineRowClasses,
  getDeadlineTextClasses,
  type WorkflowStagePreference,
  type CustomLeadStatusDefinition,
  type DeadlineRulesConfig,
} from "@/lib/workflow";
import { cn } from "@/lib/utils";
import { ListSkeleton } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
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

function ColorPresetSelector({
  value,
  onChange,
  className,
  id,
}: {
  value: string;
  onChange: (val: string) => void;
  className?: string;
  id?: string;
}) {
  const current = getColorPreset(value);

  return (
    <Select value={current.id} onValueChange={onChange}>
      <SelectTrigger
        id={id}
        className={cn(
          "h-8 text-xs font-medium w-44 bg-background max-sm:h-11 max-sm:min-w-0 max-sm:text-sm",
          className,
        )}
      >
        <div className="flex items-center gap-2 truncate">
          <span className={cn("h-3 w-3 rounded-full shrink-0 shadow-xs", current.previewBg)} />
          <span className="truncate">{current.name}</span>
        </div>
      </SelectTrigger>
      <SelectContent>
        {COLOR_PRESETS.map((preset) => (
          <SelectItem
            key={preset.id}
            value={preset.id}
            className="text-xs max-sm:min-h-11 max-sm:text-sm"
          >
            <div className="flex items-center gap-2">
              <span className={cn("h-3 w-3 rounded-full shrink-0 shadow-xs", preset.previewBg)} />
              <span>{preset.name}</span>
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function WorkflowSettingsManager({
  orgId,
  section,
}: {
  orgId: string;
  section: "stages" | "statuses" | "deadlines";
}) {
  const queryClient = useQueryClient();
  const fetchSettings = useServerFn(getWorkflowSettings);
  const saveSettings = useServerFn(updateWorkflowSettings);

  const {
    data: config,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["workflow-settings", orgId],
    queryFn: () => fetchSettings({ data: { orgId } }),
  });

  const [track, setTrack] = useState<WorkflowType>("general_rebates");
  const [stagePreferences, setStagePreferences] = useState<WorkflowStagePreference[]>([]);
  const currentConfig = config ?? DEFAULT_WORKFLOW_CONFIG;
  const choices = workflowOptions(currentConfig);
  const selectedStages = stagesForWorkflow(currentConfig, track);
  const selectedPreferences = new Map(
    stagePreferences
      .filter((item) => item.workflowId === track)
      .map((item) => [item.stageId, item]),
  );

  function editStage(
    stageId: string,
    change: Pick<WorkflowStagePreference, "color" | "defaultDurationDays">,
  ) {
    setStagePreferences((previous) => {
      const original = selectedStages.find((item) => item.id === stageId);
      if (!original) return previous;
      const draft = previous.find((item) => item.workflowId === track && item.stageId === stageId);
      const next = { ...draft, ...change };
      const color = next.color === original.color ? undefined : next.color;
      const defaultDurationDays =
        next.defaultDurationDays === original.defaultDurationDays
          ? undefined
          : next.defaultDurationDays;
      const remaining = previous.filter((item) => item !== draft);
      return color === undefined && defaultDurationDays === undefined
        ? remaining
        : [...remaining, { workflowId: track, stageId, color, defaultDurationDays }];
    });
  }

  const [leadStatuses, setLeadStatuses] =
    useState<CustomLeadStatusDefinition[]>(DEFAULT_LEAD_STATUSES);
  const [warningDays, setWarningDays] = useState(2);
  const [severeDays, setSevereDays] = useState(5);
  const [warningColor, setWarningColor] = useState("yellow");
  const [overdueColor, setOverdueColor] = useState("amber");
  const [severeColor, setSevereColor] = useState("rose");
  const [normalColor, setNormalColor] = useState("slate");
  const [enabled, setEnabled] = useState(true);

  // New custom status dialog state
  const [newStatusOpen, setNewStatusOpen] = useState(false);
  const [newStatusName, setNewStatusName] = useState("");
  const [newStatusDesc, setNewStatusDesc] = useState("");
  const [newStatusColor, setNewStatusColor] = useState("blue");

  const savedStatuses = config?.leadStatuses;
  const savedDeadlines = config?.deadlines;
  useEffect(() => {
    if (savedStatuses?.length) setLeadStatuses(savedStatuses);
  }, [savedStatuses]);
  useEffect(() => {
    if (!savedDeadlines) return;
    setEnabled(savedDeadlines.enabled ?? true);
    setWarningDays(savedDeadlines.warningThresholdDays ?? 2);
    setSevereDays(savedDeadlines.severeThresholdDays ?? 5);
    setWarningColor(savedDeadlines.warningColor ?? "yellow");
    setOverdueColor(savedDeadlines.overdueColor ?? "amber");
    setSevereColor(savedDeadlines.severeColor ?? "rose");
    setNormalColor(savedDeadlines.normalColor ?? "slate");
  }, [savedDeadlines]);

  const deadlineRules: DeadlineRulesConfig = {
    enabled,
    warningThresholdDays: warningDays,
    severeThresholdDays: severeDays,
    warningColor,
    overdueColor,
    severeColor,
    normalColor,
  };

  const baselineDeadlines = { ...DEFAULT_WORKFLOW_CONFIG.deadlines, ...savedDeadlines };
  const dirty =
    section === "stages"
      ? stagePreferences.length > 0
      : section === "statuses"
        ? JSON.stringify(leadStatuses) !==
          JSON.stringify(savedStatuses?.length ? savedStatuses : DEFAULT_LEAD_STATUSES)
        : (Object.keys(deadlineRules) as (keyof DeadlineRulesConfig)[]).some(
            (key) => deadlineRules[key] !== baselineDeadlines[key],
          );

  const saveMutation = useMutation({
    mutationFn: async (activeSection: "stages" | "statuses" | "deadlines") => {
      return saveSettings({
        data: {
          orgId,
          config:
            activeSection === "stages"
              ? { stagePreferences }
              : activeSection === "statuses"
                ? { leadStatuses }
                : { deadlines: deadlineRules },
        },
      });
    },
    onSuccess: (saved, savedSection) => {
      queryClient.setQueryData(["workflow-settings", orgId], saved);
      if (savedSection === "stages") setStagePreferences([]);
      toast.success("Workflow settings saved");
      queryClient.invalidateQueries();
    },
    onError: (e: Error) =>
      toast.error(userErrorMessage(e, "We couldn’t save the workflow settings. Try again.")),
  });

  const handleStatusChange = (
    statusId: string,
    field: "name" | "description" | "isActive" | "color",
    val: string | boolean,
  ) => {
    setLeadStatuses((prev) =>
      prev.map((s) => {
        if (s.id !== statusId) return s;
        if (field === "color") {
          const preset = getColorPreset(String(val));
          return { ...s, color: preset.badgeClass };
        }
        return { ...s, [field]: val };
      }),
    );
  };

  const handleAddCustomStatus = () => {
    if (!newStatusName.trim()) {
      toast.error("Please enter a status name");
      return;
    }
    const cleanId = newStatusName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "_");
    if (leadStatuses.some((s) => s.id === cleanId)) {
      toast.error("A status with a similar name already exists");
      return;
    }
    const preset = getColorPreset(newStatusColor);
    const newStatus: CustomLeadStatusDefinition = {
      id: cleanId,
      name: newStatusName.trim(),
      description: newStatusDesc.trim(),
      color: preset.badgeClass,
      isActive: true,
    };
    setLeadStatuses((prev) => [...prev, newStatus]);
    setNewStatusName("");
    setNewStatusDesc("");
    setNewStatusColor("blue");
    setNewStatusOpen(false);
    toast.success(`Added custom status "${newStatus.name}"`);
  };

  const handleResetToDefaults = () => {
    if (section === "stages") {
      setStagePreferences([]);
      return;
    }
    if (section === "statuses") {
      setLeadStatuses(DEFAULT_LEAD_STATUSES);
      return;
    }
    setWarningDays(DEFAULT_WORKFLOW_CONFIG.deadlines.warningThresholdDays);
    setSevereDays(DEFAULT_WORKFLOW_CONFIG.deadlines.severeThresholdDays);
    setWarningColor(DEFAULT_WORKFLOW_CONFIG.deadlines.warningColor);
    setOverdueColor(DEFAULT_WORKFLOW_CONFIG.deadlines.overdueColor);
    setSevereColor(DEFAULT_WORKFLOW_CONFIG.deadlines.severeColor);
    setNormalColor(DEFAULT_WORKFLOW_CONFIG.deadlines.normalColor);
    setEnabled(true);
    toast.info("Reset to standard defaults (unsaved)");
  };

  const discardMobileDraft = () => {
    if (section === "stages") {
      setStagePreferences([]);
    } else if (section === "statuses") {
      setLeadStatuses(savedStatuses?.length ? savedStatuses : DEFAULT_LEAD_STATUSES);
    } else {
      setEnabled(baselineDeadlines.enabled);
      setWarningDays(baselineDeadlines.warningThresholdDays);
      setSevereDays(baselineDeadlines.severeThresholdDays);
      setWarningColor(baselineDeadlines.warningColor);
      setOverdueColor(baselineDeadlines.overdueColor);
      setSevereColor(baselineDeadlines.severeColor);
      setNormalColor(baselineDeadlines.normalColor);
    }
  };

  if (isLoading && !config) {
    return <ListSkeleton rows={6} />;
  }

  if (isError && !config)
    return (
      <div role="alert" className="rounded-xl border bg-card p-4">
        Could not load workflow settings.{" "}
        <Button variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  return (
    <div
      className={cn(
        "space-y-4 max-sm:space-y-3 max-sm:[&>[data-settings-section-intro]:not([data-settings-section-intro=stages])]:hidden",
        (dirty || saveMutation.isPending) && "max-sm:pb-28",
      )}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border/80 bg-card p-5 shadow-xs max-sm:border-0 max-sm:bg-transparent max-sm:px-1 max-sm:py-0 max-sm:shadow-none"
        data-settings-section-intro={section}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 max-sm:sr-only">
            <Sliders className="h-5 w-5 text-primary" />
            <h3 className="font-semibold text-base text-foreground">
              {section === "stages"
                ? "Installation workflows"
                : section === "statuses"
                  ? "Lead statuses"
                  : "Deadlines & alerts"}
            </h3>
          </div>
          <p className="text-xs text-muted-foreground max-sm:leading-relaxed">
            {section === "stages"
              ? "View the existing stages and adjust their colors and target durations."
              : "Changes apply to this section."}
          </p>
        </div>

        <div className="hidden flex-wrap items-center gap-2 sm:flex">
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 sm:min-h-9"
            onClick={handleResetToDefaults}
            disabled={
              saveMutation.isPending || (section === "stages" && stagePreferences.length === 0)
            }
          >
            <RefreshCw className="hidden size-3.5 sm:block" aria-hidden="true" />
            {section === "stages" ? "Discard changes" : "Reset defaults"}
          </Button>
          <Button
            size="sm"
            onClick={() => saveMutation.mutate(section)}
            disabled={
              saveMutation.isPending || (section === "stages" && stagePreferences.length === 0)
            }
            className="min-h-11 bg-primary font-semibold text-primary-foreground hover:bg-primary/90 sm:min-h-9"
          >
            <Save className="hidden size-4 sm:block" aria-hidden="true" />
            {saveMutation.isPending ? "Saving…" : "Save settings"}
          </Button>
        </div>
      </div>

      {section !== "stages" && (
        <div className="flex justify-end sm:hidden">
          <Button
            variant="ghost"
            size="sm"
            className="min-h-11"
            onClick={handleResetToDefaults}
            disabled={saveMutation.isPending}
          >
            Reset defaults
          </Button>
        </div>
      )}
      {(dirty || saveMutation.isPending) && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-3px_12px_#0001] sm:hidden">
          <p role="status" className="mb-1.5 text-xs font-medium text-muted-foreground">
            {saveMutation.isPending ? "Saving settings…" : "Unsaved changes"}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={discardMobileDraft}
              disabled={saveMutation.isPending}
            >
              Discard changes
            </Button>
            <Button
              size="sm"
              className="min-h-11"
              onClick={() => saveMutation.mutate(section)}
              disabled={saveMutation.isPending}
            >
              Save settings
            </Button>
          </div>
        </div>
      )}

      {/* 1. Stage Deadline & Highlighting Rules */}
      <Card hidden={section !== "deadlines"}>
        <CardHeader className="max-sm:p-3">
          <div className="flex flex-wrap items-center justify-between gap-3 gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Clock className="h-4 w-4 text-primary" />
              <span className="hidden sm:inline">Stage Deadline &amp; Highlighting Rules</span>
              <span className="sm:hidden">Deadline rules</span>
            </CardTitle>
            <Badge variant="outline" className="text-xs font-normal max-sm:hidden">
              Automated Highlighting
            </Badge>
          </div>
          <CardDescription>
            Configure the schedule thresholds and customize the color codes used for warning and
            overdue row highlights across your Leads pipeline.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 max-sm:space-y-3 max-sm:px-3">
          <div className="flex items-center space-x-2 max-sm:min-h-11 max-sm:rounded-lg max-sm:bg-muted/45 max-sm:px-3">
            <Checkbox
              id="deadlines-enabled"
              checked={enabled}
              onCheckedChange={(c) => setEnabled(Boolean(c))}
            />
            <Label
              htmlFor="deadlines-enabled"
              className="text-sm font-medium cursor-pointer max-sm:flex max-sm:min-h-11 max-sm:flex-1 max-sm:items-center"
            >
              Enable automated deadline tracking and row highlighting in Leads pipeline
            </Label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 pt-2 max-sm:gap-2.5 max-sm:pt-0">
            {/* Warning rule */}
            <div className="space-y-3 rounded-lg border p-4 bg-muted/20 max-sm:p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                  <Clock className="h-4 w-4 text-primary" />
                  Approaching Due Date
                </div>
                <Badge
                  variant="outline"
                  className={cn("text-[10px] py-0 border", getColorPreset(warningColor).badgeClass)}
                >
                  Warning
                </Badge>
              </div>
              <div className="space-y-1">
                <Label htmlFor="warning-days" className="text-xs text-muted-foreground">
                  Days before due date to alert:
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="warning-days"
                    type="number"
                    min={0}
                    max={30}
                    className="w-20 font-bold h-8 max-sm:h-11 max-sm:text-base"
                    value={warningDays}
                    onChange={(e) => setWarningDays(Number(e.target.value))}
                  />
                  <span className="text-xs text-muted-foreground">days prior</span>
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground flex items-center gap-1">
                  <Palette className="h-3 w-3" /> Warning Color Code:
                </Label>
                <ColorPresetSelector
                  value={warningColor}
                  onChange={setWarningColor}
                  className="w-full"
                />
              </div>
            </div>

            {/* Overdue rule */}
            <div className="space-y-3 rounded-lg border p-4 bg-muted/20 max-sm:p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                  <AlertTriangle className="h-4 w-4 text-primary" />
                  Overdue Milestone
                </div>
                <Badge
                  variant="outline"
                  className={cn("text-[10px] py-0 border", getColorPreset(overdueColor).badgeClass)}
                >
                  Overdue
                </Badge>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  Triggered immediately once a stage passes its scheduled target duration.
                </p>
                <div className="pt-2 text-[11px] font-medium text-muted-foreground">
                  Standard Overdue Alert
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground flex items-center gap-1">
                  <Palette className="h-3 w-3" /> Overdue Color Code:
                </Label>
                <ColorPresetSelector
                  value={overdueColor}
                  onChange={setOverdueColor}
                  className="w-full"
                />
              </div>
            </div>

            {/* Critical rule */}
            <div className="space-y-3 rounded-lg border p-4 bg-muted/20 max-sm:p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                  <AlertTriangle className="h-4 w-4 text-destructive" />
                  Critical Escalation
                  <ContextualHelp
                    label="Critical Escalation"
                    description="When a stage is this many days past its deadline, the Leads list highlights it as critically overdue."
                  />
                </div>
                <Badge
                  variant="outline"
                  className={cn("text-[10px] py-0 border", getColorPreset(severeColor).badgeClass)}
                >
                  Critical
                </Badge>
              </div>
              <div className="space-y-1">
                <Label htmlFor="severe-days" className="text-xs text-muted-foreground">
                  Days past due to escalate:
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="severe-days"
                    type="number"
                    min={1}
                    max={60}
                    className="w-20 font-bold h-8 max-sm:h-11 max-sm:text-base"
                    value={severeDays}
                    onChange={(e) => setSevereDays(Number(e.target.value))}
                  />
                  <span className="text-xs text-muted-foreground">days overdue</span>
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground flex items-center gap-1">
                  <Palette className="h-3 w-3" /> Critical Color Code:
                </Label>
                <ColorPresetSelector
                  value={severeColor}
                  onChange={setSevereColor}
                  className="w-full"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Commercial Lead Statuses & Color Codes */}
      <Card hidden={section !== "statuses"}>
        <CardHeader className="max-sm:p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="text-base flex items-center gap-2">
                <Tag className="h-4 w-4 text-primary" />
                <span className="hidden sm:inline">Commercial Lead Statuses &amp; Color Codes</span>
                <span className="sm:hidden">Status details</span>
              </CardTitle>
              <CardDescription>
                Customize pipeline status display names, badge color codes, and descriptions. These
                colors are reflected on lead cards and badges.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="max-sm:min-h-11 max-sm:w-full"
              onClick={() => setNewStatusOpen(true)}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Status
            </Button>
          </div>
        </CardHeader>
        <CardContent className="max-sm:px-3">
          <div className="divide-y divide-border rounded-lg border overflow-hidden">
            {leadStatuses.map((st) => {
              const currentPreset = getColorPreset(st.color);
              return (
                <div
                  key={st.id}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-muted/30 transition-colors max-sm:gap-2 max-sm:p-2.5"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Input
                        value={st.name}
                        onChange={(e) => handleStatusChange(st.id, "name", e.target.value)}
                        aria-label="Status name"
                        className="h-8 text-sm font-semibold max-w-[200px] max-sm:h-11 max-sm:max-w-none max-sm:text-base"
                      />
                      <Badge
                        variant="outline"
                        className={cn("text-xs font-medium border", st.color)}
                      >
                        {st.name}
                      </Badge>
                      <span className="text-[11px] text-muted-foreground font-mono">
                        id: {st.id}
                      </span>
                      {st.isWon ? (
                        <Badge
                          variant="secondary"
                          className="text-[10px] py-0 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        >
                          Won Outcome
                        </Badge>
                      ) : null}
                      {st.isLost ? (
                        <Badge
                          variant="secondary"
                          className="text-[10px] py-0 bg-rose-500/15 text-rose-700 dark:text-rose-300"
                        >
                          Lost Outcome
                        </Badge>
                      ) : null}
                    </div>
                    <Textarea
                      value={st.description}
                      onChange={(e) => handleStatusChange(st.id, "description", e.target.value)}
                      placeholder="Status description or criteria..."
                      aria-label="Status description"
                      rows={2}
                      className="min-h-14 resize-y text-base text-muted-foreground shadow-none sm:hidden"
                    />
                    <Input
                      value={st.description}
                      onChange={(e) => handleStatusChange(st.id, "description", e.target.value)}
                      placeholder="Status description or criteria..."
                      aria-label="Status description"
                      className="hidden h-7 text-xs text-muted-foreground sm:block"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-4 shrink-0 max-sm:flex-nowrap max-sm:gap-2">
                    <div className="space-y-1 max-sm:min-w-0 max-sm:flex-1">
                      <Label className="text-[11px] text-muted-foreground flex items-center gap-1">
                        <Palette className="h-3 w-3" /> Badge Color:
                      </Label>
                      <ColorPresetSelector
                        value={currentPreset.id}
                        className="max-sm:w-full max-sm:shadow-none"
                        onChange={(colId) => handleStatusChange(st.id, "color", colId)}
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-4 max-sm:min-w-0">
                      <Checkbox
                        id={`active-${st.id}`}
                        checked={st.isActive}
                        onCheckedChange={(c) => handleStatusChange(st.id, "isActive", Boolean(c))}
                      />
                      <Label
                        htmlFor={`active-${st.id}`}
                        className="text-xs cursor-pointer max-sm:flex max-sm:min-h-11 max-sm:items-center"
                      >
                        Active
                      </Label>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card hidden={section !== "stages"}>
        <CardContent className="space-y-4 pt-5 max-sm:space-y-3 max-sm:p-3">
          <div className="space-y-1.5">
            <Label htmlFor="installation-workflow">Workflow</Label>
            <Select value={track} onValueChange={(value) => setTrack(value as typeof track)}>
              <SelectTrigger
                id="installation-workflow"
                className="w-full sm:w-64 max-sm:h-11 max-sm:shadow-none"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {choices.map((option) => (
                  <SelectItem key={option.id} value={option.id} className="max-sm:min-h-11">
                    {option.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <fieldset disabled={saveMutation.isPending} className="min-w-0">
            <ol className="divide-y divide-border rounded-lg border max-sm:border-x-0 max-sm:border-b-0 max-sm:rounded-none">
              {selectedStages.map((stage, index) => {
                const draft = selectedPreferences.get(stage.id);
                const color = draft?.color ?? stage.color;
                const fixedDuration = stage.isTerminal || stage.id === "not_started";
                return (
                  <li
                    key={stage.id}
                    className="flex flex-wrap items-center justify-between gap-4 p-4 max-sm:grid max-sm:gap-2 max-sm:px-0 max-sm:py-3"
                  >
                    <div className="flex min-w-0 flex-1 basis-52 items-start gap-2.5">
                      <span
                        aria-hidden="true"
                        className="w-5 shrink-0 text-right text-xs leading-5 text-muted-foreground tabular-nums"
                      >
                        {index + 1}.
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-1.5 size-2 shrink-0 rounded-full",
                          getColorPreset(color).previewBg,
                        )}
                      />
                      <span className="min-w-0 text-sm leading-5 font-semibold [overflow-wrap:anywhere]">
                        {stage.name}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-start gap-4 max-sm:grid max-sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] max-sm:gap-3">
                      <div className="space-y-1">
                        <Label
                          className="text-xs text-muted-foreground"
                          htmlFor={`color-${stage.id}`}
                        >
                          Stage color
                        </Label>
                        <ColorPresetSelector
                          id={`color-${stage.id}`}
                          value={color}
                          className="max-sm:w-full max-sm:shadow-none"
                          onChange={(value) =>
                            editStage(stage.id, { color: getColorPreset(value).badgeClass })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label
                          className="text-xs text-muted-foreground"
                          htmlFor={fixedDuration ? undefined : `duration-${stage.id}`}
                        >
                          Target duration
                        </Label>
                        {fixedDuration ? (
                          <p className="flex h-8 items-center text-xs text-muted-foreground max-sm:h-11">
                            No target duration
                          </p>
                        ) : (
                          <div className="flex items-center gap-2">
                            <Input
                              id={`duration-${stage.id}`}
                              type="number"
                              min={0}
                              max={365}
                              step={1}
                              value={draft?.defaultDurationDays ?? stage.defaultDurationDays}
                              onChange={(event) =>
                                editStage(stage.id, {
                                  defaultDurationDays: Math.min(
                                    365,
                                    Math.max(0, Math.trunc(Number(event.target.value))),
                                  ),
                                })
                              }
                              className="h-8 w-20 max-sm:h-11 max-sm:w-full max-sm:min-w-0 max-sm:text-base max-sm:shadow-none"
                            />
                            <span className="text-xs text-muted-foreground">days</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </fieldset>
        </CardContent>
      </Card>

      {/* 4. Live Visual Highlighting Preview */}
      <Card hidden={section === "stages"}>
        <CardHeader className="max-sm:p-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Eye className="h-4 w-4 text-primary" />
            Live Table Row Highlighting & Status Preview
          </CardTitle>
          <CardDescription>
            Real-time preview of how leads appear in your pipeline with your selected color codes
            and deadline thresholds.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 max-sm:space-y-2.5 max-sm:px-3">
          {/* Status badges strip preview */}
          <div className="rounded-lg border p-3.5 bg-muted/10 space-y-2">
            <span className="text-xs font-semibold text-muted-foreground block">
              Configured Commercial Status Badges:
            </span>
            <div className="flex flex-wrap gap-2">
              {leadStatuses
                .filter((s) => s.isActive)
                .map((st) => (
                  <Badge
                    key={st.id}
                    variant="outline"
                    className={cn("text-xs font-medium border", st.color)}
                  >
                    {st.name}
                  </Badge>
                ))}
            </div>
          </div>

          {/* Normal row */}
          <div
            className={cn(
              "rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 text-xs",
              getDeadlineRowClasses("normal", deadlineRules),
            )}
          >
            <div className="space-y-0.5">
              <span className="font-semibold text-foreground">
                Elena Rostova — Whole-Home Solar & Heat Pump
              </span>
              <p className="text-muted-foreground text-[11px]">Stage: Assessment Booked</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="text-[10px] bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20"
              >
                Assessment Booked
              </Badge>
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-medium",
                  getDeadlineTextClasses("normal", deadlineRules),
                )}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> On Schedule (Due in 6 days)
              </span>
            </div>
          </div>

          {/* Warning row */}
          <div
            className={cn(
              "rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 text-xs",
              getDeadlineRowClasses("warning", deadlineRules),
            )}
          >
            <div className="space-y-0.5">
              <span className="font-semibold text-foreground">
                Marcus Sterling — Whole Home Energy Retrofit
              </span>
              <p className="text-muted-foreground text-[11px]">Stage: Manual J Calculation</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="text-[10px] bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20"
              >
                Manual J Calculation
              </Badge>
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-semibold",
                  getDeadlineTextClasses("warning", deadlineRules),
                )}
              >
                <Clock className="h-3.5 w-3.5" /> Approaching Due Date (Due in {warningDays} days)
              </span>
            </div>
          </div>

          {/* Overdue row */}
          <div
            className={cn(
              "rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 text-xs",
              getDeadlineRowClasses("overdue", deadlineRules),
            )}
          >
            <div className="space-y-0.5">
              <span className="font-semibold text-foreground">
                Sarah Jenkins — Weatherization & HVAC
              </span>
              <p className="text-muted-foreground text-[11px]">Stage: Weatherization in Progress</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20"
              >
                Weatherization in Progress
              </Badge>
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-semibold",
                  getDeadlineTextClasses("overdue", deadlineRules),
                )}
              >
                <AlertTriangle className="h-3.5 w-3.5" /> Overdue by 3 days
              </span>
            </div>
          </div>

          {/* Critical row */}
          <div
            className={cn(
              "rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 text-xs",
              getDeadlineRowClasses("critical", deadlineRules),
            )}
          >
            <div className="space-y-0.5">
              <span className="font-semibold text-foreground">
                David Miller — Comprehensive Electrification
              </span>
              <p className="text-muted-foreground text-[11px]">
                Stage: Documentation Submitted — HPC
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="text-[10px] bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20"
              >
                Documentation Submitted — HPC
              </Badge>
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-bold",
                  getDeadlineTextClasses("critical", deadlineRules),
                )}
              >
                <AlertTriangle className="h-3.5 w-3.5" /> Severely Overdue ({severeDays}+ days)
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Add Custom Status Dialog */}
      <Dialog open={newStatusOpen} onOpenChange={setNewStatusOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Custom Lead Status</DialogTitle>
            <DialogDescription>
              Create a custom pipeline status and assign an accessible color theme.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="new-status-name">Status Display Name</Label>
              <Input
                id="new-status-name"
                placeholder="e.g. Site Survey Completed"
                value={newStatusName}
                onChange={(e) => setNewStatusName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-status-desc">Description</Label>
              <Textarea
                id="new-status-desc"
                placeholder="Criteria or purpose for this status..."
                value={newStatusDesc}
                onChange={(e) => setNewStatusDesc(e.target.value)}
                rows={2}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Badge Color Theme</Label>
              <ColorPresetSelector
                value={newStatusColor}
                onChange={setNewStatusColor}
                className="w-full"
              />
              <div className="pt-2 flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Preview:</span>
                <Badge
                  variant="outline"
                  className={cn(
                    "text-xs font-medium border",
                    getColorPreset(newStatusColor).badgeClass,
                  )}
                >
                  {newStatusName || "Sample Status"}
                </Badge>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewStatusOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddCustomStatus}>Add Status</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
