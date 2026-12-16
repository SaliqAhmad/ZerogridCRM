import { ArrowUpRight, House } from "lucide-react";
import type { HouseholdMarker } from "@/lib/household-sales";
import { StatusLabel } from "./status-marker";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { parcelFuelLabel, type ParcelFuel } from "@/lib/parcel-fuel";
import { FuelIcon } from "../fuel-icon";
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
  fuel?: ParcelFuel | undefined;
  heatingType?: string | undefined;
  crmError?: boolean;
  records?:
    | {
        id: string;
        unit: string | null;
        placement: string;
        marker: HouseholdMarker | undefined;
        status: string;
        assignee: string;
      }[]
    | undefined;
  extraRecords?: number;
};

export function ParcelHoverCard({
  point: [x, y],
  size,
  maxWidth = 304,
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
    crm &&
    crm.key === parcel.key &&
    crm.objectId === parcel.objectId &&
    crm.footprint === parcel.footprint
      ? crm
      : undefined;
  const facts = preview?.property ?? parcel;
  const fuel = preview?.fuel ?? parcelFuel ?? facts.savedAssessment?.fuel;
  const heatingType = preview?.heatingType || facts.savedAssessment?.heatingType;
  const details = [
    facts.residentialArea && facts.residentialArea > 0
      ? `${facts.residentialArea.toLocaleString()} sq ft living area`
      : null,
    facts.yearBuilt && facts.yearBuilt > 0 ? `Built ${facts.yearBuilt}` : null,
    facts.units && facts.units > 1 ? `${facts.units} units` : null,
  ].filter(Boolean);
  return (
    <div className="[overflow-wrap:anywhere]">
      <div className="flex items-center gap-2.5 px-3.5 py-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-primary">
          <House className="size-4" />
        </span>
        <div>
          <p className="text-[15px] font-semibold leading-tight">
            {facts.address ? mapLabel(facts.address) : "Property address unavailable"}
          </p>
          {facts.town && (
            <p className="mt-0.5 text-muted-foreground">
              {mapLabel(facts.town)}, MA {facts.zip}
            </p>
          )}
        </div>
      </div>
      <div className="mx-2.5 space-y-1.5 rounded-lg bg-background px-2.5 py-2">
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
            <div className="space-y-1 border-t pt-2 first:border-0 first:pt-0" key={record.id}>
              <p className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1">
                {record.marker ? <StatusLabel status={record.marker} /> : record.status}
                <span className="text-[11px] text-muted-foreground">
                  {[record.placement, record.unit && `Unit ${record.unit}`]
                    .filter(Boolean)
                    .join(" \u00b7 ")}
                </span>
              </p>
              <p className="flex items-baseline justify-between gap-2">
                <span className="shrink-0 text-muted-foreground">Sales owner</span>
                <span className="text-right font-medium">{record.assignee}</span>
              </p>
            </div>
          ))
        )}
        {Boolean(preview?.extraRecords) && (
          <p className="text-muted-foreground">+{preview?.extraRecords} more linked records</p>
        )}
        {estimate && <p className="font-medium">{PARCEL_ESTIMATE_STYLES[estimate].label}</p>}
      </div>
      <div className="space-y-2 px-3.5 py-3">
        {preview?.records?.length && facts.owner ? (
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Property owner</p>
            <p className="font-medium leading-snug">{facts.owner}</p>
          </div>
        ) : null}
        <div>
          <p className="font-medium">
            {facts.useDescription || mapLabel(facts.category.toUpperCase())}
          </p>
          {details.length > 0 && (
            <p className="mt-0.5 text-muted-foreground">{details.join(" · ")}</p>
          )}
        </div>
        {fuel && fuel !== "unknown" && (
          <p className="flex items-center gap-1.5">
            <FuelIcon fuel={fuel} className="size-3.5 shrink-0" />
            <span>
              {parcelFuelLabel(fuel)}
              {heatingType ? ` · ${heatingType}` : ""}
            </span>
          </p>
        )}
      </div>
      <p className="flex items-center justify-between border-t px-3.5 py-2 font-medium text-primary">
        Click for property details <ArrowUpRight className="size-3.5" />
      </p>
    </div>
  );
}
