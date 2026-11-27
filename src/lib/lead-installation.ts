import { z } from "zod";
import type { InstallationStageDefinition } from "./workflow";

export const TURNKEY_PARTNERS = {
  energy_hero: "Energy Hero",
  colt_home_services: "Colt Home Services",
} as const;
export const installerSchema = z.object({
  name: z.string().trim().min(1, "Enter an installer name.").max(120),
  company: z.string().trim().max(160).default(""),
  email: z.union([z.string().trim().email().max(254), z.literal("")]).default(""),
  phone: z.string().trim().max(50).default(""),
  license: z.string().trim().max(120).default(""),
  scope: z.string().trim().max(500).default(""),
});
export const installationAssignmentSchema = z
  .object({
    turnkeyPartner: z.enum(["energy_hero", "colt_home_services"]).optional(),
    installer: installerSchema.nullable().optional(),
  })
  .refine(
    (value) => value.turnkeyPartner !== undefined || value.installer !== undefined,
    "Choose a partner or update the installer.",
  );
export type InstallerAssignment = z.infer<typeof installerSchema>;
export type InstallationAssignmentInput = z.infer<typeof installationAssignmentSchema>;

export function effectiveTurnkeyPartner(record: {
  workflow_type?: string;
  turnkey_partner?: keyof typeof TURNKEY_PARTNERS;
}) {
  return record.workflow_type === "turnkey" ? (record.turnkey_partner ?? "energy_hero") : null;
}

export function partnerStageLabels(
  stages: InstallationStageDefinition[],
  record: Parameters<typeof effectiveTurnkeyPartner>[0],
) {
  const partner = effectiveTurnkeyPartner(record);
  if (!partner) return stages;
  return stages.map((stage) => ({
    ...stage,
    name: stage.name.replace(/Energy Hero/gi, TURNKEY_PARTNERS[partner]),
    description: stage.description.replace(/Energy Hero/gi, TURNKEY_PARTNERS[partner]),
  }));
}
