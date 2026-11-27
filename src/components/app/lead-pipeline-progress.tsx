import { Check, Clock, LockKeyhole, SkipForward } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  workflowTransitionError,
  type InstallationStageDefinition,
  type StageHistoryItem,
} from "@/lib/workflow";

export function LeadPipelineProgress({
  stages,
  currentId,
  history,
  canEdit,
  isAdmin,
  onSelect,
}: {
  stages: InstallationStageDefinition[];
  currentId: string;
  history: StageHistoryItem[];
  canEdit: boolean;
  isAdmin: boolean;
  onSelect: (id: string) => void;
}) {
  const track = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // Scroll only the stage track; do not move the user's page position.
    const container = track.current;
    const current = container?.querySelector<HTMLElement>('[aria-current="step"]');
    if (container && current)
      container.scrollLeft = Math.max(
        0,
        current.offsetLeft - container.clientWidth / 2 + current.offsetWidth / 2,
      );
  }, [currentId]);
  const current = stages.findIndex((s) => s.id === currentId);
  const terminal = Boolean(stages[current]?.isTerminal);
  const done = new Set(history.filter((h) => h.completedAt).map((h) => h.stageId));
  if (terminal) done.add(currentId);
  const skipped = stages.filter((s, i) => i < current && !done.has(s.id)).length;
  const percentage = stages.length ? Math.round(((current + 1) / stages.length) * 100) : 0;
  return (
    <section aria-label="Pipeline progress" className="overflow-hidden rounded-xl border">
      <div className="space-y-3 bg-muted/30 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold">Pipeline progress</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {current >= 0 ? `Stage ${current + 1} of ${stages.length}` : "Ready to start"}
              {current >= 0 ? ` · ${stages[current]?.name}` : ""}
            </p>
          </div>
          <span className="rounded-full border bg-card px-3 py-1 text-xs font-medium">
            {terminal ? "Workflow complete" : "Stage position"} · {percentage}%
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Pipeline stage position"
          aria-valuenow={percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 overflow-hidden rounded-full bg-border"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${percentage}%` }}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {stages.filter((s) => done.has(s.id)).length} completed · {skipped} skipped ·{" "}
          {Math.max(0, stages.length - current - 1)} upcoming
        </p>
      </div>
      <ol
        ref={track}
        className="relative flex overflow-x-auto px-3 py-6 sm:px-5"
        aria-label="Workflow stages"
        tabIndex={0}
      >
        {stages.map((stage, index) => {
          const active = index === current && !terminal;
          const completed = done.has(stage.id);
          const wasSkipped = index < current && !completed;
          const restriction = workflowTransitionError(stages, currentId, stage.id, isAdmin);
          const status = active
            ? "Current"
            : completed
              ? "Completed"
              : wasSkipped
                ? "Skipped"
                : index === current + 1
                  ? "Next"
                  : "Upcoming";
          const restricted =
            stage.adminOnly || stage.id === "material_order" || stage.id === "scheduling";
          return (
            <li key={stage.id} className="relative min-w-36 flex-1 basis-36">
              {index < stages.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`absolute left-1/2 top-6 h-1 w-full ${completed ? "bg-emerald-600/60" : "bg-border"}`}
                />
              )}
              <button
                type="button"
                aria-current={active ? "step" : undefined}
                aria-label={`${stage.name} · ${status}${restriction ? ` · ${restriction}` : ""}`}
                disabled={!canEdit || Boolean(restriction)}
                title={restriction ?? stage.description ?? stage.name}
                onClick={() => onSelect(stage.id)}
                className="relative flex h-full w-full flex-col items-center gap-2 rounded-lg px-2 pb-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring enabled:hover:bg-muted/40 disabled:cursor-default"
              >
                <span
                  className={`grid size-12 shrink-0 place-items-center rounded-full border-4 border-card text-sm font-semibold ring-2 ${active ? "bg-primary text-primary-foreground ring-primary/30" : completed ? "bg-emerald-600 text-white ring-emerald-600/20" : wasSkipped ? "bg-amber-50 text-amber-800 ring-amber-300" : "bg-muted text-muted-foreground ring-border"}`}
                >
                  {completed ? (
                    <Check className="size-5" aria-hidden="true" />
                  ) : wasSkipped ? (
                    <SkipForward className="size-4" aria-hidden="true" />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="min-w-0">
                  <span
                    className={`flex flex-wrap items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wide ${active ? "text-primary" : "text-muted-foreground"}`}
                  >
                    <span>{status}</span>
                  </span>
                  <span className="mt-1 block text-sm font-medium leading-snug">{stage.name}</span>
                  <span className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3" />
                      {stage.defaultDurationDays > 0
                        ? `Target ${stage.defaultDurationDays}d`
                        : stage.isTerminal
                          ? "Final milestone"
                          : "No target duration"}
                    </span>
                    {stage.required && <span className="font-medium">Required</span>}
                    {restricted && (
                      <span className="inline-flex items-center gap-1">
                        <LockKeyhole className="size-3" /> Admins
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="border-t px-4 py-3 text-xs text-muted-foreground">
        {isAdmin
          ? "You can move between available stages. Required milestones cannot be skipped."
          : "Advance one step at a time. Only Admins and Super Admins can skip or revisit stages; restricted steps need an Admin."}
      </p>
    </section>
  );
}
