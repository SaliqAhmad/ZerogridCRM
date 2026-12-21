import { ContextualHelp } from "@/components/app/contextual-help";
import { useId, useRef, useState, useSyncExternalStore } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, Map, Satellite, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FUEL_STYLES, type ParcelFuel } from "@/lib/parcel-fuel";
import { MobileMapSheetHandle } from "./property-explorer/mobile-map-sheet";
import { finishMobileMapSheetMotion } from "./property-explorer/mobile-map-sheet-motion";
import { FuelIcon } from "./fuel-icon";
import type { ParcelCrmStage } from "@/lib/parcel-crm-filter";

const phoneViewport = "(max-width: 639px)";
const isPhone = () => window.matchMedia(phoneViewport).matches;
const subscribeToViewport = (onChange: () => void) => {
  const query = window.matchMedia(phoneViewport);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

export function ExplorerPropertyFilters({
  owner,
  onOwner,
  stage,
  onStage,
  management,
  canViewLeads,
  owners,
  fuels,
  onFuels,
  expanded,
  basemap,
  onBasemapChange,
}: {
  expanded: boolean;
  basemap: "streets" | "satellite";
  onBasemapChange: (value: "streets" | "satellite") => void;
  owner: string;
  onOwner: (value: string) => void;
  stage: ParcelCrmStage;
  onStage: (value: ParcelCrmStage) => void;
  management: boolean;
  canViewLeads: boolean;
  owners: { id: string; name: string }[];
  fuels: ParcelFuel[];
  onFuels: (value: ParcelFuel[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const filterId = useId();
  const mobile = useSyncExternalStore(subscribeToViewport, isPhone, () => false);
  const crmCount = Number(management && owner !== "all") + Number(stage !== "all");
  const count = crmCount + (mobile ? fuels.length : Number(fuels.length > 0));
  const titleRef = useRef<HTMLHeadingElement>(null);
  const reset = () => {
    if (management && owner !== "all") onOwner("all");
    onStage("all");
    onFuels([]);
  };
  const trigger = (
    <Button
      size="icon"
      variant={count ? "secondary" : "ghost"}
      className={`relative size-9 shrink-0 shadow-none ${mobile && count ? "gap-0.5" : ""}`}
      aria-label={count ? `Filters (${count})` : "Filters"}
      title={count ? `Filters (${count} active)` : "Filters"}
    >
      <SlidersHorizontal className="size-4" aria-hidden="true" />
      {count > 0 && (
        <span
          aria-hidden="true"
          className={`grid min-h-4 min-w-4 shrink-0 place-items-center rounded-full bg-primary px-0.5 text-[10px] font-semibold leading-none text-primary-foreground ${mobile ? "" : "absolute -top-0.5 -right-0.5 px-1"}`}
        >
          {count}
        </span>
      )}
    </Button>
  );
  const fields = (
    <>
      <fieldset
        className={
          mobile ? "space-y-2" : `space-y-1.5 border-b pb-3 ${expanded ? "" : "sm:hidden"}`
        }
      >
        <legend
          className={
            mobile
              ? "mb-2 text-sm font-semibold text-foreground"
              : "text-xs font-semibold text-muted-foreground"
          }
        >
          Map style
        </legend>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          {(["satellite", "streets"] as const).map((style) => {
            const Icon = style === "satellite" ? Satellite : Map;
            return (
              <Button
                key={style}
                type="button"
                variant={basemap === style ? "default" : "ghost"}
                aria-pressed={basemap === style}
                className={mobile ? "min-h-11 text-sm" : "min-h-10"}
                onClick={() => onBasemapChange(style)}
              >
                <Icon aria-hidden />
                {style === "satellite" ? "Satellite" : "Streets"}
              </Button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className={mobile ? "min-w-0 space-y-2" : "space-y-1.5"}>
        {mobile ? (
          <legend className="mb-1 text-sm font-semibold text-foreground">
            CRM records <FilterCount count={crmCount} />
          </legend>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <legend className="text-[11px] font-semibold text-muted-foreground">CRM records</legend>
            {!management && (
              <span className="text-[11px] text-muted-foreground">Scoped to your assignments</span>
            )}
          </div>
        )}
        {mobile && !management && (
          <p className="text-xs text-muted-foreground">Scoped to your assignments</p>
        )}
        <div className="grid grid-cols-2 gap-2">
          {management && (
            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor={`${filterId}-owner`}
                className="flex flex-1 items-center text-xs font-medium text-foreground"
              >
                Sales owner
              </label>
              <select
                id={`${filterId}-owner`}
                className={mobile ? "field h-11 px-2 text-base" : "field h-8 px-2 text-xs"}
                value={owner}
                onChange={(event) => onOwner(event.target.value)}
              >
                <option value="all">All owners</option>
                <option value="mine">Assigned to me</option>
                {canViewLeads && <option value="unassigned">Unassigned properties</option>}
                {owners.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className={`flex min-w-0 flex-col gap-1 ${management ? "" : "col-span-full"}`}>
            <div
              className={
                mobile
                  ? "flex h-8 flex-1 items-center justify-between gap-1"
                  : "flex flex-1 items-center gap-1"
              }
            >
              <label htmlFor={`${filterId}-stage`} className="text-xs font-medium text-foreground">
                CRM stage
              </label>
              <ContextualHelp
                label="CRM stage"
                {...(mobile && { triggerClassName: "[@media(pointer:fine)]:size-9" })}
                description="Pre-Leads are still being reviewed or contacted. Leads are already in the sales pipeline."
              />
            </div>
            <select
              id={`${filterId}-stage`}
              className={mobile ? "field h-11 px-2 text-base" : "field h-8 px-2 text-xs"}
              value={stage}
              onChange={(event) => onStage(event.target.value as ParcelCrmStage)}
            >
              <option value="all">All stages</option>
              <option value="prelead">Pre-Leads</option>
              {canViewLeads && <option value="lead">Leads</option>}
            </select>
          </div>
        </div>
      </fieldset>
      <FuelOptions fuels={fuels} onFuels={onFuels} mobile={mobile} />
    </>
  );

  if (mobile) {
    return (
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/35 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 duration-200 motion-reduce:animate-none" />
          <Dialog.Content
            data-testid="mobile-property-filters"
            data-map-sheet="filters"
            onAnimationEnd={finishMobileMapSheetMotion}
            style={{ maxHeight: "calc(100% - max(0.75rem, env(safe-area-inset-top, 0px)))" }}
            className="fixed inset-x-0 bottom-0 z-50 flex min-h-0 w-full flex-col rounded-t-2xl bg-popover text-popover-foreground shadow-xl outline-none"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              titleRef.current?.focus({ preventScroll: true });
            }}
          >
            <MobileMapSheetHandle label="Dismiss filters" onDismiss={() => setOpen(false)} />
            <header className="flex shrink-0 items-start justify-between gap-2 border-b px-4 pt-1 pb-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Dialog.Title
                    ref={titleRef}
                    tabIndex={-1}
                    className="text-lg font-semibold tracking-tight outline-none"
                  >
                    Property filters
                  </Dialog.Title>
                  {count > 0 && (
                    <span
                      role="status"
                      className="rounded-full bg-positive-soft px-2 py-0.5 text-xs font-semibold text-positive"
                    >
                      {count} active
                    </span>
                  )}
                </div>
                <Dialog.Description className="mt-0.5 text-xs text-muted-foreground">
                  Changes update the map as you go.
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-11 shrink-0 text-muted-foreground"
                  aria-label="Close filters"
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </header>
            <div
              data-filter-scroll
              className="min-h-0 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-3"
            >
              {fields}
            </div>
            <footer className="grid shrink-0 grid-cols-[1fr_2fr] gap-2 border-t bg-popover px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={!count}
                onClick={reset}
              >
                Reset
              </Button>
              <Dialog.Close asChild>
                <Button type="button" className="min-h-11">
                  Done
                </Button>
              </Dialog.Close>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        collisionPadding={12}
        className="max-h-[min(24rem,var(--radix-popover-content-available-height))] w-[min(20.5rem,calc(100vw-1.5rem))] space-y-2.5 overflow-y-auto overscroll-contain rounded-xl p-3 shadow-lg"
        aria-label="Property filters"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
          <div className="flex items-center gap-2">
            <p className="text-xs font-semibold text-foreground sm:text-sm">Property filters</p>
            {count > 0 && (
              <span className="rounded-full bg-positive-soft px-2 py-0.5 text-[10px] font-semibold text-positive">
                {count} active
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {count > 0 && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={reset}
              >
                Reset
              </Button>
            )}
            <Button
              size="icon"
              variant="ghost"
              className="size-7 text-muted-foreground hover:text-foreground"
              aria-label="Close filters"
              onClick={() => setOpen(false)}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </div>
        {fields}
      </PopoverContent>
    </Popover>
  );
}

function FilterCount({ count }: { count: number }) {
  return count > 0 ? (
    <span
      className="ml-1 inline-flex rounded-full bg-positive-soft px-1.5 text-[11px] font-semibold text-positive"
      aria-label={`${count} active`}
    >
      {count}
    </span>
  ) : null;
}

const extraFuels = new Set<string>(["other", "mixed", "unknown"]);

function FuelOptions({
  fuels,
  onFuels,
  mobile,
}: {
  mobile: boolean;
  fuels: ParcelFuel[];
  onFuels: (value: ParcelFuel[]) => void;
}) {
  const [showMore, setShowMore] = useState(false);
  const listId = useId();
  return (
    <fieldset className="space-y-1.5 border-t border-border/70 pt-2.5">
      <legend
        className={
          mobile
            ? "text-sm font-semibold text-foreground"
            : "text-[11px] font-semibold text-muted-foreground"
        }
      >
        Heating fuel {mobile && <FilterCount count={fuels.length} />}
      </legend>
      <div id={listId} className="grid grid-cols-2 gap-1.5">
        {(Object.keys(FUEL_STYLES) as ParcelFuel[]).map((fuel) => {
          const checked = fuels.includes(fuel);
          if (mobile && !showMore && !checked && extraFuels.has(fuel)) return null;
          return (
            <label
              key={fuel}
              className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 font-medium transition-colors focus-within:ring-2 focus-within:ring-ring ${mobile ? "min-h-11 text-sm" : "min-h-8 text-xs"} ${
                checked
                  ? "border-positive/40 bg-positive-soft/75 text-foreground"
                  : "border-border bg-card text-foreground hover:bg-muted/50"
              }`}
            >
              <input
                type="checkbox"
                className="size-3.5 shrink-0 accent-primary"
                checked={checked}
                onChange={(event) =>
                  onFuels(
                    event.target.checked
                      ? [...fuels, fuel]
                      : fuels.filter((value) => value !== fuel),
                  )
                }
              />
              <FuelIcon fuel={fuel} className="size-3.5 shrink-0" />
              <span className={mobile ? "min-w-0 leading-tight" : "truncate"}>
                {FUEL_STYLES[fuel].label}
              </span>
            </label>
          );
        })}
      </div>
      {mobile && (
        <Button
          variant="ghost"
          type="button"
          size="sm"
          className="min-h-11 gap-1.5 px-2"
          aria-expanded={showMore}
          aria-controls={listId}
          onClick={() => setShowMore((current) => !current)}
        >
          <ChevronDown aria-hidden="true" className={`size-4 ${showMore ? "rotate-180" : ""}`} />
          {showMore ? "Fewer fuel options" : "More fuel options"}
        </Button>
      )}
      {(!mobile || showMore || fuels.includes("unknown")) && (
        <p className="text-[11px] text-muted-foreground">
          Unknown includes properties awaiting a check.
        </p>
      )}
    </fieldset>
  );
}
