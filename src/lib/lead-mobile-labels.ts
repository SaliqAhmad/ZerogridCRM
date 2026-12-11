import type { StageDeadlineInfo } from "./workflow";

const labels: Record<string, string> = {
  "General Rebates": "Rebates",
  "Create a Proposal": "Proposal",
  "Mass Save Assessment Scheduled": "Assessment booked",
  "Assessment Booked": "Assessment booked",
  "Assessment Completed": "Assessment done",
  "Initial Qualification": "Qualification",
  "Manual J Calculation": "Manual J",
  "Disclosure Signed": "Disclosure signed",
  "Weatherization in Progress": "Weatherization",
  "Documentation Submitted — HPC": "HPC submitted",
  "Completed / Installed": "Installed",
  "Coral Instant Rebates": "Coral rebates",
  "Sign Contract": "Contract",
  "Apply for Mass Save HEAT Loan": "HEAT loan",
  "Apply for Permits": "Permits",
  "Send Material Order to Supplier": "Order materials",
  "Install and Commissioning": "Installation",
  "Inspections Scheduled": "Inspection booked",
  "Inspections Completed": "Inspection done",
  "Coral Photo Submission": "Coral photos",
  "Sign Disclosure and Documents": "Disclosure",
  "Sign Proposal": "Sign proposal",
  "Send Signed Proposal and Disclosure to HPC": "Send to HPC",
  "Send Documents and Proposal to Energy Hero": "Send to Energy Hero",
  "Mass Save Funding Approved by HPC": "Funding approved",
  "Send Installation Photo to HPC for Funding Release": "Release funding",
};

export function mobileLeadLabel(label: string): string {
  return labels[label] ?? label;
}

export function mobileDeadlineLabel(deadline: Pick<StageDeadlineInfo, "daysRemaining">): string {
  const days = deadline.daysRemaining;
  if (days === null) return "No deadline";
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return "Due today";
  return `Due in ${days}d`;
}
