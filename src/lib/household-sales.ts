export const OUTREACH_STATUSES = [
  "not_contacted",
  "contacted",
  "visited",
  "follow_up",
  "interested",
  "not_interested",
] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];
export const OUTREACH_LABELS: Record<OutreachStatus, string> = {
  not_contacted: "Not Contacted",
  contacted: "Contacted",
  visited: "Visited",
  follow_up: "Follow-Up Required",
  interested: "Interested",
  not_interested: "Not Interested",
};
export const HOUSEHOLD_MAP_STATUS = {
  not_contacted: "#566773",
  contacted: "#1763aa",
  visited: "#6940a3",
  follow_up: "#af570d",
  interested: "#087b53",
  not_interested: "#ae3e4a",
  converted: "#125653",
  mixed: "#463658",
} satisfies Record<OutreachStatus | "converted" | "mixed", string>;

export function householdOutcome(record: { is_prelead: boolean; outreach_status?: unknown }) {
  if (!record.is_prelead) return "converted";
  return OUTREACH_STATUSES.find((status) => status === record.outreach_status) ?? "not_contacted";
}

export function canMoveHouseholdToLeads(status: unknown) {
  return status === "interested";
}
export function seesAllHouseholds(access: { customRoleId: string; role: string }) {
  return access.role === "admin" || access.customRoleId === "manager";
}
export function successfulContact(type: string, outcome: string) {
  return (
    (type === "call" && outcome === "Answered") ||
    (type === "text" && outcome === "Replied") ||
    (type === "visit" && outcome === "Completed")
  );
}
