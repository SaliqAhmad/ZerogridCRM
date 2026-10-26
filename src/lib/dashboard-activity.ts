export function dashboardActivityLead(
  lead: { name: string; deleted_at: string | null } | null,
  leadId: string,
): { leadName: string; lead_id: string | null } {
  return !lead || lead.deleted_at
    ? { leadName: "Deleted lead", lead_id: null }
    : { leadName: lead.name, lead_id: leadId };
}
