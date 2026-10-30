import { expect, it } from "vitest";
import { assignableMembers } from "./assignable-members";

it("excludes manual invitations and legacy pending users without changing the shared Teams cache", () => {
  const members = [
    { user_id: "active-user", status: "active" as const },
    { user_id: "", status: "pending" as const },
    { user_id: "legacy-pending-user", status: "pending" as const },
  ];
  expect(assignableMembers(members)).toEqual([members[0]]);
  expect(members).toHaveLength(3);
});
