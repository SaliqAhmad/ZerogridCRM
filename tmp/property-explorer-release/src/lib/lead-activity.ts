import { z } from "zod";

export const ACTIVITY_TYPES = ["call", "text", "visit"] as const;
export const ACTIVITY_OUTCOMES = {
  call: ["Answered", "No answer", "Left voicemail"],
  text: ["Sent", "Replied"],
  visit: ["Completed", "No one home"],
} as const;

export function canLogActivity(role: string): boolean {
  return role === "admin" || role === "sales";
}

export const activityInputSchema = z
  .object({
    type: z.enum(ACTIVITY_TYPES),
    outcome: z.string().max(30).optional(),
    note: z.string().trim().max(500, "Note must be 500 characters or fewer").default(""),
    occurredAt: z.string().datetime({ offset: true }).optional(),
  })
  .superRefine((activity, ctx) => {
    if (
      activity.outcome &&
      !(ACTIVITY_OUTCOMES[activity.type] as readonly string[]).includes(activity.outcome)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["outcome"],
        message: "Choose an outcome for this activity type",
      });
    }
    if (activity.occurredAt && Date.parse(activity.occurredAt) > Date.now()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["occurredAt"],
        message: "Activity time cannot be in the future",
      });
    }
  });
export type ActivityInput = z.infer<typeof activityInputSchema>;

export function activityDescription(activity: ActivityInput): string {
  const label = activity.type === "call" ? "Call" : activity.type === "text" ? "Text" : "Visit";
  return `${label} logged${activity.outcome ? `: ${activity.outcome}` : ""}`;
}

export function activityDetails(
  metadata: unknown,
  createdAt: string,
): { note: string; occurredAt: string } {
  const value =
    metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : {};
  const occurredAt = value["occurred_at"];
  return {
    note: typeof value["note"] === "string" ? value["note"] : "",
    occurredAt:
      typeof occurredAt === "string" && Number.isFinite(Date.parse(occurredAt))
        ? occurredAt
        : createdAt,
  };
}

export function formatActivityTime(date: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(date),
  );
}
