import { expect, it, vi } from "vitest";
import { activityActorLabel, loadActivityActors } from "./activity-actors.server";

it("loads authors by ID without requiring an activity-to-profile relationship", async () => {
  const inIds = vi.fn().mockResolvedValue({
    data: [
      { id: "a", full_name: "Hannah", email: "hannah@example.com" },
      { id: "b", full_name: null, email: "member@example.com" },
    ],
    error: null,
  });
  const select = vi.fn().mockReturnValue({ in: inIds });
  const from = vi.fn().mockReturnValue({ select });
  const actors = await loadActivityActors({ from }, ["a", "b", "a", null]);
  expect(from).toHaveBeenCalledWith("profiles");
  expect(select).toHaveBeenCalledWith("id, full_name, email");
  expect(inIds).toHaveBeenCalledWith("id", ["a", "b"]);
  expect(activityActorLabel(actors, "a")).toBe("Hannah");
  expect(activityActorLabel(actors, "b")).toBe("member@example.com");
  expect(activityActorLabel(actors, "removed")).toBe("Former member");
  expect(activityActorLabel(actors, null)).toBe("System");
});

it("does not query profiles for system-only activity", async () => {
  const from = vi.fn();
  expect(await loadActivityActors({ from }, [null])).toEqual(new Map());
  expect(from).not.toHaveBeenCalled();
});
