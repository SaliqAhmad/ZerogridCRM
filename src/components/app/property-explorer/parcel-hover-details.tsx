import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FUEL_STYLES, parcelFuelLabel, type ParcelFuel } from "@/lib/parcel-fuel";
import { mapLabel } from "@/lib/parcel-map-view";
import {
  PARCEL_ESTIMATE_STYLES,
  type ParcelEstimateState,
  type ParcelProperties,
} from "@/lib/parcels";

export type ParcelHoverTarget = { key: string; footprint: string; objectId: number };
export type ParcelHoverLocation = { coordinates: [number, number]; footprint?: string };
export type ParcelPreview = ParcelHoverTarget & {
  property?: ParcelProperties | undefined;
  detailsPending?: boolean;
  fuel?: ParcelFuel | undefined;
  heatingType?: string | undefined;
  crmError?: boolean;
  records?:
    | { id: string; unit: string | null; placement: string; status: string; assignee: string }[]
    | undefined;
  extraRecords?: number;
};

export function ParcelHoverCard({
  point: [x, y],
  size,
  maxWidth = 272,
  children,
}: {
  point: [number, number];
  size: { width: number; height: number };
  maxWidth?: number;
  children: ReactNode;
}) {
  const node = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(200);
  useLayoutEffect(() => {
    const element = node.current;
    if (!element) return;
    const measure = () => setHeight(element.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const width = Math.min(maxWidth, Math.max(0, size.width - 16));
  return (
    <div
      ref={node}
      className="pointer-events-none absolute z-20 overflow-hidden rounded-xl border bg-card text-xs text-card-foreground shadow-lg"
      style={{
        width,
        maxHeight: Math.max(0, size.height - 16),
        left: Math.max(8, x + 12 + width <= size.width - 8 ? x + 12 : x - width - 12),
        top: Math.max(8, Math.min(y + 12, size.height - height - 8)),
      }}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}

export function ParcelHoverDetails({
  parcel,
  crm,
  estimate,
  parcelFuel,
}: {
  parcel: ParcelProperties;
  crm: ParcelPreview | undefined;
  estimate: ParcelEstimateState | undefined;
  parcelFuel?: ParcelFuel | undefined;
}) {
  const preview =
    crm && crm.key === parcel.key && crm.objectId === parcel.objectId && crm.footprint === parcel.footprint
      ? crm
      : undefined;
  const facts = preview?.property ?? parcel;
  const fuel = preview?.fuel ?? parcelFuel ?? facts.savedAssessment?.fuel;
  const heatingType = preview?.heatingType || facts.savedAssessment?.heatingType;
  const loadingFacts = Boolean(parcel.key && (!preview || preview.detailsPending));
  const details = [
    facts.useDescription || mapLabel(facts.category.toUpperCase()),
    facts.residentialArea && facts.residentialArea > 0
      ? `${facts.residentialArea.toLocaleString()} sq ft living area`
      : null,
    facts.yearBuilt && facts.yearBuilt > 0 ? `Built ${facts.yearBuilt}` : null,
    facts.units && facts.units > 1 ? `${facts.units} units` : null,
  ].filter(Boolean);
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
        {details.length > 0 && (
          <p className="text-muted-foreground">{details.join(" · ")}</p>
        )}
        {fuel && fuel !== "unknown" && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 font-medium">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: FUEL_STYLES[fuel].color }}
            />
            {parcelFuelLabel(fuel)}
            {heatingType ? ` · ${heatingType}` : ""}
          </span>
        )}
      </div>
      <div className="space-y-1.5 border-t px-3 py-2">
        {preview?.crmError ? (
          <p className="text-muted-foreground">CRM status is unavailable.</p>
        ) : !parcel.key ? (
          <p className="text-muted-foreground">CRM match unavailable</p>
        ) : !preview?.records ? (
          <p className="text-muted-foreground">Checking assignment…</p>
        ) : !preview.records.length ? (
          <p className="text-muted-foreground">No visible CRM assignment</p>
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
              <p className="break-words font-medium">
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
