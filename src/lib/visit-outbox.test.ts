import { it, expect } from "vitest";
import {
  appendVisit,
  fieldDate,
  scopeKey,
  settleVisit,
  visitCaptureTime,
  type Visit,
} from "./visit-outbox";
const visit: Visit = {
  actorId: "a",
  orgId: "org",
  request: "one",
  leadId: "home",
  key: "key",
  action: "missed",
  note: "call tomorrow",
  expected: "not_contacted",
  captured: "2026-12-15T01:00:00.000Z",
};
it("separates users and organizations on shared devices", () => {
  expect(scopeKey(visit)).not.toEqual(scopeKey({ ...visit, actorId: "b" }));
  expect(scopeKey(visit)).not.toEqual(scopeKey({ ...visit, orgId: "other" }));
});
it("holds the original note during review and settles only the acknowledged request", () => {
  const rows = appendVisit([visit], { ...visit, leadId: "unit", request: "two" });
  const held = settleVisit(rows, "one", "blocked");
  expect(held[0]).toEqual({ ...visit, reason: "blocked" });
  expect(() => appendVisit(held, { ...visit, request: "three" })).toThrow("unsynced");
  expect(settleVisit(held, "one", "saved")).toEqual([rows[1]]);
  expect(settleVisit(held, "other", "saved")).toEqual(held);
});
it("calculates the return date at capture in Massachusetts including daylight saving time", () => {
  expect(fieldDate(visit.captured)).toBe("2026-12-14");
  expect(fieldDate("2026-07-15T04:05:00Z")).toBe("2026-07-15");
  const follow = { ...visit, action: "follow_up" as const };
  expect(() => appendVisit([], { ...follow, due: "2026-12-13" })).toThrow("today");
  expect(appendVisit([], { ...follow, due: "2026-12-14" })).toHaveLength(1);
});

it("preserves assignment microseconds when a device trails Supabase", () => {
  const now = Date.parse("2026-12-17T09:52:40.350Z");
  const db = "2026-12-17T09:52:40.511488+00:00";
  expect(visitCaptureTime(db, now)).toBe("2026-12-17T09:52:40.511488Z");
  expect(visitCaptureTime(db, now + 161)).toBe("2026-12-17T09:52:40.511488Z");
  expect(visitCaptureTime(db, now + 162)).toBe("2026-12-17T09:52:40.512Z");
  expect(visitCaptureTime(undefined, now)).toBe(new Date(now).toISOString());
  expect(() => visitCaptureTime(db, now - 120000)).toThrow("clock");
});
