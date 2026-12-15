import { ContextualHelp } from "@/components/app/contextual-help";
import { useId, useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FUEL_STYLES, type ParcelFuel } from "@/lib/parcel-fuel";
import { FuelIcon } from "./fuel-icon";
import type { ParcelCrmStage } from "@/lib/parcel-crm-filter";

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
}: {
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
  const count =
    Number(management && owner !== "all") + Number(stage !== "all") + Number(fuels.length > 0);
  const [open, setOpen] = useState(false);
  const filterId = useId();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant={count ? "secondary" : "ghost"}
          className="relative size-9 shrink-0 shadow-none"
          aria-label={count ? `Filters (${count})` : "Filters"}
          title={count ? `Filters (${count} active)` : "Filters"}
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          {count > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 grid min-h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground"
            >
              {count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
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
                onClick={() => {
                  if (management && owner !== "all") onOwner("all");
                  onStage("all");
                  onFuels([]);
                }}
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
        <fieldset className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-[11px] font-semibold text-muted-foreground">CRM records</legend>
            {!management && (
              <span className="text-[11px] text-muted-foreground">Scoped to your assignments</span>
            )}
          </div>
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
                  className="field h-8 px-2 text-xs"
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
              <div className="flex flex-1 items-center gap-1">
                <label
                  htmlFor={`${filterId}-stage`}
                  className="text-xs font-medium text-foreground"
                >
                  CRM stage
                </label>
                <ContextualHelp
                  label="CRM stage"
                  description="Pre-Leads are still being reviewed or contacted. Leads are already in the sales pipeline."
                />
              </div>
              <select
                id={`${filterId}-stage`}
                className="field h-8 px-2 text-xs"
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
        <FuelOptions fuels={fuels} onFuels={onFuels} />
      </PopoverContent>
    </Popover>
  );
}

function FuelOptions({
  fuels,
  onFuels,
}: {
  fuels: ParcelFuel[];
  onFuels: (value: ParcelFuel[]) => void;
}) {
  return (
    <fieldset className="space-y-1.5 border-t border-border/70 pt-2.5">
      <legend className="text-[11px] font-semibold text-muted-foreground">Heating fuel</legend>
      <div className="grid grid-cols-2 gap-1.5">
        {(Object.keys(FUEL_STYLES) as ParcelFuel[]).map((fuel) => {
          const checked = fuels.includes(fuel);
          return (
            <label
              key={fuel}
              className={`flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium transition-colors focus-within:ring-2 focus-within:ring-ring ${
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
              <span className="truncate">{FUEL_STYLES[fuel].label}</span>
            </label>
          );
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">
        Unknown includes properties awaiting a check.
      </p>
    </fieldset>
  );
}
