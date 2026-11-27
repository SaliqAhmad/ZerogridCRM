import { expect, it } from "vitest";
import { bulkActionSchema } from "./bulk-actions";
const orgId = "11111111-1111-4111-8111-111111111111",
  id = "22222222-2222-4222-8222-222222222222";
it("allows only explicit archive/restore operations and supported permanent deletions", () => {
  for (const action of ["archive", "restore"] as const)
    expect(
      bulkActionSchema.safeParse({ orgId, action, targets: [{ kind: "lead", id }] }).success,
    ).toBe(true);
  expect(
    bulkActionSchema.safeParse({ orgId, action: "delete", targets: [{ kind: "lead", id }] })
      .success,
  ).toBe(false);
  expect(
    bulkActionSchema.safeParse({ orgId, action: "restore", targets: [{ kind: "key", id }] })
      .success,
  ).toBe(false);
  expect(
    bulkActionSchema.safeParse({
      orgId,
      action: "delete",
      targets: [
        { kind: "key", id },
        { kind: "household", id },
      ],
    }).success,
  ).toBe(true);
});
it("rejects duplicate and oversized selections before issuing mutations", () => {
  expect(
    bulkActionSchema.safeParse({
      orgId,
      action: "archive",
      targets: [
        { kind: "lead", id },
        { kind: "lead", id },
      ],
    }).success,
  ).toBe(false);
  expect(bulkActionSchema.safeParse({ orgId, action: "archive", targets: [] }).success).toBe(false);
  expect(
    bulkActionSchema.safeParse({
      orgId,
      action: "archive",
      targets: Array(101).fill({ kind: "lead", id }),
    }).success,
  ).toBe(false);
});
