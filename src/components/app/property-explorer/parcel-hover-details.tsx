import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FUEL_STYLES, parcelFuelLabel, type ParcelFuel } from "@/lib/parcel-fuel";
import { mapLabel } from "@/lib/parcel-map-view";
import {
  PARCEL_ESTIMATE_STYLES,
  type ParcelEstimateState,
  type ParcelProperties,
} from "@/lib/parcels";

export type ParcelHoverTarget = { key: string; footprint: string; objectId: number };
export type ParcelPreview = ParcelHoverTarget & {
  property?: ParcelProperties | undefined;
  detailsPending?: boolean;
  detailsUnavailable?: boolean;
  fuelPending?: boolean;
  fuelUnavailable?: boolean;
  fuel?: ParcelFuel | undefined;
  heatingType?: string | undefined;
  crmError?: boolean;
  records?:
    | { id: string; unit: string | null; placement: string; status: string; assignee: string }[]
    | undefined;
  extraRecords?: number;
};

export function ParcelHoverDetails({
  parcel,
  crm,
  estimate,
  parcelFuel,
}: {
  parcel: ParcelProperties;
  crm: ParcelPreview | undefined;
  estimate: ParcelEstimateState | undefined;
  parcelFuel: ParcelFuel | undefined;
}) {
  const preview =
    crm && crm.key === parcel.key && crm.footprint === parcel.footprint ? crm : undefined;
  const facts = preview?.property ?? parcel;
  const fuel = preview ? preview.fuel : parcelFuel;
  const loadingFacts = Boolean(parcel.key && (!preview || preview.detailsPending));
  const loadingFuel = Boolean(parcel.key && preview?.fuelPending && !fuel);
  const area = facts?.residentialArea || facts?.buildingArea;
  const details = [
    ["Built", facts.yearBuilt && facts.yearBuilt > 0 ? String(facts.yearBuilt) : ""],
    ["Units", facts.units && facts.units > 0 ? facts.units.toLocaleString() : ""],
    ["Property type", facts.useDescription || mapLabel(facts.category.toUpperCase())],
    [
      facts.residentialArea ? "Living area" : "Building area",
      area && area > 0 ? `${area.toLocaleString()} sq ft` : "",
    ],
    ["Heating type", preview?.heatingType || ""],
  ].filter(([, value]) => value);
  return (
    <>
      <div className="space-y-2.5 px-3 py-2.5">
        <div className="space-y-0.5">
          <p className="break-words text-sm font-semibold leading-snug">
            {facts.address
              ? mapLabel(facts.address)
              : loadingFacts
                ? "Loading property address…"
                : "Property address unavailable"}
          </p>
          {facts.town && (
            <p className="text-muted-foreground">
              {mapLabel(facts.town)}, MA {facts.zip}
            </p>
          )}
        </div>
        {(fuel || (preview && !loadingFuel)) && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 font-medium">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: FUEL_STYLES[fuel ?? "unknown"].color }}
            />
            {parcelFuelLabel(fuel, { unavailable: preview?.fuelUnavailable })}
          </span>
        )}
        {details.length > 0 && (
          <dl className="space-y-1">
            {details.map(([label, value]) => (
              <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2" key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-words font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {facts.owner && (
          <div className="space-y-0.5 border-t pt-2">
            <p className="text-muted-foreground">Owner of record</p>
            <p className="break-words font-medium">{mapLabel(facts.owner)}</p>
          </div>
        )}
        {(loadingFacts || loadingFuel) && (
          <p className="flex items-center gap-2 rounded-md bg-muted px-2 py-1.5 text-muted-foreground">
            <LoadingSpinner className="size-3 shrink-0 motion-reduce:animate-none" />
            {loadingFacts ? "Loading property details…" : "Checking heating fuel…"}
          </p>
        )}
        {preview?.detailsUnavailable && (
          <p className="text-muted-foreground">Additional property details are unavailable.</p>
        )}
      </div>
      <div className="space-y-1.5 border-t px-3 py-2">
        <p className="font-semibold">CRM status</p>
        {preview?.crmError ? (
          <p className="text-muted-foreground">CRM status is unavailable.</p>
        ) : !parcel.key ? (
          <p className="text-muted-foreground">CRM match unavailable.</p>
        ) : !preview?.records ? (
          <p className="text-muted-foreground">Checking linked records…</p>
        ) : !preview.records.length ? (
          <p className="text-muted-foreground">No linked records you can view.</p>
        ) : (
          preview.records.map((record) => (
            <div className="space-y-0.5" key={record.id}>
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="font-medium">
                  {record.placement}
                  {record.unit ? ` · Unit ${record.unit}` : ""}
                </span>
                {record.status && (
                  <span className="rounded-full border bg-muted px-1.5 py-px capitalize">
                    {record.status}
                  </span>
                )}
              </p>
              <p className="truncate text-muted-foreground">
                {record.assignee === "Unassigned" ? "Unassigned" : `Assigned to ${record.assignee}`}
              </p>
            </div>
          ))
        )}
        {Boolean(preview?.extraRecords) && (
          <p className="text-muted-foreground">+{preview?.extraRecords} more linked records</p>
        )}
        {estimate && <p className="font-medium">{PARCEL_ESTIMATE_STYLES[estimate].label}</p>}
      </div>
      <p className="border-t px-3 py-1.5 text-muted-foreground">Click to open property details</p>
    </>
  );
}
