import type { ReactNode } from "react";
import { Home, MapPin, Users } from "lucide-react";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const propertyDrawer =
  "flex h-dvh w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl [&>button:last-child]:rounded-full [&>button:last-child]:hover:bg-muted";
export const drawerBody =
  "min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 text-sm [overflow-wrap:anywhere] sm:space-y-4 sm:p-5";

export function PropertyHeader({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description: ReactNode;
  children?: ReactNode;
}) {
  const Icon = children ? Users : MapPin;
  return (
    <DialogHeader className="shrink-0 space-y-0 border-b bg-card p-4 pr-14 sm:p-5 sm:pr-14">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
          <Icon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
          <DialogTitle className="text-lg leading-tight font-semibold tracking-tight sm:text-xl">
            {title}
          </DialogTitle>
          <DialogDescription className="text-sm leading-snug">{description}</DialogDescription>
          {children && <div className="flex flex-wrap items-center gap-2 pt-1">{children}</div>}
        </div>
      </div>
    </DialogHeader>
  );
}

export function PropertySection({ id, children }: { id?: string | null; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Home className="size-4 text-muted-foreground" aria-hidden />
          Property details
        </h3>
        {id && <span className="text-xs tabular-nums text-muted-foreground">Parcel {id}</span>}
      </header>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 p-4 sm:gap-x-6">{children}</dl>
    </section>
  );
}

export function PropertyDetailCell({
  label,
  value,
  wide = false,
}: {
  label: string;
  value: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "col-span-2 min-w-0" : "min-w-0"}>
      <dt className="text-xs leading-snug text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm font-medium leading-snug tabular-nums">
        {value ?? <span className="text-xs font-normal text-muted-foreground">Not recorded</span>}
      </dd>
    </div>
  );
}
