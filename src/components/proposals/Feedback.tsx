import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Component, type ReactNode } from "react";
import { AlertCircle, ArrowRight, PackageOpen, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function Feedback({
  title,
  children,
  kind = "empty",
  action,
  onAction,
}: {
  title: string;
  children?: ReactNode;
  kind?: "empty" | "error" | "loading" | "info";
  action?: string;
  onAction?: () => void;
}) {
  const Icon = kind === "error" ? AlertCircle : PackageOpen;
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={`no-print flex gap-4 rounded-lg border p-5 ${
        kind === "error"
          ? "border-destructive/30 bg-destructive/5"
          : "border-border bg-secondary/40"
      }`}
    >
      <div className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
        {kind === "loading" ? (
          <LoadingSpinner className="size-5" />
        ) : (
          <Icon className="size-5" aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="mb-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          ZeroGrid proposals
        </p>
        <h3 className="font-semibold">{title}</h3>
        {children && (
          <div className="mt-2 break-words text-sm leading-relaxed text-muted-foreground">
            {children}
          </div>
        )}
        {action && (
          <Button variant="outline" size="sm" className="mt-4" onClick={onAction}>
            {action}
            <ArrowRight className="ml-1.5 size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

export function WizardLoading() {
  return (
    <div role="status">
      <span className="sr-only">Loading proposal…</span>
      <div aria-hidden="true" className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-6 w-48 max-w-full" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-4">
            <Skeleton className="h-64 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
          <Skeleton className="h-96 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export class WizardBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <Feedback kind="error" title="This step couldn’t open">
          Your proposal has not been reset. Try opening this step again.
        </Feedback>
        <Button className="mt-5" onClick={() => this.setState({ failed: false })}>
          <RotateCcw className="mr-1.5 size-4" />
          Try again
        </Button>
      </main>
    ) : (
      this.props.children
    );
  }
}
