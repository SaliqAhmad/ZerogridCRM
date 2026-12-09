import { cn } from "@/lib/utils";

export function LoadingSpinner({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
    >
      <circle cx="12" cy="12" r="9.5" strokeWidth="2.5" strokeOpacity="0.18" />
      <g className="zg-spinner-ring">
        <circle cx="12" cy="12" r="9.5" strokeWidth="2.75" className="zg-spinner-arc" />
      </g>
    </svg>
  );
}
