import { AUTH_UNAVAILABLE } from "./auth-availability";
import { readWithDeadline, ReadTimeoutError } from "./read-deadline";

export class SessionRejected extends Error {
  constructor() {
    super("Please sign in again to continue.");
  }
}

function unauthorized(value: unknown) {
  return (
    (value instanceof Response && value.status === 401) ||
    (value instanceof Error && value.message === "Unauthorized")
  );
}

type Refresh = () => Promise<{
  data: { session: unknown };
  error: { status?: number | undefined; name: string } | null;
}>;

// TanStack can deliver an HTTP error as a raw Response instead of throwing.
export async function loadWorkspaceSession<T extends { memberships: unknown[] }>(
  load: (signal: AbortSignal) => Promise<T | Response>,
  refresh: Refresh,
  parent: AbortSignal,
): Promise<T> {
  let phase = "summary";
  try {
    return await readWithDeadline(async (signal) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        signal.throwIfAborted();
        let result: T | Response;
        try {
          result = await load(signal);
        } catch (error) {
          if (!unauthorized(error)) throw error;
          result = new Response(null, { status: 401 });
        }
        signal.throwIfAborted();
        if (!unauthorized(result)) {
          if (result instanceof Response || !result || !Array.isArray(result.memberships)) {
            throw new Error("Could not verify your workspace. Try again.");
          }
          return result;
        }
        if (attempt) break;
        phase = "refresh";
        const { data, error } = await refresh();
        signal.throwIfAborted();
        if (error) {
          if (
            error.name === "AuthSessionMissingError" ||
            [400, 401, 403].includes(error.status ?? 0)
          )
            throw new SessionRejected();
          throw new Error(AUTH_UNAVAILABLE);
        }
        if (!data.session) throw new SessionRejected();
        phase = "recheck";
      }
      throw new SessionRejected();
    }, parent);
  } catch (error) {
    if (!parent.aborted)
      console.warn(
        "Workspace startup",
        phase,
        error instanceof SessionRejected
          ? "rejected"
          : error instanceof ReadTimeoutError
            ? "timeout"
            : "failed",
      );
    throw error;
  }
}
