import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { countLabel } from "@/lib/count-label";

export function AssignmentNavigator({
  records,
  activeId,
  onOpen,
  disabled = false,
  allowStart = false,
}: {
  records: readonly { id: string; followupDue: boolean }[];
  activeId: string | null;
  onOpen: (id: string) => void;
  disabled?: boolean;
  allowStart?: boolean;
}) {
  const index = records.findIndex(({ id }) => id === activeId);
  const current = records[index];
  if (!records.length || (!current && !allowStart)) return null;
  const previous = records[index - 1];
  const next = records[index + 1];
  return (
    <nav
      aria-label="Assigned household navigation"
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2"
    >
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="min-h-11"
        disabled={!previous || disabled}
        onClick={() => previous && onOpen(previous.id)}
      >
        <ChevronLeft aria-hidden="true" /> Previous
      </Button>
      <span
        role="status"
        className={
          allowStart
            ? "rounded-md bg-card px-1.5 py-1 text-center text-xs text-foreground shadow-sm"
            : "text-center text-xs text-muted-foreground"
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
        variant="outline"
        className="min-h-11"
        disabled={!next || disabled}
        onClick={() => next && onOpen(next.id)}
      >
        {current ? "Next household" : "Start review"} <ChevronRight aria-hidden="true" />
      </Button>
    </nav>
  );
}
