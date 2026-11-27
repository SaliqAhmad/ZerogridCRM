/** Bound the complete history request, including client auth middleware.
 * Passing only a fetch AbortSignal does not bound a stalled middleware promise.
 */
export async function loadEstimateHistory<T>(
  read: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
  timeoutMs = 20_000,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: () => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    cancel = () => {
      controller.abort();
      reject(new DOMException("Estimate loading was cancelled", "AbortError"));
    };
    if (signal.aborted) cancel();
    else signal.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(() => {
      controller.abort();
      reject(
        new Error(
          "Loading the saved estimate took too long. Retry opening it; no new estimate is needed.",
        ),
      );
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      stopped,
      controller.signal.aborted ? stopped : read(controller.signal),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}

export function savedEstimateReady(
  latestVersion: number | undefined,
  expectedVersion: number | undefined,
) {
  return (
    latestVersion !== undefined &&
    (expectedVersion === undefined || latestVersion >= expectedVersion)
  );
}

export function requireSavedEstimateVersion(latestVersion: number, expectedVersion?: number) {
  if (!savedEstimateReady(latestVersion, expectedVersion))
    throw new Error(
      "The saved version is not available in this response yet. Retry opening the saved estimate.",
    );
}
