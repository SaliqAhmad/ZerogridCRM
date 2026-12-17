/** Massachusetts business calendar. Instants stay UTC in storage. */
export const CRM_ZONE = "America/New_York";
const day = new Intl.DateTimeFormat("en-CA", {
  timeZone: CRM_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: CRM_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dateLabel = new Intl.DateTimeFormat("en-US", {
  timeZone: CRM_ZONE,
  dateStyle: "medium",
});
const dateTimeLabel = new Intl.DateTimeFormat("en-US", {
  timeZone: CRM_ZONE,
  dateStyle: "medium",
  timeStyle: "short",
});

export function businessDay(date = new Date()): string {
  const parts = day.formatToParts(date);
  return ["year", "month", "day"].map((key) => parts.find((p) => p.type === key)!.value).join("-");
}

export function businessTime(date = new Date()): string {
  return clock.format(date);
}

export function formatBusinessDate(value: string | Date) {
  const date =
    typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value)
      ? new Date(value + "T12:00:00Z")
      : new Date(value);
  return Number.isFinite(date.getTime()) ? dateLabel.format(date) : "Date unavailable";
}

export function formatBusinessTimestamp(value: string | Date) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateTimeLabel.format(date) : "Time unavailable";
}

// Date pickers carry calendar fields in local Date objects, not instants.
export function pickerDay(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
}

export function addDays(date: string, count: number) {
  const result = new Date(date + "T00:00:00Z");
  result.setUTCDate(result.getUTCDate() + count);
  return result.toISOString().slice(0, 10);
}

export function daysBetween(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / 86_400_000;
}

// Verify both Eastern offsets against IANA rules. Spring gaps have no instant,
// and the repeated autumn hour has two, with daylight time first.
export function easternInstants(date: string, time: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d$/.test(time)) return [];
  return ["-04:00", "-05:00"]
    .map((offset) => new Date(date + "T" + time + ":00" + offset))
    .filter(
      (d) => Number.isFinite(d.getTime()) && businessDay(d) === date && businessTime(d) === time,
    );
}

export function nextBusinessMidnight(now: Date) {
  return easternInstants(addDays(businessDay(now), 1), "00:00")[0]!;
}
