import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { countLabel } from "@/lib/count-label";

export function AssignmentNavigator({
  records,
  activeId,
  onOpen,
  disabled = false,
  allowStart = false,
  compact = false,
}: {
  records: readonly { id: string; followupDue: boolean }[];
  activeId: string | null;
  onOpen: (id: string) => void;
  disabled?: boolean;
  allowStart?: boolean;
  compact?: boolean;
}) {
  const index = records.findIndex(({ id }) => id === activeId);
  const current = records[index];
  if (!records.length || (!current && !allowStart)) return null;
  const previous = records[index - 1];
  const next = records[index + 1];
  return (
    <nav
      aria-label="Assigned household navigation"
      className={
        compact
          ? "flex items-center gap-2"
          : "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center rounded-md border border-border bg-card p-0.5"
      }
    >
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={
          compact
            ? "size-11 [&_svg]:size-5 rounded-full border border-border bg-card/95 p-0 text-primary shadow-md backdrop-blur-sm hover:bg-card active:scale-95 disabled:opacity-50 motion-reduce:transition-none"
            : "h-8 min-w-0 gap-1 px-1.5 text-[11px] shadow-none"
        }
        aria-label="Previous assigned household"
        disabled={!previous || disabled}
        onClick={() => previous && onOpen(previous.id)}
      >
        {compact ? (
          <ArrowLeft className="size-5 shrink-0" strokeWidth={2.25} aria-hidden="true" />
        ) : (
          <ChevronLeft className="size-4 shrink-0" aria-hidden="true" />
        )}{" "}
        {!compact && "Previous"}
      </Button>
      <span
        role="status"
        className={
          compact
            ? "sr-only"
            : "min-w-14 border-x border-border px-2 text-center text-[11px] tabular-nums text-muted-foreground"
        }
      >
        {current
          ? `${index + 1} of ${records.length}`
          : `${records.length} ${countLabel(records.length, "household")}`}
        {current?.followupDue && (
          <strong className="block font-medium text-foreground">Follow-up due</strong>
        )}
      </span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={
          compact
            ? "size-11 [&_svg]:size-5 rounded-full border border-border bg-card/95 p-0 text-primary shadow-md backdrop-blur-sm hover:bg-card active:scale-95 disabled:opacity-50 motion-reduce:transition-none"
            : "h-8 min-w-0 gap-1 px-1.5 text-[11px] font-semibold shadow-none"
        }
        aria-label={current ? "Next household" : "Start review"}
        disabled={!next || disabled}
        onClick={() => next && onOpen(next.id)}
      >
        {!compact && (current ? "Next" : "Start review")}{" "}
        {compact ? (
          <ArrowRight className="size-5 shrink-0" strokeWidth={2.25} aria-hidden="true" />
        ) : (
          <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
        )}
      </Button>
    </nav>
  );
}
