export const OUTREACH_STATUSES = [
  "not_contacted",
  "contacted",
  "visited",
  "follow_up",
  "interested",
  "not_interested",
] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];
export function outreachRollback(current: unknown, next: OutreachStatus) {
  return OUTREACH_STATUSES.indexOf(next) < OUTREACH_STATUSES.findIndex((s) => s === current);
}

export const OUTREACH_LABELS: Record<OutreachStatus, string> = {
  not_contacted: "Not Contacted",
  contacted: "Contacted",
  visited: "Visited",
  follow_up: "Follow-Up Required",
  interested: "Interested",
  not_interested: "Not Interested",
};
export const HOUSEHOLD_MAP_STATUS = {
  attempted: "#af5816",
  blocked: "#991b1b",
  not_contacted: "#64748b",
  contacted: "#2563eb",
  visited: "#9333ea",
  follow_up: "#ad5900",
  interested: "#15803d",
  not_interested: "#dc2626",
  converted: "#0e7490",
  lead: "#0e7490",
  project: "#4f46e5",
  customer: "#006249",
  restricted: "#334155",
  mixed: "#795548",
};

export const householdLabels = {
  ...OUTREACH_LABELS,
  attempted: "Attempted",
  blocked: "Do Not Knock",
  converted: "Converted",
  lead: "Lead",
  project: "Active project",
  customer: "Customer",
  restricted: "Already assigned",
  mixed: "Mixed statuses",
};
export type HouseholdMarker = keyof typeof HOUSEHOLD_MAP_STATUS;
export type Lifecycle = "lead" | "project" | "customer";

const deliveryStages = new Set([
  "heat_loan",
  "send_to_hpc",
  "energy_hero_docs",
  "funding",
  "permits",
  "material_order",
  "scheduling",
  "install_commission",
  "coral_photo_submission",
  "inspection_scheduled",
  "inspection_completed",
  "funding_release",
  "disclosure_signed",
  "weatherization",
  "hpc_submission",
]);

export function leadLifecycle(status: string | undefined, stage?: string): Lifecycle {
  if (status === "won") return "customer";
  return stage && deliveryStages.has(stage) ? "project" : "lead";
}

export function householdMarker(record: {
  is_prelead: boolean;
  outreach_status?: unknown;
  lifecycle?: Lifecycle | undefined;
}): HouseholdMarker {
  return (!record.is_prelead && record.lifecycle) || householdOutcome(record);
}

export function householdOutcome(record: {
  is_prelead: boolean;
  outreach_status?: unknown;
}): OutreachStatus | "converted" {
  if (!record.is_prelead) return "converted";
  return OUTREACH_STATUSES.find((status) => status === record.outreach_status) ?? "not_contacted";
}

export function canMoveHouseholdToLeads(status: unknown) {
  return status === "interested";
}
export function seesAllHouseholds(access: { customRoleId?: string; role: string }) {
  return access.role === "admin";
}
export function successfulContact(type: string, outcome: string) {
  return (
    (type === "call" && outcome === "Answered") ||
    (type === "text" && outcome === "Replied") ||
    (type === "visit" && outcome === "Completed")
  );
}

const INQUIRY_TAG_PATTERN =
  /\[(Inquiry Type|Average Monthly Bill|Property Type|System Interest): ([^\]]+)\]/g;

/** Separates structured intake tags and client notes saved on website inquiries. */
export function parseInquiryDetails(notes: string | null) {
  if (!notes) return { tags: [] as string[], text: "" };
  const tags: string[] = [];
  const remainingLines: string[] = [];
  for (const line of notes.split("\n")) {
    const matches = line.match(INQUIRY_TAG_PATTERN);
    if (matches) {
      for (const m of matches) tags.push(m.replace(/^\[|\]$/g, ""));
    }
    remainingLines.push(line.replace(INQUIRY_TAG_PATTERN, "").trim());
  }
  const text = remainingLines
    .join("\n")
    .trim()
    .replace(/^Client Notes:\s*/i, "")
    .trim();
  return { tags, text };
}

export function isInquiryLead(source: string | null | undefined) {
  return (
    source === "website" || source === "csv-import" || source === "pre-lead" || source === "import"
  );
}

export const OUTREACH_HELP: Record<OutreachStatus, string> = {
  not_contacted: "No conversation yet. Unanswered calls and messages sent stay here.",
  contacted: "You spoke by phone or received a reply.",
  visited: "You completed an in-person conversation or visit.",
  follow_up:
    "Contact this household again on the date you choose. A task will be created for its assigned salesperson.",
  interested: "The household wants to proceed. You can now move it to Leads.",
  not_interested: "The household declined. Keep the record and its history for reference.",
};

export function suggestedOutreachStatus(
  current: OutreachStatus,
  type: string,
  outcome: string,
): OutreachStatus {
  if (current !== "not_contacted" && current !== "contacted") return current;
  if (type === "visit" && outcome === "Completed") return "visited";
  if (current === "not_contacted" && successfulContact(type, outcome)) return "contacted";
  return current;
}
