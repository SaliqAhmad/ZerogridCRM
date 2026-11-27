import { expect, it, vi } from "vitest";
import { activityActorProfile, loadActivityProfiles } from "./activity-actors.server";

it("loads authors by ID without requiring an activity-to-profile relationship", async () => {
  const inIds = vi.fn().mockResolvedValue({
    data: [
      {
        id: "a",
        full_name: "Hannah",
        email: "hannah@example.com",
        avatar_url: "stored-photo-path",
      },
      { id: "b", full_name: null, email: "member@example.com" },
    ],
    error: null,
  });
  const select = vi.fn().mockReturnValue({ in: inIds });
  const from = vi.fn().mockReturnValue({ select });
  const actors = await loadActivityProfiles({ from }, ["a", "b", "a", null]);
  expect(from).toHaveBeenCalledWith("profiles");
  expect(select).toHaveBeenCalledWith("id, full_name, email, avatar_url");
  expect(inIds).toHaveBeenCalledWith("id", ["a", "b"]);
  expect(activityActorProfile(actors, "a")).toEqual({
    name: "Hannah",
    avatarPath: "stored-photo-path",
  });
  expect(activityActorProfile(actors, "b")).toEqual({
    name: "member@example.com",
    avatarPath: null,
  });
  expect(activityActorProfile(actors, "removed")).toEqual({
    name: "Former member",
    avatarPath: null,
  });
  expect(activityActorProfile(actors, null)).toEqual({ name: "System", avatarPath: null });
});

it("does not query profiles for system-only activity", async () => {
  const from = vi.fn();
  expect(await loadActivityProfiles({ from }, [null])).toEqual(new Map());
  expect(from).not.toHaveBeenCalled();
});
