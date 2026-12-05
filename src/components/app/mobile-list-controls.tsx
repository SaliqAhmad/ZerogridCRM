import { useId, useState, type ReactNode } from "react";
import { Ellipsis, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

type FilterChip = { id: string; label: string; remove: () => void };

export function MobileFilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1 text-sm font-medium">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className="field min-h-11"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </select>
    </div>
  );
}

export function MobileListFilters<T>({
  title,
  value,
  defaults,
  chips,
  onApply,
  children,
}: {
  title: string;
  value: T;
  defaults: T;
  chips: FilterChip[];
  onApply: (value: T) => void;
  children: (draft: T, update: (draft: T) => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(value);
        setOpen(next);
      }}
    >
      <SheetTrigger asChild>
        <Button type="button" variant="outline" className="min-h-11 shrink-0 sm:hidden">
          <SlidersHorizontal aria-hidden="true" />
          Filters{chips.length > 0 && ` (${chips.length})`}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="flex max-h-[85dvh] flex-col gap-4 rounded-t-2xl p-4">
        <SheetHeader className="pr-11 text-left">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>Apply filters to update the list.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-1">
          {children(draft, setDraft)}
        </div>
        <SheetFooter className="flex-row justify-between gap-2 pb-[env(safe-area-inset-bottom)]">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => setDraft(defaults)}
          >
            Reset
          </Button>
          <Button
            type="button"
            className="min-h-11"
            onClick={() => {
              onApply(draft);
              setOpen(false);
            }}
          >
            Apply filters
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function MobileFilterChips({ chips }: { chips: FilterChip[] }) {
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap gap-x-2 sm:hidden" role="group" aria-label="Active filters">
      {chips.map(({ id, label, remove }) => (
        <button
          key={id}
          type="button"
          aria-label={`Remove filter ${label}`}
          className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-md px-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring"
          onClick={remove}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-md bg-brand-soft px-2 py-1.5 text-foreground">
            <span className="min-w-0 break-words">{label}</span>
            <X className="size-3.5 shrink-0" aria-hidden="true" />
          </span>
        </button>
      ))}
    </div>
  );
}

export function MobileListMore({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11 shrink-0 sm:hidden"
          aria-label={label}
        >
          More
          <Ellipsis aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={label}
        className="grid w-max max-w-[calc(100vw-2rem)] gap-1 p-2 motion-reduce:animate-none [&_a]:justify-start [&_button]:min-h-11 [&_button]:justify-start"
        onFocusOutside={(event) => {
          if (event.target instanceof Element && event.target.closest('[role="dialog"]')) {
            event.preventDefault();
          }
        }}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
