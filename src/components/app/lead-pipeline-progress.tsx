import { Check, ChevronRight, Clock, List, SkipForward } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  ASSESSMENT_STAGE_ID,
  workflowTransitionError,
  type InstallationStageDefinition,
  type StageHistoryItem,
} from "@/lib/workflow";

const previewStageStyles = {
  Current: {
    marker: "border-primary bg-primary text-primary-foreground",
    badge: "bg-card text-primary",
  },
  Completed: {
    marker: "border-emerald-600/30 bg-card text-emerald-700 dark:text-emerald-400",
    badge: "bg-emerald-600/10 text-emerald-800 dark:text-emerald-300",
  },
  Skipped: {
    marker: "border-amber-600/30 text-amber-800 dark:text-amber-400",
    badge: "bg-amber-500/15 text-amber-900 dark:text-amber-300",
  },
};
const upcomingPreviewStyles = { marker: "", badge: "bg-muted text-muted-foreground" };

export function LeadPipelineProgress({
  stages,
  currentId,
  history,
  installationComplete = false,
  canEdit,
  isAdmin,
  canReviewForReset = false,
  advanceBlockedReason,
  onSelect,
}: {
  stages: InstallationStageDefinition[];
  currentId: string;
  history: StageHistoryItem[];
  installationComplete?: boolean;
  canEdit: boolean;
  isAdmin: boolean;
  canReviewForReset?: boolean;
  advanceBlockedReason?: string | undefined;
  onSelect: (id: string) => void;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const selectedFromPreview = useRef<string>(null);
  const previewList = useRef<HTMLOListElement>(null);
  const current = stages.findIndex((s) => s.id === currentId);
  const done = new Set(history.filter((h) => h.completedAt).map((h) => h.stageId));
  if (installationComplete) done.add(currentId);
  const skipped = stages.filter((s, i) => i < current && !done.has(s.id)).length;
  const completedCount = stages.filter((stage) => done.has(stage.id)).length;
  const resolvedCount = completedCount + skipped;
  const percentage = stages.length ? Math.round((resolvedCount / stages.length) * 100) : 0;
  const firstVisible = Math.max(0, Math.min(current - 1, stages.length - 4));
  const steps = stages.map((stage, index) => {
    const active = index === current && !installationComplete;
    const completed = done.has(stage.id);
    const showCompleted =
      completed && (!active || stage.id === ASSESSMENT_STAGE_ID || stage.proposalStage);
    const wasSkipped = index < current && !completed;
    const restriction =
      (index > current ? advanceBlockedReason : undefined) ??
      workflowTransitionError(stages, currentId, stage.id, isAdmin);
    const status: keyof typeof previewStageStyles | "Next" | "Upcoming" = showCompleted
      ? "Completed"
      : active
        ? "Current"
        : wasSkipped
          ? "Skipped"
          : current >= 0 && index === current + 1 && !installationComplete
            ? "Next"
            : "Upcoming";
    return {
      stage,
      index,
      active,
      showCompleted,
      wasSkipped,
      restriction,
      status,
      disabled: !canEdit || (Boolean(restriction) && !canReviewForReset),
    };
  });
  const visibleSteps = steps.slice(firstVisible, firstVisible + 4);
  return (
    <section aria-label="Pipeline progress" className="overflow-hidden rounded-xl border">
      <div className="space-y-2 bg-muted/30 p-3 sm:space-y-3 sm:p-5">
        <div className="flex items-start justify-between gap-2 sm:flex-wrap sm:gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold sm:text-base">Pipeline progress</h3>
            <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
              {current >= 0 ? `Stage ${current + 1} of ${stages.length}` : "Ready to start"}
              <span className="hidden sm:inline">
                {current >= 0 ? ` · ${stages[current]?.name}` : ""}
              </span>
            </p>
          </div>
          {stages.length > 0 && (
            <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11 shrink-0 max-sm:px-2 max-sm:text-xs"
                >
                  <List aria-hidden="true" />
                  <span className="sm:hidden">All stages</span>
                  <span className="hidden sm:inline">View all stages</span>
                </Button>
              </DialogTrigger>
              <DialogContent
                className="flex max-h-[min(44rem,calc(100dvh-1.5rem))] max-w-xl flex-col gap-0 overflow-hidden bg-card p-0 sm:p-0"
                onOpenAutoFocus={(event) => {
                  const list = previewList.current;
                  if (!list) return;
                  event.preventDefault();
                  const currentRow = list.querySelector<HTMLElement>('[aria-current="step"]');
                  if (currentRow) {
                    const row = currentRow.closest("li");
                    if (row) list.scrollTop = Math.max(0, row.offsetTop - list.clientHeight / 3);
                  }
                  (currentRow instanceof HTMLButtonElement && !currentRow.disabled
                    ? currentRow
                    : list
                  ).focus({ preventScroll: true });
                }}
                onCloseAutoFocus={() => {
                  const selected = selectedFromPreview.current;
                  if (!selected) return;
                  selectedFromPreview.current = null;
                  onSelect(selected);
                }}
              >
                <DialogHeader className="shrink-0 border-b bg-muted/30 px-4 py-4 pr-14 sm:px-6 sm:pr-14">
                  <DialogTitle>All workflow stages</DialogTitle>
                  <DialogDescription>
                    {installationComplete
                      ? "Workflow complete"
                      : current >= 0
                        ? `Stage ${current + 1} of ${stages.length}`
                        : `${stages.length} stages`}{" "}
                    · {completedCount} completed{skipped > 0 ? ` · ${skipped} skipped` : ""}
                  </DialogDescription>
                </DialogHeader>
                <ol
                  ref={previewList}
                  tabIndex={0}
                  className="relative min-h-0 overflow-y-auto overscroll-contain px-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4"
                  aria-label="All workflow stages"
                >
                  {steps.map(({ stage, index, status, active, disabled, restriction }) => {
                    const Row = disabled ? "div" : "button";
                    const previewStatus = active ? "Current" : status;
                    const styles =
                      previewStatus === "Next" || previewStatus === "Upcoming"
                        ? upcomingPreviewStyles
                        : previewStageStyles[previewStatus];
                    return (
                      <li key={stage.id} className="group/step relative">
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute -bottom-4 left-[1.75rem] top-6 z-10 w-px bg-border group-last/step:hidden"
                        />
                        <Row
                          type={disabled ? undefined : "button"}
                          aria-current={active ? "step" : undefined}
                          className={cn(
                            "relative flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            active ? "bg-primary/10" : !disabled && "hover:bg-muted",
                          )}
                          onClick={
                            disabled
                              ? undefined
                              : () => {
                                  selectedFromPreview.current = stage.id;
                                  setPreviewOpen(false);
                                }
                          }
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "relative z-20 grid size-8 shrink-0 place-items-center rounded-full border bg-card text-xs font-semibold tabular-nums text-muted-foreground",
                              styles.marker,
                            )}
                          >
                            {previewStatus === "Completed" ? (
                              <Check className="size-4" />
                            ) : previewStatus === "Skipped" ? (
                              <SkipForward className="size-3.5" />
                            ) : (
                              index + 1
                            )}
                          </span>
                          <span className="min-w-0 flex-1 break-words font-medium leading-snug">
                            {stage.name}
                            {restriction && disabled && (
                              <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                                {restriction}
                              </span>
                            )}
                          </span>
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                              styles.badge,
                            )}
                          >
                            {previewStatus}
                          </span>
                          <ChevronRight
                            aria-hidden="true"
                            className={cn(
                              "hidden size-4 shrink-0 text-muted-foreground sm:block",
                              disabled && "invisible",
                            )}
                          />
                        </Row>
                      </li>
                    );
                  })}
                </ol>
              </DialogContent>
            </Dialog>
          )}
        </div>
        <div
          role="progressbar"
          aria-label="Workflow progress"
          aria-valuenow={resolvedCount}
          aria-valuetext={`${completedCount} completed, ${skipped} skipped, ${stages.length} total`}
          aria-valuemin={0}
          aria-valuemax={stages.length || 1}
          className="h-2 overflow-hidden rounded-full bg-border"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${percentage}%` }}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          <span className="sm:hidden">
            {completedCount} done · {skipped} skipped · {percentage}%
          </span>
          <span className="hidden sm:inline">
            {completedCount} of {stages.length} completed · {skipped} skipped ·{" "}
            {steps.filter((step) => step.status === "Next" || step.status === "Upcoming").length}{" "}
            upcoming
            {installationComplete ? " · Workflow complete" : ` · ${percentage}% progressed`}
          </span>
        </p>
      </div>
      <ol
        className="grid grid-cols-1 gap-y-1 px-3 py-3 sm:grid-cols-4 sm:gap-y-4 sm:px-5 sm:py-5"
        aria-label="Nearby workflow stages"
      >
        {visibleSteps.map(
          (
            { stage, index, active, showCompleted, wasSkipped, restriction, status, disabled },
            slot,
          ) => {
            return (
              <li key={stage.id} className="relative min-w-0">
                {slot < visibleSteps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-5 top-9 w-px bg-border sm:hidden"
                  />
                )}
                {slot < visibleSteps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={`absolute left-1/2 top-6 hidden h-1 w-full sm:block ${showCompleted ? "bg-emerald-600/60" : "bg-border"}`}
                  />
                )}
                <button
                  type="button"
                  aria-current={active ? "step" : undefined}
                  aria-label={`${stage.name} · ${status}${restriction ? ` · ${restriction}` : ""}`}
                  disabled={disabled}
                  title={restriction ?? stage.description ?? stage.name}
                  onClick={() => onSelect(stage.id)}
                  className="relative flex h-full w-full flex-col items-center gap-2 rounded-lg px-2 pb-2 text-center max-sm:min-h-14 max-sm:flex-row max-sm:gap-3 max-sm:py-2 max-sm:text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring enabled:hover:bg-muted/40 disabled:cursor-default"
                >
                  <span
                    className={`relative z-10 grid size-8 sm:size-12 shrink-0 place-items-center rounded-full border-4 border-card text-sm font-semibold ring-2 ${showCompleted ? "bg-emerald-600 text-white ring-emerald-600/20" : active ? "bg-primary text-primary-foreground ring-primary/30" : wasSkipped ? "bg-amber-50 text-amber-800 ring-amber-300" : "bg-muted text-muted-foreground ring-border"}`}
                  >
                    {showCompleted ? (
                      <Check className="size-5" aria-hidden="true" />
                    ) : wasSkipped ? (
                      <SkipForward className="size-4" aria-hidden="true" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span className="min-w-0 max-sm:flex max-sm:flex-1 max-sm:flex-col">
                    <span
                      className={`flex flex-wrap items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wide max-sm:order-2 max-sm:justify-start max-sm:font-medium max-sm:normal-case max-sm:tracking-normal ${active ? "text-primary" : "text-muted-foreground"}`}
                    >
                      <span>{status}</span>
                    </span>
                    <span className="mt-1 block text-xs font-medium leading-snug max-sm:mt-0 sm:text-sm">
                      {stage.name}
                    </span>
                    {stage.defaultDurationDays > 0 && (
                      <span className="mt-1.5 hidden flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground sm:flex">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="size-3" />
                          Target {stage.defaultDurationDays}d
                        </span>
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          },
        )}
      </ol>
      <p className="border-t px-3 py-2 text-[11px] text-muted-foreground sm:px-4 sm:py-3 sm:text-xs">
        <span className="sm:hidden">Tap a stage to view details.</span>
        <span className="hidden sm:inline">
          {isAdmin
            ? "You can move between available stages. Required milestones cannot be skipped."
            : "Advance one step at a time. Only Admins and Super Admins can skip or revisit stages; restricted steps need an Admin."}
        </span>
      </p>
    </section>
  );
}
