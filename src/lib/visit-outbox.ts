import { businessDay } from "@/lib/crm-time";
import type { DoorAction } from "./canvassing";

export const reviewReasons = {
  assignment: "Assignment changed or closed.",
  blocked: "Do Not Knock is active.",
  changed: "This household has newer activity. Check the timeline.",
  access: "Sales access changed. Check your workspace.",
  clock: "Check the device clock before retrying.",
  review: "Check the visit and return date.",
};
export type Visit = {
  orgId: string;
  actorId: string;
  leadId: string;
  key: string;
  request: string;
  action: DoorAction;
  note: string;
  due?: string | undefined;
  captured: string;
  expected: string;
  reason?: keyof typeof reviewReasons | undefined;
};
export type Scope = Pick<Visit, "orgId" | "actorId">;
export function scopeKey(s: Scope) {
  return s.orgId + "/" + s.actorId;
}
// A visit cannot predate the assignment already displayed at capture.
// Keep PostgreSQL microseconds. Rounding up could hide a subsequent change.
// Never recompute this when replaying an offline visit.
export function visitCaptureTime(observedUpdate?: string, now = Date.now()) {
  const deviceTime = new Date(now).toISOString();
  if (!observedUpdate) return deviceTime;
  const utc = observedUpdate.replace(/\+00:00$/, "Z");
  const updated = Date.parse(utc);
  if (!utc.endsWith("Z") || !Number.isFinite(updated) || updated < now) return deviceTime;
  if (updated - now > 120_000) throw new Error("Check your device clock before saving this visit.");
  return utc;
}

export function fieldDate(iso: string) {
  return businessDay(new Date(iso));
}
export function appendVisit(rows: Visit[], visit: Visit) {
  if (rows.some((r) => r.leadId === visit.leadId))
    throw new Error("This household already has an unsynced visit.");
  if (visit.action === "follow_up" && (!visit.due || visit.due < fieldDate(visit.captured)))
    throw new Error("Choose today or later in Massachusetts.");
  return [...rows, visit];
}

// Serialize read-modify-write across tabs. Only report a save after the transaction commits.
export function outbox(scope: Scope, change?: (rows: Visit[]) => Visit[]): Promise<Visit[]> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("zerogrid-visit-outbox", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("visits");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("visits", change ? "readwrite" : "readonly");
        const store = tx.objectStore("visits");
        const key = scopeKey(scope);
        const read = store.get(key);
        let rows: Visit[] = [];
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve(rows);
        read.onsuccess = () => {
          try {
            rows = read.result ?? [];
            if (change) {
              rows = change(rows);
              if (rows.length) store.put(rows, key);
              else store.delete(key);
            }
          } catch (error) {
            reject(error);
            tx.abort();
          }
        };
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export function settleVisit(
  rows: Visit[],
  request: string,
  result: "saved" | keyof typeof reviewReasons,
) {
  return result === "saved"
    ? rows.filter((v) => v.request !== request)
    : rows.map((v) => (v.request === request ? { ...v, reason: result } : v));
}
