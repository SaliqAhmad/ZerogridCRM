import { ContextualHelp } from "@/components/app/contextual-help";
import { useId, useState } from "react";
import { Flame, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FUEL_STYLES, type ParcelFuel } from "@/lib/parcel-fuel";
import { PARCEL_CATEGORIES, type ParcelCategory } from "@/lib/parcels";
import type { ParcelCrmStage } from "@/lib/parcel-crm-filter";

export function ExplorerPropertyFilters({
  category,
  onCategory,
  owner,
  onOwner,
  stage,
  onStage,
  management,
  canViewLeads,
  owners,
}: {
  category: ParcelCategory;
  onCategory: (value: ParcelCategory) => void;
  owner: string;
  onOwner: (value: string) => void;
  stage: ParcelCrmStage;
  onStage: (value: ParcelCrmStage) => void;
  management: boolean;
  canViewLeads: boolean;
  owners: { id: string; name: string }[];
}) {
  const count =
    Number(category !== "all") + Number(management && owner !== "all") + Number(stage !== "all");
  const [open, setOpen] = useState(false);
  const filterId = useId();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className="relative min-h-11"
          aria-label={count ? `Filters (${count})` : "Filters"}
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" /> Filters
          {count > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 grid min-h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none text-primary-foreground"
            >
              {count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-96 max-w-[calc(100vw-1rem)] space-y-3"
        aria-label="Property filters"
      >
        <div className="flex items-center gap-1">
          <p className="mr-auto text-sm font-semibold">Property filters</p>
          <Button
            size="sm"
            variant="ghost"
            disabled={!count}
            onClick={() => {
              onCategory("all");
              if (management && owner !== "all") onOwner("all");
              onStage("all");
            }}
          >
            Reset filters
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Close filters"
            onClick={() => setOpen(false)}
          >
            <X className="size-4" />
          </Button>
        </div>
        <div>
          <label htmlFor={`${filterId}-type`} className="block text-sm font-medium">
            Property type
          </label>
          <select
            id={`${filterId}-type`}
            value={category}
            onChange={(event) => onCategory(event.target.value as ParcelCategory)}
            className="field mt-1 min-h-11 capitalize"
          >
            {PARCEL_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {value === "all" ? "All property types" : value}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
          <legend className="px-1 text-sm font-medium">CRM records</legend>
          {management ? (
            <div className="min-w-0">
              <label htmlFor={`${filterId}-owner`} className="block text-sm font-medium">
                Sales owner
              </label>
              <select
                id={`${filterId}-owner`}
                className="field mt-1 min-h-11"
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
          ) : (
            <p className="self-center text-sm text-muted-foreground">Showing your assignments</p>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <label htmlFor={`${filterId}-stage`} className="text-sm font-medium">
                CRM stage
              </label>
              <ContextualHelp
                label="CRM stage"
                description="Pre-Leads are still being reviewed or contacted. Leads are already in the sales pipeline."
              />
            </div>
            <select
              id={`${filterId}-stage`}
              className="field mt-1 min-h-11"
              value={stage}
              onChange={(event) => onStage(event.target.value as ParcelCrmStage)}
            >
              <option value="all">All stages</option>
              <option value="prelead">Pre-Leads</option>
              {canViewLeads && <option value="lead">Leads</option>}
            </select>
          </div>
        </fieldset>
      </PopoverContent>
    </Popover>
  );
}

export function ExplorerFuelFilters({
  fuels,
  onFuels,
}: {
  fuels: ParcelFuel[];
  onFuels: (value: ParcelFuel[]) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant={fuels.length ? "secondary" : "outline"}
          className="min-h-11"
          aria-label={fuels.length ? `Heating fuel (${fuels.length} selected)` : "Heating fuel"}
        >
          <Flame className="size-4" aria-hidden="true" />
          Heating fuel
          {fuels.length > 0 && (
            <span
              className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground"
              aria-hidden="true"
            >
              {fuels.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 max-w-[calc(100vw-1rem)]"
        aria-label="Heating fuel filter"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Heating fuel</p>
          <Button size="sm" variant="ghost" disabled={!fuels.length} onClick={() => onFuels([])}>
            Clear fuel
          </Button>
        </div>
        <div className="mt-1 grid grid-cols-2 gap-x-2">
          {(Object.keys(FUEL_STYLES) as ParcelFuel[]).map((fuel) => (
            <label
              key={fuel}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-1 text-sm hover:bg-muted focus-within:ring-2 focus-within:ring-ring"
            >
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-primary"
                checked={fuels.includes(fuel)}
                onChange={(event) =>
                  onFuels(
                    event.target.checked
                      ? [...fuels, fuel]
                      : fuels.filter((value) => value !== fuel),
                  )
                }
              />
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: FUEL_STYLES[fuel].color }}
                aria-hidden="true"
              />
              {FUEL_STYLES[fuel].label}
            </label>
          ))}
        </div>
        <p className="my-2 text-xs text-muted-foreground">
          From matched assessor records. Unknown includes properties awaiting a check.
        </p>
      </PopoverContent>
    </Popover>
  );
}
