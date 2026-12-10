import { cn } from "@/lib/utils";

// Pair this decorative indicator with a visible label or an accessible control name.
export function LoadingSpinner({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("zg-spinner inline-block size-4 shrink-0", className)} />
  );
}

export function InlineLoading({ message, className }: { message: string; className?: string }) {
  return (
    <p role="status" className={cn("flex items-center gap-2.5 text-sm font-medium", className)}>
      <LoadingSpinner className="text-primary" />
      {message}
    </p>
  );
}

export function LoadingState({
  message = "Loading…",
  className,
  size = "default",
}: {
  message?: string;
  className?: string;
  size?: "sm" | "default" | "lg";
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center justify-center gap-2.5 px-4 text-center",
        size === "sm" ? "py-6" : size === "lg" ? "py-14 md:py-20" : "py-10 md:py-12",
        className,
      )}
    >
      <LoadingSpinner
        className={cn(
          "text-primary",
          size === "sm" ? "size-4" : size === "lg" ? "size-7" : "size-5",
        )}
      />
      <p className="text-sm font-medium text-muted-foreground">{message}</p>
    </div>
  );
}
