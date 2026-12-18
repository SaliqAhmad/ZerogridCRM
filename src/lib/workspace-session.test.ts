import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadWorkspaceSession, SessionRejected } from "./workspace-session";
import { ReadTimeoutError } from "./read-deadline";
import { AUTH_UNAVAILABLE } from "./auth-availability";

const session = { memberships: [] };
const refresh = vi.fn(async () => ({ data: { session: {} }, error: null }));
const denied = () => new Response("Unauthorized", { status: 401 });
const signal = new AbortController().signal;
beforeEach(() => {
  refresh.mockClear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("opens a returning user's workspace without refreshing", async () => {
  expect(await loadWorkspaceSession(async () => session, refresh, signal)).toBe(session);
  expect(refresh).not.toHaveBeenCalled();
});
it.each(["returned", "thrown", "legacy"])(
  "recovers a %s authorization failure once",
  async (mode) => {
    const load = vi
      .fn(async (): Promise<typeof session | Response> => session)
      .mockImplementationOnce(async () => {
        if (mode === "returned") return denied();
        throw mode === "legacy" ? new Error("Unauthorized") : denied();
      });
    expect(await loadWorkspaceSession(load, refresh, signal)).toBe(session);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(2);
  },
);
it("stops after the second rejection", async () => {
  const load = vi.fn(async () => denied());
  await expect(loadWorkspaceSession(load, refresh, signal)).rejects.toBeInstanceOf(SessionRejected);
  expect(load).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(1);
});
it.each([400, 401, 403, 429, 503])(
  "classifies refresh status %i without leaking details",
  async (status) => {
    const result = loadWorkspaceSession(
      async () => denied(),
      async () => ({ data: { session: null }, error: { name: "secret", status } }),
      signal,
    );
    if (status < 429) await expect(result).rejects.toBeInstanceOf(SessionRejected);
    else await expect(result).rejects.toThrow(AUTH_UNAVAILABLE);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("secret");
  },
);
it("does not treat server errors as expired sessions", async () => {
  await expect(
    loadWorkspaceSession(async () => new Response(null, { status: 500 }), refresh, signal),
  ).rejects.toThrow("Could not verify");
  expect(refresh).not.toHaveBeenCalled();
});
it("bounds a hanging refresh and never retries after timeout", async () => {
  vi.useFakeTimers();
  const load = vi.fn(async () => denied());
  const result = loadWorkspaceSession(load, () => new Promise(() => {}), signal);
  const check = expect(result).rejects.toBeInstanceOf(ReadTimeoutError);
  await vi.advanceTimersByTimeAsync(12001);
  await check;
  expect(load).toHaveBeenCalledTimes(1);
});
it("cancels without refreshing after leaving the workspace", async () => {
  const controller = new AbortController();
  const result = loadWorkspaceSession(async () => denied(), refresh, controller.signal);
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(refresh).not.toHaveBeenCalled();
});
