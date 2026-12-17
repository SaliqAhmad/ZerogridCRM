export const STARTUP_READ_TIMEOUT_MS = 12_000;

export class ReadTimeoutError extends Error {
  constructor() {
    super("The request timed out. Check your connection and try again.");
  }
}

/** Bound a read even when a dependency does not consume its abort signal. */
export async function readWithDeadline<T>(
  read: (signal: AbortSignal) => Promise<T>,
  parent?: AbortSignal,
  timeoutMs = STARTUP_READ_TIMEOUT_MS,
): Promise<T> {
  parent?.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort(parent?.reason);
  parent?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => {
    controller.abort(new ReadTimeoutError());
  }, timeoutMs);
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(controller.signal.reason), {
      once: true,
    });
  });
  try {
    return await Promise.race([read(controller.signal), aborted]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", cancel);
  }
}
