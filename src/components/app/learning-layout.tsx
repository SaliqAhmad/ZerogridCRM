import type { LucideIcon } from "lucide-react";

export function LearningLayout({ title, icon: Icon }: { title: string; icon: LucideIcon }) {
  return (
    <div className="mx-auto max-w-[1600px] px-3 pt-5 pb-20 sm:px-6 sm:pt-7 lg:px-8">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
      <div className="grid min-h-72 place-items-center rounded-2xl border bg-card bg-[radial-gradient(ellipse_at_top,var(--color-brand-soft),transparent_70%)] px-6 py-12 text-center shadow-xs sm:min-h-88">
        <div className="flex flex-col items-center gap-6">
          <div className="grid size-16 place-items-center rounded-2xl border border-primary/10 bg-card text-primary shadow-xs ring-8 ring-primary/5">
            <Icon className="size-7" aria-hidden="true" />
          </div>
          <p className="text-2xl font-semibold tracking-tight sm:text-3xl">Coming soon</p>
        </div>
      </div>
    </div>
  );
}
