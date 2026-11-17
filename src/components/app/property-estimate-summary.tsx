import { Ruler, DoorOpen, BedDouble, CalendarDays } from "lucide-react";
import type { AssessorResult } from "@/lib/assessor";
import type { ParcelProperties } from "@/lib/parcels";
import { propertyHighlights } from "@/lib/property-highlights";

export function PropertyEstimateSummary({
  property,
  assessor,
  estimateArea,
  unit = false,
  showAssessmentId = false,
}: {
  property: ParcelProperties;
  assessor?: AssessorResult | undefined;
  estimateArea?: { value: number; source: string } | null | undefined;
  unit?: boolean;
  showAssessmentId?: boolean;
}) {
  const facts = propertyHighlights(property, assessor);
  const metrics = [
    {
      label: "Living area",
      value: facts.livingArea ? `${facts.livingArea.toLocaleString()} sq ft` : "Not reported",
      icon: Ruler,
      source: facts.livingArea ? facts.areaSource : "Source data unavailable",
    },
    {
      label: "Total rooms",
      value: facts.rooms?.toString() ?? "Not reported",
      icon: DoorOpen,
      source: "Municipal assessor",
    },
    {
      label: "Bedrooms",
      value: facts.bedrooms?.toString() ?? "Not reported",
      icon: BedDouble,
      source: "Municipal assessor",
    },
    {
      label: "Year built",
      value: property.yearBuilt?.toString() ?? "Not reported",
      icon: CalendarDays,
      source: "MassGIS",
    },
  ];
  return (
    <section
      aria-label="Property at a glance"
      className="@container rounded-xl border bg-card p-4 sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Property at a glance</h2>
        <span className="text-xs text-muted-foreground">
          {property.useDescription || property.useCode}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-3 @min-[40rem]:grid-cols-4">
        {metrics.map(({ label, value, icon: Icon, source }, index) => (
          <div
            key={label}
            className={
              index === 0
                ? "rounded-lg border border-primary/15 bg-brand-soft p-3"
                : "rounded-lg bg-muted/40 p-3"
            }
          >
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Icon className="size-4 shrink-0" />
              {label}
            </dt>
            <dd className="mt-2">
              <span className="block text-lg font-semibold tabular-nums sm:text-xl">{value}</span>
              <span className="mt-1 block text-[10px] text-muted-foreground">{source}</span>
            </dd>
          </div>
        ))}
      </dl>
      {showAssessmentId && property.propertyId && (
        <dl className="mt-3 flex flex-wrap items-baseline gap-x-2 border-t pt-3 text-xs">
          <dt className="text-muted-foreground">MassGIS assessment ID</dt>
          <dd className="break-all font-medium">{property.propertyId}</dd>
        </dl>
      )}
      {(unit || facts.multipleBuildings) && (
        <p className="mt-3 text-xs text-muted-foreground">
          Assessor figures describe the property or building. Unit-specific room counts are not
          confirmed; figures from multiple buildings are not combined.
        </p>
      )}
      {estimateArea && (!facts.livingArea || estimateArea.value !== facts.livingArea) && (
        <p className="mt-3 text-xs text-muted-foreground">
          Area used in this estimate: <strong>{estimateArea.value.toLocaleString()} sq ft</strong> ·{" "}
          {estimateArea.source}. This may differ from reported living area.
        </p>
      )}
    </section>
  );
}
