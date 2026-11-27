import { expect, it } from "vitest";
import {
  ACTIVITY_OUTCOMES,
  activityInputSchema,
  activityDetails,
  canLogActivity,
} from "./lead-activity";

it("accepts call, text and visit with a short note", () => {
  for (const type of ["call", "text", "visit"]) {
    expect(activityInputSchema.parse({ type, note: "  Follow up Friday  " })).toEqual({
      type,
      note: "Follow up Friday",
    });
  }
});

it("rejects unknown actions", () => {
  expect(activityInputSchema.safeParse({ type: "email", note: "Sent" }).success).toBe(false);
});

it("allows optional outcomes and blank trimmed notes", () => {
  expect(activityInputSchema.parse({ type: "call", note: "   " }).note).toBe("");
  expect(activityInputSchema.parse({ type: "visit" }).note).toBe("");
});

it("limits trimmed notes to 500 characters", () => {
  expect(activityInputSchema.safeParse({ type: "call", note: "x".repeat(500) }).success).toBe(true);
  expect(activityInputSchema.safeParse({ type: "call", note: "x".repeat(501) }).success).toBe(
    false,
  );
});

it.each([
  ["call", ["Answered", "No answer", "Left voicemail"]],
  ["text", ["Sent", "Replied"]],
  ["visit", ["Completed", "No one home"]],
] as const)("accepts only the specified %s outcomes", (type, outcomes) => {
  expect(ACTIVITY_OUTCOMES[type]).toEqual(outcomes);
  for (const outcome of outcomes)
    expect(activityInputSchema.safeParse({ type, outcome }).success).toBe(true);
  expect(activityInputSchema.safeParse({ type, outcome: "Unknown" }).success).toBe(false);
});

it("rejects outcomes from a different type", () => {
  expect(activityInputSchema.safeParse({ type: "text", outcome: "Answered" }).success).toBe(false);
});

it("allows past contact times but never future or invalid times", () => {
  expect(
    activityInputSchema.safeParse({
      type: "call",
      occurredAt: new Date(Date.now() - 60000).toISOString(),
    }).success,
  ).toBe(true);
  expect(
    activityInputSchema.safeParse({
      type: "call",
      occurredAt: new Date(Date.now() + 60000).toISOString(),
    }).success,
  ).toBe(false);
  expect(activityInputSchema.safeParse({ type: "call", occurredAt: "not a date" }).success).toBe(
    false,
  );
});

it("allows only admin and sales members to log activities", () => {
  expect(canLogActivity("admin")).toBe(true);
  expect(canLogActivity("sales")).toBe(true);
  expect(canLogActivity("member")).toBe(false);
  expect(canLogActivity("unknown")).toBe(false);
});

it("preserves the happened time and supports existing activity rows", () => {
  const created = "2026-10-21T09:00:00Z";
  expect(activityDetails({ note: "Called", occurred_at: "2026-10-20T09:00:00Z" }, created)).toEqual(
    { note: "Called", occurredAt: "2026-10-20T09:00:00Z" },
  );
  expect(activityDetails({}, created)).toEqual({ note: "", occurredAt: created });
});
