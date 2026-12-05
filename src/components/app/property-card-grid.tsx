import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  Blend,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Cylinder,
  Droplet,
  Factory,
  Flame,
  House,
  HousePlus,
  Leaf,
  ListChecks,
  MapPin,
  Store,
  Trees,
  UserRound,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { getPropertyCardParcel, getPropertyCards } from "@/lib/parcels.functions";
import { FUEL_STYLES, isUnbuiltParcel, parcelFuelLabel, type ParcelFuel } from "@/lib/parcel-fuel";
import { countLabel } from "@/lib/count-label";
import { mapLabel } from "@/lib/parcel-map-view";
import { estimateHouseholdDefaults, householdAssignmentEligibility } from "@/lib/properties/household";
import { AssignHouseholds, type AssignmentSelection } from "./household-sales";
import type { ParcelFeature, PropertyCard, PropertyCardPage } from "@/lib/parcels";
import {
  applyPropertyCardFuel,
  propertyCardFuelObservations,
  syncPropertyCardFuel,
  syncTownMapFuel,
} from "@/lib/property-card-fuel-cache";

const assignmentLimit = 100;

function cardSelection(card: PropertyCard): AssignmentSelection | null {
  const { objectId, key, address, category, useDescription } = card.properties;
  const units = card.feature?.properties.units ?? null;
  const eligibility = householdAssignmentEligibility({
    category, useDescription, units, residentialArea: card.feature?.properties.residentialArea ?? null,
  });
  if (!key || !eligibility) return null;
  const { unit, householdType } = estimateHouseholdDefaults({
    address,
    useDescription,
    units,
    useCode: card.feature?.properties.useCode ?? "",
  });
  return {
    objectId,
    key,
    address: mapLabel(address),
    unit,
    requiresUnit: eligibility === "unit" || householdType === "unit",
  };
}

function propertyType({ useDescription, category }: PropertyCard["properties"]) {
  if (isUnbuiltParcel(useDescription)) return { Icon: Trees, label: "Land parcel" };
  if (/\b(?:two|2)[ -]*famil|duplex/i.test(useDescription))
    return { Icon: HousePlus, label: "Two-family home" };
  if (/\b(?:single|one|1)[ -]*famil/i.test(useDescription))
    return { Icon: House, label: "Single-family home" };
  if (/\bcondo/i.test(useDescription)) return { Icon: Building2, label: "Condominium" };
  if (/town[ -]*house/i.test(useDescription)) return { Icon: HousePlus, label: "Townhouse" };
  if (/apartment|(?:multi|three|[3-9])[ -]*famil/i.test(useDescription))
    return { Icon: Building2, label: mapLabel(useDescription) };
  if (/vacant|open space|forest|agricultur/i.test(useDescription))
    return { Icon: Leaf, label: mapLabel(useDescription) };
  const Icon = { residential: House, commercial: Store, industrial: Factory, other: MapPin }[
    category
  ];
  return {
    Icon,
    label: mapLabel(useDescription || (category === "other" ? "Property" : category.toUpperCase())),
  };
}

const fuelIcons = {
  gas: Flame,
  oil: Droplet,
  electricity: Zap,
  propane: Cylinder,
  other: Flame,
  mixed: Blend,
  unknown: CircleHelp,
} satisfies Record<ParcelFuel, typeof Flame>;

export function PropertyCardGrid({
  orgId,
  townId,
  townName,
  text,
  hidden,
  canAssign,
  onOpen,
}: {
  orgId: string;
  townId: number;
  townName: string;
  text: string;
  hidden: boolean;
  canAssign: boolean;
  onOpen: (feature: ParcelFeature) => void;
}) {
  const fetchCards = useServerFn(getPropertyCards);
  const fetchParcel = useServerFn(getPropertyCardParcel);
  const client = useQueryClient();
  const cardId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const lastCard = useRef<HTMLButtonElement>(null);
  const pageIndicator = useRef<HTMLSpanElement>(null);
  const scrollPosition = useRef(0);
  const [pagination, setPagination] = useState({ index: 0, offsets: [0] });
  const [opening, setOpening] = useState<number | null>(null);
  const [openError, setOpenError] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<AssignmentSelection[]>([]);
  const offset = pagination.offsets[pagination.index]!;
  const pageKey = ["property-card-page", orgId, townId, text, offset] as const;
  const cards = useQuery({
    queryKey: pageKey,
    queryFn: async ({ signal }) => {
      const page = await fetchCards({ data: { orgId, townId, text, offset }, signal });
      const cached = propertyCardFuelObservations(client.getQueryData<PropertyCardPage>(pageKey));
      return cached.length
        ? applyPropertyCardFuel(page, new Map(cached.map((row) => [row.parcel_key, row])))
        : page;
    },
    enabled: !hidden,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
    retryDelay: 600,
  });
  const features = cards.data?.cards ?? [];
  const selectedKeys = new Set(selection.map((item) => item.key));
  const pageSelections = selecting ? features.flatMap((card) => cardSelection(card) ?? []) : [];
  const pageSelectionById = new Map(pageSelections.map((item) => [item.objectId, item]));
  const pageKeys = new Set(pageSelections.map((item) => item.key));
  const pageSelected = pageKeys.size > 0 && [...pageKeys].every((key) => selectedKeys.has(key));
  const limitReached = selection.length >= assignmentLimit;
  const selectOnPage = () => {
    if (pageSelected) {
      setSelection((items) => items.filter((item) => !pageKeys.has(item.key)));
      return;
    }
    setSelection((items) => {
      const selected = new Set(items.map((item) => item.key));
      const additions = new Map(
        pageSelections.filter((item) => !selected.has(item.key)).map((item) => [item.key, item]),
      );
      return [...items, ...[...additions.values()].slice(0, assignmentLimit - items.length)];
    });
  };
  const toggleSelection = (item: AssignmentSelection) => {
    setSelection((items) => {
      if (items.some(({ key }) => key === item.key))
        return items.filter(({ key }) => key !== item.key);
      return items.length < assignmentLimit ? [...items, item] : items;
    });
  };
  useEffect(() => {
    const observations = propertyCardFuelObservations(cards.data);
    syncPropertyCardFuel(client, orgId, observations);
    syncTownMapFuel(client, orgId, townId, observations);
  }, [cards.data, client, orgId, townId]);
  const nextOffset = cards.data?.next;
  const changePage = (direction: -1 | 1) => {
    if (direction === 1 && (nextOffset == null || nextOffset <= offset)) return;
    if (direction === -1 && pagination.index === 0) return;
    scrollPosition.current = 0;
    lastCard.current = null;
    setOpenError("");
    if (scroller.current) scroller.current.scrollTop = 0;
    pageIndicator.current?.focus({ preventScroll: true });
    setPagination(({ index, offsets }) => ({
      index: index + direction,
      offsets: direction === 1 ? [...offsets.slice(0, index + 1), nextOffset!] : offsets,
    }));
  };

  const openCard = async (card: PropertyCard, button: HTMLButtonElement) => {
    if (opening !== null) return;
    setOpenError("");
    lastCard.current = button;
    scrollPosition.current = scroller.current?.scrollTop ?? 0;
    if (card.feature) {
      onOpen(card.feature);
      return;
    }
    if (!card.snapshot) return;
    setOpening(card.properties.objectId);
    try {
      const feature = await fetchParcel({
        data: { orgId, townId, objectId: card.properties.objectId, ...card.snapshot },
      });
      if (button.isConnected && feature.properties.key === card.properties.key) {
        const prepared = feature.properties.savedAssessment;
        onOpen(
          prepared
            ? {
                ...feature,
                properties: {
                  ...feature.properties,
                  owner: card.properties.owner ?? "",
                  savedAssessment: {
                    ...(prepared.massGis ? { massGis: prepared.massGis } : {}),
                    ...(prepared.municipal ? { municipal: prepared.municipal } : {}),
                    ...(card.fuel ? { fuel: card.fuel } : {}),
                    ...(card.heatingType !== undefined ? { heatingType: card.heatingType } : {}),
                  },
                },
              }
            : feature,
        );
      } else if (button.isConnected) {
        setOpenError("This assessment changed. Refresh the property list and try again.");
      }
    } catch {
      setOpenError("Could not open this parcel. Select the property again to retry.");
    } finally {
      setOpening(null);
    }
  };

  useLayoutEffect(() => {
    if (!hidden && scroller.current) {
      scroller.current.scrollTop = scrollPosition.current;
      lastCard.current?.focus({ preventScroll: true });
    }
  }, [hidden]);

  return (
    <div ref={scroller} hidden={hidden} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-7xl space-y-3 px-3 pb-5 sm:px-5">
        <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted py-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight sm:text-xl">
              {townName ? `Residential properties in ${townName}` : "Residential properties"}
            </h2>
            <p role="status" className="text-xs tabular-nums text-muted-foreground">
              {cards.isPending
                ? `Loading page ${pagination.index + 1}…`
                : features.length > 0
                  ? `${features.length.toLocaleString()} ${countLabel(features.length, "property", "properties")} on this page`
                  : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canAssign && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                aria-pressed={selecting}
                disabled={opening !== null}
                onClick={() => setSelecting(!selecting)}
              >
                <ListChecks aria-hidden="true" />
                {selecting ? "Done selecting" : "Select households"}
              </Button>
            )}
            <nav aria-label="Property pages" className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11"
                aria-label="Previous page"
                disabled={pagination.index === 0 || opening !== null}
                onClick={() => changePage(-1)}
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <span
                ref={pageIndicator}
                tabIndex={-1}
                aria-current="page"
                className="min-w-16 px-1 text-center text-sm font-medium tabular-nums"
              >
                Page {pagination.index + 1}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11"
                aria-label="Next page"
                disabled={
                  nextOffset == null || nextOffset <= offset || cards.isFetching || opening !== null
                }
                onClick={() => changePage(1)}
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </nav>
          </div>
          {canAssign && (selecting || selection.length > 0) && (
            <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-border bg-card px-3 py-2">
              <div role="status">
                <p className="text-sm font-semibold tabular-nums">{selection.length} selected</p>
                <p className="text-xs text-muted-foreground">
                  {limitReached
                    ? "100-household limit reached."
                    : selecting && !selection.length
                      ? "Tap a card to select it."
                      : "Selections carry across pages."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {selecting && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    disabled={!pageSelections.length || (limitReached && !pageSelected)}
                    onClick={selectOnPage}
                  >
                    {pageSelected ? "Deselect this page" : "Select this page"}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-11"
                  disabled={!selection.length}
                  onClick={() => setSelection([])}
                >
                  Clear selection
                </Button>
                <AssignHouseholds
                  reviewSelection={selection}
                  primary
                  label="Assign owners"
                  onDone={() => {
                    setSelection([]);
                    setSelecting(false);
                  }}
                />
              </div>
            </div>
          )}
        </div>
        {cards.isPending ? (
          <div aria-hidden="true" className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-36 rounded-2xl" />
            ))}
          </div>
        ) : (
          <>
            {openError && (
              <p role="alert" className="rounded-lg border bg-card p-3 text-sm">
                {openError}
              </p>
            )}
            {cards.isError && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
                <p role="alert" className="text-sm">
                  Could not load page {pagination.index + 1}.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={cards.isFetching}
                  onClick={() => void cards.refetch({ cancelRefetch: false })}
                >
                  {cards.isFetching && <LoadingSpinner />}
                  {cards.isFetching ? "Retrying…" : "Retry"}
                </Button>
              </div>
            )}
            {!cards.isError && features.length === 0 && (
              <p role="status" className="text-sm text-muted-foreground">
                {nextOffset != null
                  ? "No mappable properties on this page. Continue to the next page."
                  : "No residential properties match this search."}
              </p>
            )}
            <ul aria-label="Properties" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => {
                const { objectId, address, useDescription, owner } = feature.properties;
                const fuel = feature.fuel ?? "unknown";
                const isLand = isUnbuiltParcel(useDescription);
                const fuelUnavailable = cards.data?.fuelUnavailable || feature.heatingUnavailable;
                const fuelLabel = parcelFuelLabel(fuel, {
                  unavailable: fuelUnavailable,
                });
                const { Icon: TypeIcon, label: type } = propertyType(feature.properties);
                const FuelIcon = fuelIcons[fuel];
                const selectionMode = canAssign && selecting;
                const selectable = selectionMode ? pageSelectionById.get(objectId) : undefined;
                const checked = Boolean(
                  feature.properties.key && selectedKeys.has(feature.properties.key),
                );
                const disabled = !selectable || (limitReached && !checked);
                const description = `${cardId}-${objectId}-type ${cardId}-${objectId}`;
                const cardClass = `group relative flex h-full w-full min-w-0 flex-col gap-3 rounded-2xl border p-3.5 text-left transition-[background-color,border-color,box-shadow] sm:p-4 ${checked ? "border-primary bg-primary/5 ring-1 ring-inset ring-primary/45" : "border-border bg-card"}`;
                const content = (
                  <>
                    <span className="flex w-full min-w-0 items-start gap-3">
                      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/15 text-foreground">
                        <TypeIcon className="size-5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 space-y-0.5">
                        <span className="block break-words text-base font-semibold leading-snug">
                          {mapLabel(address)}
                        </span>
                        <span
                          id={`${cardId}-${objectId}-type`}
                          className="block break-words text-xs font-medium leading-snug text-muted-foreground"
                        >
                          {type}
                        </span>
                      </span>
                      {!selectionMode && (
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground group-hover:bg-muted group-hover:text-foreground">
                          {opening === objectId ? (
                            <LoadingSpinner />
                          ) : (
                            <ArrowUpRight className="size-4" aria-hidden="true" />
                          )}
                        </span>
                      )}
                      {selectionMode && selectable && (
                        <span
                          aria-hidden="true"
                          className="grid size-8 shrink-0 place-items-center"
                        >
                          <span
                            className={`grid size-5 place-items-center rounded border ${checked ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/60 bg-card"}`}
                          >
                            {checked && <Check className="size-3.5" />}
                          </span>
                        </span>
                      )}
                    </span>
                    <span
                      id={`${cardId}-${objectId}`}
                      className="grid w-full grid-cols-2 gap-3 border-t border-border pt-3 text-xs"
                    >
                      <span className="min-w-0 space-y-1">
                        <span className="flex items-center gap-1.5 text-muted-foreground">
                          <UserRound className="size-3.5 shrink-0" aria-hidden="true" />
                          Owner of record
                        </span>
                        <span className="block break-words font-medium leading-snug">
                          {owner?.trim() ||
                            (feature.ownerUnavailable
                              ? "Unavailable"
                              : feature.ownerVerified
                                ? "Not recorded"
                                : "Not verified")}
                        </span>
                      </span>
                      <span className="min-w-0 space-y-1 border-l border-border pl-3">
                        <span className="block text-muted-foreground">Heating system</span>
                        <span className="block break-words font-medium leading-snug">
                          {feature.heatingType ||
                            (isLand
                              ? "Not applicable"
                              : feature.heatingUnavailable
                                ? "Unavailable"
                                : feature.heatingCheckedAt
                                  ? "Not recorded"
                                  : "Not verified")}
                        </span>
                        {(!isLand || fuel !== "unknown") && (
                          <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-medium">
                            <FuelIcon
                              className="size-3.5 shrink-0"
                              aria-hidden="true"
                              style={
                                fuel !== "unknown" ? { color: FUEL_STYLES[fuel].color } : undefined
                              }
                            />
                            <span className="min-w-0 break-words">{fuelLabel}</span>
                          </span>
                        )}
                      </span>
                    </span>
                  </>
                );
                return (
                  <li key={objectId} className="min-w-0">
                    {selectionMode ? (
                      <label
                        className={`${cardClass} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring ${disabled ? "cursor-not-allowed" : "cursor-pointer hover:border-primary/65 hover:shadow-sm"}`}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          aria-label={`Select ${mapLabel(address)}`}
                          aria-describedby={description}
                          checked={checked}
                          disabled={disabled}
                          onChange={() => selectable && toggleSelection(selectable)}
                        />
                        {content}
                        {!selectable && (
                          <span className="text-xs text-muted-foreground">
                            Unavailable for selection
                          </span>
                        )}
                      </label>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Show ${mapLabel(address)} on map`}
                        aria-describedby={description}
                        aria-busy={opening === objectId}
                        className={`${cardClass} hover:border-primary/65 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-ring`}
                        onClick={(event) => void openCard(feature, event.currentTarget)}
                      >
                        {content}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
