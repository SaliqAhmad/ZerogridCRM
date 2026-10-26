import type { LeadStatus } from "./schemas";

export function isOpenLeadStatus(status: LeadStatus): boolean {
  return (
    status === "new" || status === "contacted" || status === "qualified" || status === "quoted"
  );
}

export function calculatePipelineValue(
  rows: { status: LeadStatus; estimated_value: number | null }[],
): number {
  return rows.reduce(
    (total, row) => total + (isOpenLeadStatus(row.status) ? Number(row.estimated_value ?? 0) : 0),
    0,
  );
}
