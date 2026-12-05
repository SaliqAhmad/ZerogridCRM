import { z } from "zod";
import { crmUuid } from "./validation";

export const portalAccountScope = z.discriminatedUnion("kind", [
  z.object({ orgId: crmUuid(), kind: z.literal("customer"), leadId: crmUuid() }),
  z.object({ orgId: crmUuid(), kind: z.literal("installer") }),
]);
export type PortalAccountScope = z.infer<typeof portalAccountScope>;

export const portalAccountFields = z.object({
  name: z.string().trim().min(1, "Enter a full name.").max(120, "Use 120 characters or fewer."),
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .max(254, "Use 254 characters or fewer."),
});
