import { expect, it } from "vitest";
import { groupChatMessage } from "./chat-layout";
const previous = { authorId: "user", createdAt: "2026-11-14T10:00:00Z" };
it("groups only nearby non-deleted messages by the same author", () => {
  expect(groupChatMessage({ ...previous, createdAt: "2026-11-14T10:04:00Z" }, previous)).toBe(true);
  for (const current of [
    { ...previous, authorId: "other" },
    { ...previous, createdAt: "2026-11-14T10:06:00Z" },
    { ...previous, deletedAt: "2026-11-14" },
  ])
    expect(groupChatMessage(current, previous)).toBe(false);
  expect(groupChatMessage(previous)).toBe(false);
});
