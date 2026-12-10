import type { Session } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { watchSessionChanges } from "./auth-session-events";

const session = (user: string, token: string) =>
  ({ user: { id: user }, refresh_token: token }) as Session;

it("ignores a sign-in echo on tab return and still reports actual auth changes", () => {
  const invalidate = vi.fn();
  const observe = watchSessionChanges(invalidate);
  observe("INITIAL_SESSION", session("user", "one"));
  observe("SIGNED_IN", session("user", "one"));
  observe("TOKEN_REFRESHED", session("user", "two"));
  observe("SIGNED_IN", session("user", "two"));
  expect(invalidate).not.toHaveBeenCalled();
  observe("USER_UPDATED", session("user", "two"));
  observe("SIGNED_IN", session("user", "three"));
  observe("SIGNED_OUT", null);
  observe("SIGNED_IN", session("another-user", "four"));
  expect(invalidate.mock.calls).toEqual([
    ["USER_UPDATED", false],
    ["SIGNED_IN", false],
    ["SIGNED_OUT", true],
    ["SIGNED_IN", true],
  ]);
});
