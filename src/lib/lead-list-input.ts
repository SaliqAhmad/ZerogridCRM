import { z } from "zod";
import { crmUuid } from "./validation";
import { LEAD_STATUSES, SERVICE_TYPES } from "./schemas";

export const leadListInputSchema = z.object({
  orgId: crmUuid(),
  record: crmUuid().optional(),
  page: z.number().int().min(1).default(1),
  sort: z.enum(["priority", "newest"]).optional(),
  search: z.string().trim().max(120).optional(),
  status: z.enum(LEAD_STATUSES).optional(),
  serviceType: z.enum(SERVICE_TYPES).optional(),
  installationStage: z.string().optional(),
  /** A member's user id, or "unassigned". */
  owner: z.union([crmUuid(), z.literal("unassigned")]).optional(),
  wonOnly: z.boolean().optional(),
  mode: z.enum(["pipeline", "inbox", "all"]).default("pipeline"),
  // Zod 3 optional() bypassed the inner default. Keep omitted tabs undefined.
  inboxTab: z.enum(["pending", "archived", "all"]).optional(),
});
