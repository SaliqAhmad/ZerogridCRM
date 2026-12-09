import { expect, it } from "vitest";
import { assignmentUnitIdentity } from "./household";
it("keeps a whole building separate from its apartments", () => {
  expect(assignmentUnitIdentity("unit", "", true)).toBe("building");
  expect(assignmentUnitIdentity("unit", "Apt 2")).toBe("unit:2");
  expect(assignmentUnitIdentity("unit", "building")).toBe("unit:BUILDING");
  expect(() => assignmentUnitIdentity("unit")).toThrow("unit identifier");
});
it("preserves single-family identities", () => {
  expect(assignmentUnitIdentity("household")).toBe("single");
  expect(assignmentUnitIdentity("household", "", true)).toBe("single");
});
