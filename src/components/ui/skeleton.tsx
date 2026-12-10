import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-md bg-muted-foreground/15 motion-safe:animate-pulse", className)}
      {...props}
    />
  );
}

export { Skeleton };

export function SkeletonRegion({
  message,
  className,
  children,
}: {
  message: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{message}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export function ListSkeleton({
  rows = 5,
  message = "Loading records…",
  layout = "list",
  className,
}: {
  rows?: number;
  message?: string;
  layout?: "list" | "people" | "tasks";
  className?: string;
}) {
  return (
    <SkeletonRegion message={message} className={className}>
      <div className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-card">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex min-h-16 items-center gap-3 px-4 py-3 sm:gap-5">
            {layout === "people" && <Skeleton className="size-9 shrink-0 rounded-full" />}
            {layout === "tasks" && <Skeleton className="size-4 shrink-0 rounded" />}
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={cn("h-3 max-w-44", index % 2 ? "w-2/3" : "w-4/5")} />
              <Skeleton className="h-2.5 w-1/2 max-w-28" />
            </div>
            <Skeleton className="hidden h-2.5 w-24 sm:block" />
            <Skeleton className="h-5 w-14 shrink-0 rounded-full sm:ml-3 sm:w-16" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}
