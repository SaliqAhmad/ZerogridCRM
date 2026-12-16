import { paths } from "./status-glyph";
import { HOUSEHOLD_MAP_STATUS, householdLabels, type HouseholdMarker } from "@/lib/household-sales";

export function StatusIcon({ status }: { status: HouseholdMarker }) {
  return (
    <span
      aria-hidden="true"
      className="inline-grid size-5 shrink-0 place-items-center rounded-full text-white"
      style={{ backgroundColor: HOUSEHOLD_MAP_STATUS[status] }}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-3"
        stroke="currentColor"
        fill="none"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={paths[status]} />
      </svg>
    </span>
  );
}

export function StatusLabel({ status }: { status: HouseholdMarker }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
      <StatusIcon status={status} />
      {householdLabels[status]}
    </span>
  );
}
