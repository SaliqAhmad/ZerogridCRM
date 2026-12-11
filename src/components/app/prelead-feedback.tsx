import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { cn } from "@/lib/utils";

export function PendingLabel({
  pending,
  label,
  children,
}: {
  pending: boolean;
  label: string;
  children: React.ReactNode;
}) {
  if (!pending) return children;
  return (
    <>
      <LoadingSpinner />
      {label}
    </>
  );
}

export function PreLeadLoading({
  title,
  detail,
  paused = false,
  compact = false,
}: {
  title: string;
  detail?: string;
  paused?: boolean;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      aria-atomic="true"
      className={cn(
        "flex items-start gap-3 text-sm text-foreground",
        compact ? "py-1" : "rounded-xl border bg-muted/40 p-4",
      )}
    >
      {!paused && <LoadingSpinner className="mt-0.5 text-primary" />}
      <div>
        <p className="font-semibold">{paused ? "Waiting for a connection…" : title}</p>
        {!paused && detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
      </div>
    </div>
  );
}
