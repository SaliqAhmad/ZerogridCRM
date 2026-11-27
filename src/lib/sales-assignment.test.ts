import { describe, expect, it } from "vitest";
import {
  canAssignPreLeadTo,
  salesAssignmentPlan,
  type SalesAssignmentTarget,
} from "./sales-assignment";

describe("single owner team distribution", () => {
  const rows = Array.from({ length: 11 }, (_, i) => ({
    leadId: String(i),
    address: `${i + 1} Main Street`,
  }));
  it("distributes each unique household once and keeps allocation even", () => {
    const plan = salesAssignmentPlan([...rows, rows[0]!], ["a", "b", "c", "a"]);
    expect(plan.count).toBe(11);
    expect(plan.groups.map((g) => g.leadIds.length)).toEqual([4, 4, 3]);
    expect(new Set(plan.groups.flatMap((g) => g.leadIds)).size).toBe(11);
    expect(salesAssignmentPlan([...rows].reverse(), ["a", "b", "c"])).toEqual(plan);
  });
  it("keeps per-RPC batches bounded and preserves separate multifamily units", () => {
    const targets: SalesAssignmentTarget[] = Array.from({ length: 500 }, (_, i) => ({
      address: `${i} Main`,
      property: { key: "parcel", unit: `unit:${i}`, address: `${i} Main`, snapshot: {} },
    }));
    const plan = salesAssignmentPlan(targets, ["a", "b"]);
    expect(plan.count).toBe(500);
    expect(plan.groups.every((g) => g.properties.length <= 100)).toBe(true);
    expect(
      plan.groups.filter((g) => g.owner === "a").reduce((n, g) => n + g.properties.length, 0),
    ).toBe(250);
  });
  it("rejects empty selections, missing identity and excessive batches", () => {
    expect(() => salesAssignmentPlan(rows, [])).toThrow();
    expect(() => salesAssignmentPlan([], ["a"])).toThrow();
    expect(() => salesAssignmentPlan([{ address: "Unknown" }], ["a"])).toThrow();
    expect(() =>
      salesAssignmentPlan(
        Array.from({ length: 501 }, (_, i) => ({ leadId: String(i), address: "Main" })),
        ["a"],
      ),
    ).toThrow();
  });
});

describe("pre-lead assignment eligibility", () => {
  it.each([
    ["super_admin", "actor", "super_admin", true],
    ["super_admin", "other", "super_admin", false],
    ["super_admin", "other", "admin", true],
    ["admin", "other", "admin", false],
    ["admin", "other", "super_admin", false],
    ["super_admin", "other", "sales", true],
    ["admin", "other", "sales", true],
    ["super_admin", "other", "manager", false],
    ["super_admin", "other", "viewer", false],
  ])(
    "%s assigning to %s with the %s role is allowed = %s",
    (actorRole, ownerId, roleId, allowed) => {
      expect(
        canAssignPreLeadTo(actorRole, "actor", ownerId, {
          roleId,
          baseRole: "sales",
          permissions: ["leads.edit"],
        }),
      ).toBe(allowed);
    },
  );
  it("requires Sales owners to have lead editing access", () => {
    expect(
      canAssignPreLeadTo("super_admin", "actor", "other", {
        roleId: "sales",
        baseRole: "sales",
        permissions: [],
      }),
    ).toBe(false);
  });
});
