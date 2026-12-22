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
  it("assigns addresses in numeric order with stable identity tie breaks", () => {
    const { groups } = salesAssignmentPlan(
      [
        { leadId: "c", address: "10 Main" },
        { leadId: "b", address: "2 Main" },
        { leadId: "a", address: "2 Main" },
      ],
      ["first", "second"],
    );
    expect(groups.map((group) => group.leadIds)).toEqual([["a", "c"], ["b"]]);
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
    ["super_admin", "super_admin", true],
    ["super_admin", "admin", true],
    ["admin", "admin", false],
    ["admin", "super_admin", false],
    ["super_admin", "sales", true],
    ["admin", "sales", true],
    ["sales", "sales", false],
  ])("%s assigning to %s is allowed = %s", (actorRole, roleId, allowed) => {
    expect(
      canAssignPreLeadTo(actorRole, {
        roleId,
        baseRole: roleId === "admin" || roleId === "super_admin" ? "admin" : "sales",
        permissions: ["leads.edit"],
      }),
    ).toBe(allowed);
  });
  it("allows an Admin to select only their own administrator identity", () => {
    expect(canAssignPreLeadTo("admin", { roleId: "admin" }, true)).toBe(true);
    expect(canAssignPreLeadTo("admin", { roleId: "super_admin" }, true)).toBe(false);
    expect(canAssignPreLeadTo("sales", { roleId: "admin" }, true)).toBe(false);
  });
  it("requires Sales owners to have lead editing access", () => {
    expect(
      canAssignPreLeadTo("super_admin", {
        roleId: "sales",
        baseRole: "sales",
        permissions: [],
      }),
    ).toBe(false);
  });
});
