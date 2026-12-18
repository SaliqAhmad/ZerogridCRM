import {
  PropertyHeader,
  PropertySection,
  PropertyDetailCell,
  drawerBody,
  propertyDrawer,
} from "./property-drawer";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight, MapPinned, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import {
  getPropertyCards,
  getPropertyCardParcel,
  getPropertyCardTowns,
} from "@/lib/parcels.functions";
import { PROPERTY_CARD_PAGE_SIZE, type PropertyCard, type ParcelFeature } from "@/lib/parcels";
import { PARCEL_PILOT_TOWNS } from "@/lib/parcel-town-snapshot";
import { useWorkspace } from "./workspace";
import { AssignExplorerHousehold } from "./household-sales";
import { SinglePropertyMap } from "./single-property-map";
import { useParcelOwners } from "./use-parcel-owners";
import { useParcelAssessor } from "./use-parcel-assessor";
import { ParcelAssessorDetails } from "./parcel-assessor";

const fallbackTowns = Object.entries(PARCEL_PILOT_TOWNS).map(([id, name]) => ({
  id: Number(id),
  name,
}));

export default function DiscoverProperties() {
  const { activeOrg, session } = useWorkspace();
  const orgId = activeOrg.org_id;
  const directory = useServerFn(getPropertyCardTowns);
  const read = useServerFn(getPropertyCards);
  const towns = useQuery({
    queryKey: ["property-card-towns", orgId],
    queryFn: ({ signal }) => directory({ data: { orgId }, signal }),
    staleTime: 86400000,
    retry: false,
  });
  const [townId, setTownId] = useState(0);
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<PropertyCard | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (text === search.trim()) return;
    const timer = setTimeout(() => setText(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search, text]);
  const settled = text === search.trim();
  const results = useQuery({
    queryKey: ["discovery", orgId, session.userId, townId, text, offset],
    queryFn: ({ signal }) =>
      read({ data: { orgId, townId, text, offset, summaryOnly: true }, signal }),
    enabled: townId > 0 && settled,
    staleTime: 300000,
    retry: false,
  });
  const options = towns.data ?? fallbackTowns;
  const town = options.find((t) => t.id === townId)?.name;
  const page = results.data;
  const changePage = (next: number) => {
    setOffset(next);
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  };
  return (
    <section
      className="mx-auto max-w-7xl space-y-4 p-4 pb-20 md:p-5"
      aria-label="Discover properties"
    >
      <div className="grid gap-3 sm:grid-cols-[minmax(12rem,1fr)_2fr]">
        <label className="grid gap-1.5 text-xs font-medium">
          Massachusetts town
          <select
            className="h-11 w-full rounded-lg border bg-card px-3 text-base sm:text-sm"
            value={townId}
            onChange={(e) => {
              setTownId(Number(e.target.value));
              setOffset(0);
              setSearch("");
              setText("");
            }}
          >
            <option value={0}>Choose a town</option>
            {options.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-xs font-medium">
          Street or address
          <span className="relative">
            <Search aria-hidden className="absolute left-3 top-3.5 size-4 text-muted-foreground" />
            <Input
              type="search"
              className="h-11 bg-card pl-9 text-base sm:text-sm"
              disabled={!townId}
              placeholder="Search within this town"
              maxLength={160}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
                if (!e.target.value.trim()) setText("");
              }}
            />
          </span>
        </label>
      </div>
      {towns.isError && (
        <p role="alert" className="text-sm">
          Only a few towns are available.{" "}
          <Button variant="link" onClick={() => void towns.refetch()}>
            Retry town list
          </Button>
        </p>
      )}
      {!townId ? (
        <div className="rounded-xl border border-dashed bg-card px-4 py-12 text-center">
          <MapPinned aria-hidden className="mx-auto mb-3 size-7 text-muted-foreground" />
          <h2 className="font-semibold">Choose a town to start</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Browse residential properties, then open an address to review or assign it.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <h2
            ref={heading}
            tabIndex={-1}
            className="scroll-mt-44 border-b px-4 py-3 font-semibold focus:outline-none"
            aria-live="polite"
          >
            {town}{" "}
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {settled && page?.cards.length
                ? `Properties ${offset + 1}–${offset + page.cards.length}`
                : ""}
            </span>
          </h2>
          {!settled || results.isPending ? (
            <p className="p-5 text-sm" role="status">
              Loading properties…
            </p>
          ) : results.isError ? (
            <div role="alert" className="p-5 text-sm">
              The saved property list is unavailable for this town.{" "}
              <Button variant="link" onClick={() => void results.refetch()}>
                Retry
              </Button>
            </div>
          ) : !page?.cards.length ? (
            <p role="status" className="p-5 text-sm">
              No matching residential properties. Try a different street or town.
            </p>
          ) : (
            <>
              <table className="w-full table-fixed text-left text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Property address</th>
                    <th className="hidden w-2/5 px-4 py-2 font-medium sm:table-cell">
                      Property type
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {page.cards.map((card) => {
                    const p = card.properties;
                    return (
                      <tr key={p.objectId} className="hover:bg-muted/40">
                        <td>
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            className="flex min-h-12 w-full items-center justify-between gap-2 break-words px-4 py-3 text-left font-medium focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            onClick={(e) => {
                              trigger.current = e.currentTarget;
                              setSelected(card);
                            }}
                          >
                            <span className="min-w-0">
                              {p.address}
                              <span className="mt-1 block text-xs font-normal text-muted-foreground sm:hidden">
                                {p.useDescription || "Residential"}
                              </span>
                            </span>
                            <ChevronRight className="size-4 shrink-0" aria-hidden />
                          </button>
                        </td>
                        <td className="hidden break-words px-4 text-muted-foreground sm:table-cell">
                          {p.useDescription || "Residential"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="flex items-center justify-between border-t px-3 py-2 text-xs">
                <Button
                  className="min-h-11"
                  variant="outline"
                  disabled={!offset}
                  onClick={() => changePage(Math.max(0, offset - PROPERTY_CARD_PAGE_SIZE))}
                >
                  Previous
                </Button>
                Page {1 + Math.floor(offset / PROPERTY_CARD_PAGE_SIZE)}
                <Button
                  className="min-h-11"
                  variant="outline"
                  disabled={page.next === null}
                  onClick={() => {
                    if (page.next !== null) changePage(page.next);
                  }}
                >
                  Next
                </Button>
              </div>
            </>
          )}
        </div>
      )}
      {selected && (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        >
          <SheetContent
            className={propertyDrawer}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              trigger.current?.focus({ preventScroll: true });
            }}
          >
            <PropertyHeader
              title={selected.properties.address}
              description={[
                town + ", MA",
                selected.properties.useDescription || "Residential",
              ].join(" · ")}
            />
            <div className={drawerBody}>
              <PropertyDetails card={selected} townId={townId} />
            </div>
          </SheetContent>
        </Sheet>
      )}
    </section>
  );
}

function PropertyDetails({ card, townId }: { card: PropertyCard; townId: number }) {
  const { activeOrg, session } = useWorkspace();
  const orgId = activeOrg.org_id;
  const read = useServerFn(getPropertyCardParcel);
  const { objectId, key } = card.properties;
  const owner = useParcelOwners(orgId, session.userId, key ? [key] : []);
  const details = useQuery({
    queryKey: ["discovery-property", orgId, session.userId, townId, objectId, card.snapshot, key],
    queryFn: async ({ signal }) => {
      if (!card.snapshot) throw new Error("Missing snapshot");
      const feature = await read({ data: { orgId, townId, objectId, ...card.snapshot }, signal });
      if (feature.properties.key !== key || feature.properties.objectId !== objectId)
        throw new Error("Property changed");
      return feature;
    },
    retry: false,
    staleTime: 60000,
  });
  if (details.isPending)
    return (
      <p role="status" className="py-5 text-sm">
        Loading property details…
      </p>
    );
  if (details.isError)
    return (
      <p role="alert" className="py-5 text-sm">
        Property details unavailable.{" "}
        <Button variant="link" onClick={() => void details.refetch()}>
          Retry
        </Button>
      </p>
    );
  return (
    <PropertyFacts parcel={details.data} orgId={orgId} owner={key ? owner?.[key] : undefined} />
  );
}

function PropertyFacts({
  parcel,
  orgId,
  owner,
}: {
  parcel: ParcelFeature;
  orgId: string;
  owner: string | undefined;
}) {
  const p = parcel.properties;
  const assessor = useParcelAssessor(orgId, p);
  return (
    <>
      {p.key ? (
        <AssignExplorerHousehold property={p} />
      ) : (
        <p className="text-sm">No assessment key available for assignment.</p>
      )}
      <SinglePropertyMap parcel={parcel} />
      <PropertySection id={p.propertyId}>
        {Object.entries({
          "Recorded owner": owner || p.owner,
          "Year built": p.yearBuilt,
          Units: p.units,
          "Assessed value": p.assessedValue?.toLocaleString("en-US", {
            style: "currency",
            currency: "USD",
            maximumFractionDigits: 0,
          }),
          Heating: p.savedAssessment?.heatingType,
        }).map(([label, value]) => (
          <PropertyDetailCell
            key={label}
            label={label}
            value={value === "" ? null : value}
            wide={label === "Recorded owner"}
          />
        ))}
      </PropertySection>
      <ParcelAssessorDetails orgId={orgId} parcel={p} query={assessor} />
    </>
  );
}
