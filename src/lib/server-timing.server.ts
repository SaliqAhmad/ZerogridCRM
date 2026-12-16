import { AsyncLocalStorage } from "node:async_hooks";
import { readWithDeadline } from "./read-deadline";

type Timing = { count: number; duration: number };
type RequestTiming = { auth: Timing; data: Timing; signal: AbortSignal };
const timings = new AsyncLocalStorage<RequestTiming>();

/** Bound a request-specific upstream read to the caller's lifetime and its own deadline. */
export function requestReadSignal(timeout: number) {
  const deadline = AbortSignal.timeout(timeout);
  const caller = timings.getStore()?.signal;
  return caller ? AbortSignal.any([caller, deadline]) : deadline;
}

/** Includes Supabase network time and time to response headers. Parallel calls can overlap. */
export const timedSupabaseFetch: typeof fetch = async (input, init) => {
  const timing = timings.getStore();
  if (!timing) return fetch(input, init);
  const url = input instanceof Request ? input.url : String(input);
  const path = new URL(url).pathname;
  const bucket = path.startsWith("/auth/v1/") ? timing.auth : timing.data;
  const start = performance.now();
  try {
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (method !== "GET" && method !== "HEAD") return await fetch(input, init);
    const fetchSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const signal = fetchSignal ? AbortSignal.any([fetchSignal, timing.signal]) : timing.signal;
    if (path === "/auth/v1/user")
      return await readWithDeadline(
        (deadline) => fetch(input, { ...init, signal: deadline }),
        signal,
        8_000,
      );
    return await fetch(input, { ...init, signal });
  } finally {
    bucket.count += 1;
    bucket.duration += performance.now() - start;
  }
};

export async function withServerFunctionTiming(
  run: () => Promise<Response>,
  signal: AbortSignal,
): Promise<Response> {
  const timing = { auth: { count: 0, duration: 0 }, data: { count: 0, duration: 0 }, signal };
  const start = performance.now();
  const response = await timings.run(timing, run);
  const headers = new Headers(response.headers);
  headers.append(
    "Server-Timing",
    [
      `app;dur=${Math.round(performance.now() - start)}`,
      `auth;dur=${Math.round(timing.auth.duration)};desc="${timing.auth.count} calls"`,
      `supabase;dur=${Math.round(timing.data.duration)};desc="${timing.data.count} calls"`,
    ].join(", "),
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
