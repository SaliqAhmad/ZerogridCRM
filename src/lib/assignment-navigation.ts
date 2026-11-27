import { z } from "zod";
import { crmUuid } from "./validation";
import { OUTREACH_STATUSES } from "./household-sales";

export const assignmentNavigationSchema = z.object({
  owner: z.union([crmUuid(), z.literal("mine")]),
  search: z.string().max(100).optional(),
  status: z.enum([...OUTREACH_STATUSES, "converted"]).optional(),
});

export type AssignmentNavigation = z.infer<typeof assignmentNavigationSchema>;

export function prioritizeDueFollowups<T extends { id: string }>(
  records: T[],
  due: ReadonlySet<string>,
): (T & { followupDue: boolean })[] {
  const prioritized: (T & { followupDue: boolean })[] = [];
  const remaining: typeof prioritized = [];
  for (const record of records) {
    const followupDue = due.has(record.id);
    (followupDue ? prioritized : remaining).push({ ...record, followupDue });
  }
  return [...prioritized, ...remaining];
}
