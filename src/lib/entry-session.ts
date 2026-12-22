import { readWithDeadline, ReadTimeoutError } from "./read-deadline";

export class EntrySessionUnavailable extends Error {
  constructor() {
    super("The CRM couldn’t check your sign-in. Try again.");
  }
}

type SessionError = { name: string; status?: number | undefined; code?: string | undefined };
type ReadSession<T> = () => Promise<{ data: { session: T | null }; error: SessionError | null }>;

function temporaryAuthFailure(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const status = "status" in error ? error.status : undefined;
  return (
    ("name" in error && error.name === "AuthRetryableFetchError") ||
    (typeof status === "number" && (status === 0 || status >= 500))
  );
}

function definitiveMissing(error: SessionError) {
  return (
    error.name === "AuthSessionMissingError" ||
    error.code === "session_not_found" ||
    error.code === "refresh_token_not_found"
  );
}

/** One retry for an early transport failure, inside the original total deadline. */
export async function readEntrySession<T>(
  read: ReadSession<T>,
  parent: AbortSignal,
): Promise<T | null> {
  try {
    return await readWithDeadline(async (signal) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        signal.throwIfAborted();
        try {
          const { data, error } = await read();
          signal.throwIfAborted();
          if (!error) return data.session;
          if (definitiveMissing(error)) return null;
          throw error;
        } catch (error) {
          signal.throwIfAborted();
          if (!temporaryAuthFailure(error)) throw error;
          if (attempt === 1) throw new EntrySessionUnavailable();
        }
      }
      throw new EntrySessionUnavailable();
    }, parent);
  } catch (error) {
    if (!parent.aborted && error instanceof ReadTimeoutError) throw new EntrySessionUnavailable();
    throw error;
  }
}
