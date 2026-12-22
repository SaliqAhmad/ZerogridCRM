import { describe, expect, it, vi } from "vitest";
import { EntrySessionUnavailable, readEntrySession } from "./entry-session";
import { STARTUP_READ_TIMEOUT_MS } from "./read-deadline";

const session = { user: { id: "synthetic" } };
const successful = { data: { session }, error: null };
const missing = { data: { session: null }, error: { name: "AuthSessionMissingError" } };
const unavailable = {
  data: { session: null },
  error: { name: "AuthRetryableFetchError", status: 503 },
};

describe("initial protected-route session", () => {
  it("reads once for an active or missing session", async () => {
    for (const answer of [successful, missing]) {
      const read = vi.fn().mockResolvedValue(answer);
      expect(await readEntrySession(read, new AbortController().signal)).toEqual(
        answer.data.session,
      );
      expect(read).toHaveBeenCalledTimes(1);
    }
  });
  it("recovers once from a returned or thrown temporary failure", async () => {
    for (const read of [
      vi.fn().mockResolvedValueOnce(unavailable),
      vi.fn().mockRejectedValueOnce(unavailable.error),
    ]) {
      read.mockResolvedValueOnce(successful);
      await expect(readEntrySession(read, new AbortController().signal)).resolves.toEqual(session);
      expect(read).toHaveBeenCalledTimes(2);
    }
  });
  it("does not turn a continuing outage into sign-out", async () => {
    const read = vi.fn().mockResolvedValue(unavailable);
    await expect(readEntrySession(read, new AbortController().signal)).rejects.toBeInstanceOf(
      EntrySessionUnavailable,
    );
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("does not retry unrelated errors or retry a definite expired session", async () => {
    const unexpected = new Error("Unrelated");
    const failed = vi.fn().mockRejectedValue(unexpected);
    await expect(readEntrySession(failed, new AbortController().signal)).rejects.toBe(unexpected);
    expect(failed).toHaveBeenCalledTimes(1);
    const expired = vi.fn().mockResolvedValue({
      data: { session: null },
      error: { name: "AuthApiError", code: "refresh_token_not_found" },
    });
    await expect(readEntrySession(expired, new AbortController().signal)).resolves.toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  });
  it("bounds both attempts with one deadline and honors navigation cancellation", async () => {
    vi.useFakeTimers();
    try {
      const read = vi
        .fn()
        .mockResolvedValueOnce(unavailable)
        .mockImplementationOnce(() => new Promise(() => {}));
      const pending = expect(
        readEntrySession(read, new AbortController().signal),
      ).rejects.toBeInstanceOf(EntrySessionUnavailable);
      await vi.advanceTimersByTimeAsync(STARTUP_READ_TIMEOUT_MS);
      await pending;
      expect(read).toHaveBeenCalledTimes(2);
      const controller = new AbortController();
      const cancelled = expect(
        readEntrySession(() => new Promise(() => {}), controller.signal),
      ).rejects.toMatchObject({ name: "AbortError" });
      controller.abort();
      await cancelled;
    } finally {
      vi.useRealTimers();
    }
  });
});
