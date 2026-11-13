import { afterEach, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import {
  loadEstimateHistory,
  requireSavedEstimateVersion,
  savedEstimateReady,
} from "./estimate-loading";

afterEach(() => vi.useRealTimers());
it("bounds even a history request stuck before fetch/auth middleware completes", async () => {
  vi.useFakeTimers();
  let requestSignal: AbortSignal | undefined;
  const result = loadEstimateHistory((signal) => {
    requestSignal = signal;
    return new Promise(() => {});
  }, new AbortController().signal);
  const assertion = expect(result).rejects.toThrow("Retry opening it; no new estimate is needed");
  await vi.advanceTimersByTimeAsync(20_000);
  await assertion;
  expect(requestSignal?.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
it("cancels obsolete reads and allows the newly saved version to load immediately", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = ["household-estimates", "org", "automatic-history", "household", 1];
  let oldSignal: AbortSignal | undefined;
  const old = client.fetchQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      loadEstimateHistory((requestSignal) => {
        oldSignal = requestSignal;
        return new Promise(() => {});
      }, signal),
  });
  const cancelled = expect(old).rejects.toBeDefined();
  await client.cancelQueries({ queryKey: key });
  await cancelled;
  expect(oldSignal?.aborted).toBe(true);
  await client.invalidateQueries({ queryKey: key });
  const latest = await client.fetchQuery({
    queryKey: key,
    queryFn: ({ signal }) => loadEstimateHistory(async () => ({ version: 2 }), signal),
  });
  expect(savedEstimateReady(latest.version, 2)).toBe(true);
  client.clear();
});
it("returns existing saved estimates without a delay and cleans up cancellation listeners", async () => {
  const signal = new AbortController().signal;
  const remove = vi.spyOn(signal, "removeEventListener");
  const saved = { version: 3 };
  await expect(loadEstimateHistory(async () => saved, signal)).resolves.toBe(saved);
  expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  expect(savedEstimateReady(saved.version, 2)).toBe(true);
  expect(savedEstimateReady(undefined, 2)).toBe(false);
  expect(savedEstimateReady(1, 2)).toBe(false);
  expect(() => requireSavedEstimateVersion(1, 2)).toThrow("Retry opening the saved estimate");
});
it("does not start a request after cancellation or swallow a genuine read failure", async () => {
  const controller = new AbortController();
  controller.abort();
  const read = vi.fn();
  await expect(loadEstimateHistory(read, controller.signal)).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(read).not.toHaveBeenCalled();
  await expect(
    loadEstimateHistory(async () => {
      throw new Error("History unavailable");
    }, new AbortController().signal),
  ).rejects.toThrow("History unavailable");
});
