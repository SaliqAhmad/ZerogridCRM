import { afterEach, expect, it, vi } from "vitest";
import { readWithDeadline } from "./read-deadline";

afterEach(() => vi.useRealTimers());

it("settles and clears the deadline when a read succeeds", async () => {
  vi.useFakeTimers();
  await expect(readWithDeadline(async () => "ready")).resolves.toBe("ready");
  expect(vi.getTimerCount()).toBe(0);
});

it("rejects and aborts a read even if its dependency stays pending", async () => {
  vi.useFakeTimers();
  let child: AbortSignal | undefined;
  const result = readWithDeadline(
    (signal) => {
      child = signal;
      return new Promise<never>(() => {});
    },
    undefined,
    100,
  );
  const failure = expect(result).rejects.toThrow("timed out");
  await vi.advanceTimersByTimeAsync(100);
  await failure;
  expect(child?.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it("propagates cancellation and ignores a later dependency completion", async () => {
  const parent = new AbortController();
  let finish!: (value: string) => void;
  const read = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const result = readWithDeadline(() => read, parent.signal);
  parent.abort(new Error("Navigation canceled"));
  finish("stale");
  await expect(result).rejects.toThrow("Navigation canceled");
});
