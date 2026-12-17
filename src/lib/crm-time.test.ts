import { describe, it, expect } from "vitest";
import {
  addDays,
  businessDay,
  businessTime,
  daysBetween,
  easternInstants,
  formatBusinessDate,
  formatBusinessTimestamp,
  nextBusinessMidnight,
  pickerDay,
} from "./crm-time";
import { calculateStageDeadline } from "./workflow";
import { groupChatMessage } from "./chat-layout";

describe("Massachusetts calendar", () => {
  it.each([
    ["2027-01-01T04:59:00Z", "2026-12-31", "23:59"],
    ["2027-01-01T05:00:00Z", "2027-01-01", "00:00"],
    ["2026-07-01T03:59:00Z", "2026-06-30", "23:59"],
    ["2026-07-01T04:00:00Z", "2026-07-01", "00:00"],
  ])("uses Eastern time for %s", (iso, date, time) => {
    expect(businessDay(new Date(iso))).toBe(date);
    expect(businessTime(new Date(iso))).toBe(time);
    expect(easternInstants(date, time)[0]?.toISOString()).toBe(iso.replace("Z", ".000Z"));
  });

  it("preserves date-only values and formats instants without a zone label", () => {
    expect(formatBusinessDate("2027-01-01")).toBe("Jan 1, 2027");
    expect(formatBusinessDate("2027-01-01T01:30:00Z")).toBe("Dec 31, 2026");
    expect(formatBusinessTimestamp("2027-01-01T01:30:00Z")).toBe("Dec 31, 2026, 8:30 PM");
    expect(pickerDay(new Date(2027, 0, 1))).toBe("2027-01-01");
  });

  it("handles skipped and repeated backdated contact times", () => {
    expect(easternInstants("2026-03-08", "02:30")).toEqual([]);
    expect(easternInstants("2026-11-01", "01:30").map((d) => d.toISOString())).toEqual([
      "2026-11-01T05:30:00.000Z",
      "2026-11-01T06:30:00.000Z",
    ]);
  });

  it.each([
    ["2026-03-08T05:00:00Z", 23],
    ["2026-11-01T04:00:00Z", 25],
  ] as const)("rolls task lists over after the correct day length on %s", (iso, hours) => {
    const start = new Date(iso);
    const end = nextBusinessMidnight(start);
    expect(end.getTime() - start.getTime()).toBe(hours * 3600000);
    expect(addDays(businessDay(start), 1)).toBe(businessDay(end));
    expect(daysBetween(businessDay(start), businessDay(end))).toBe(1);
  });

  it("uses Eastern days for workflow deadlines across a spring clock change", () => {
    const result = calculateStageDeadline({
      installationStage: "initial_qualification",
      stageStartedAt: "2026-03-08T04:45:00Z",
      customDueDate: null,
      calendarDay: "2026-03-10",
    });
    expect(result).toMatchObject({ dueDate: "2026-03-10", daysRemaining: 0, daysInStage: 3 });
  });

  it("splits chat groups at Eastern midnight", () => {
    const msg = (createdAt: string) => ({ authorId: "A", createdAt });
    expect(groupChatMessage(msg("2026-07-01T04:01:00Z"), msg("2026-07-01T03:59:00Z"))).toBe(false);
    expect(groupChatMessage(msg("2026-07-01T00:01:00Z"), msg("2026-06-30T23:59:00Z"))).toBe(true);
  });
});
