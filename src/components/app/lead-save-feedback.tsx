import { CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function LeadSaveFeedback({
  message,
  error = false,
}: {
  message: string | undefined;
  error?: boolean;
}) {
  if (!message) return null;
  return (
    <p
      role={error ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-md px-3 py-2 text-sm",
        error ? "bg-destructive/10 text-destructive" : "bg-positive-soft text-positive",
      )}
    >
      {!error && <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
      {message}
    </p>
  );
}
