import { z } from "zod";
import { installationStageKind } from "./workflow";

type StageField = {
  id: string;
  label: string;
  type: "date" | "text" | "email" | "textarea" | "result";
  required?: boolean;
};

const date = (label: string): StageField => ({ id: "date", label, type: "date", required: true });
const notes: StageField = { id: "notes", label: "Notes", type: "textarea" };
const reference = (label: string, required = false): StageField => ({
  id: "reference",
  label,
  type: "text",
  required,
});
export const inspectionResults = ["Passed", "Requires follow-up", "Failed"] as const;

// Forms are shared by both workflow tracks and use the same fields on the server.
const installationStageFields: Readonly<Record<string, readonly StageField[]>> = {
  installer_report: [reference("Report filename or link", true)],
  coral_rebates: [date("Rebate submitted on"), reference("Confirmation reference")],
  contract: [date("Contract signed on"), reference("Signed contract link")],
  heat_loan: [date("Application submitted on"), reference("Application reference")],
  permits: [date("Permit applied for on"), reference("Permit number")],
  disclosure: [date("Documents signed on"), reference("Signed documents link")],
  disclosure_signed: [date("Disclosure signed on"), reference("Signed disclosure link")],
  sign_proposal: [date("Proposal signed on"), reference("Signed proposal link")],
  send_to_hpc: [date("Documents sent on"), reference("Email or document reference")],
  funding: [date("Funding approved on"), reference("Approval reference")],
  material_order: [
    { id: "email", label: "Supplier email", type: "email", required: true },
    { id: "message", label: "Order message", type: "textarea", required: true },
  ],
  scheduling: [
    { id: "installer", label: "Installer name", type: "text", required: true },
    date("Installation date"),
  ],
  install_commission: [date("Installation completed on"), notes],
  coral_photo_submission: [
    date("Photos submitted on"),
    reference("Photo folder or submission link", true),
  ],
  inspection_scheduled: [date("Inspection date"), reference("Inspector or confirmation")],
  inspection_completed: [
    date("Inspection completed on"),
    { id: "result", label: "Inspection result", type: "result", required: true },
    notes,
  ],
  funding_release: [
    date("Photos sent to HPC on"),
    reference("Photo folder or submission link", true),
  ],
};

export function isInstallerReportStage(stage: { id: string; name: string }) {
  return (
    stage.id === "installer_report" || stage.name.trim().toLowerCase() === "create installer report"
  );
}

export function fieldsForInstallationStage(stage: { id: string; name: string } | undefined) {
  if (!stage) return undefined;
  const id = isInstallerReportStage(stage) ? "installer_report" : installationStageKind(stage);
  return Object.hasOwn(installationStageFields, id) ? installationStageFields[id] : undefined;
}

export function validateInstallationStageFields(
  fields: readonly StageField[],
  values: Record<string, string>,
) {
  const details: Record<string, string> = {};
  for (const field of fields) {
    const value = values[field.id]?.trim() ?? "";
    if (!value) {
      if (field.required) throw new Error(`Enter ${field.label.toLowerCase()}.`);
      continue;
    }
    const schema =
      field.type === "date"
        ? z.string().date()
        : field.type === "email"
          ? z.string().email().max(254)
          : field.type === "result"
            ? z.enum(inspectionResults)
            : z.string().max(field.id === "installer" ? 120 : 1000);
    if (!schema.safeParse(value).success)
      throw new Error(`Check the ${field.label.toLowerCase()}.`);
    details[field.id] = value;
  }
  return details;
}
