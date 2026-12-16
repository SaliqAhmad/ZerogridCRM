import { afterEach, expect, it, vi } from "vitest";
import {
  requestReadSignal,
  timedSupabaseFetch,
  withServerFunctionTiming,
} from "./server-timing.server";

afterEach(() => vi.unstubAllGlobals());

it("isolates concurrent request timings and preserves the response body and status", async () => {
  vi.stubGlobal("fetch", async () => {
    await Promise.resolve();
    return new Response("{}");
  });
  const signal = new AbortController().signal;
  const capture = (path: string) =>
    withServerFunctionTiming(async () => {
      await timedSupabaseFetch("https://fixture.invalid" + path);
      return new Response("unchanged", { status: 422 });
    }, signal);
  const [auth, data] = await Promise.all([capture("/auth/v1/user"), capture("/rest/v1/leads")]);
  expect(auth.headers.get("server-timing")).toMatch(
    /auth;dur=\d+;desc="1 calls", supabase;dur=0;desc="0 calls"/,
  );
  expect(data.headers.get("server-timing")).toMatch(
    /auth;dur=0;desc="0 calls", supabase;dur=\d+;desc="1 calls"/,
  );
  expect(data.status).toBe(422);
  expect(await data.text()).toBe("unchanged");
});

it("cancels obsolete upstream reads without cancelling unrelated work", async () => {
  const controller = new AbortController();
  const unrelated = requestReadSignal(5000);
  await withServerFunctionTiming(async () => {
    const upstream = requestReadSignal(5000);
    expect(upstream.aborted).toBe(false);
    controller.abort();
    expect(upstream.aborted).toBe(true);
    expect(unrelated.aborted).toBe(false);
    return new Response();
  }, controller.signal);
});
