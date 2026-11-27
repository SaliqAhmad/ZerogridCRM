import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export function LoadingSpinner({ className }: { className?: string }) {
  return (
    <LoaderCircle
      aria-hidden="true"
      className={cn(
        "size-4 shrink-0 animate-spin motion-reduce:[animation-duration:2.5s]",
        className,
      )}
    />
  );
}
