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
