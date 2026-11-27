/** Turn common transport and backend errors into copy people can act on. */
export function userErrorMessage(error: unknown, fallback: string): string {
  const message =
    typeof error === "string"
      ? error.trim()
      : error &&
          typeof error === "object" &&
          "message" in error &&
          typeof error.message === "string"
        ? error.message.trim()
        : "";

  if (
    /unauthenticated|jwt expired|invalid jwt|authentication required|not authenticated/i.test(
      message,
    )
  )
    return "Your session may have expired. Sign in again and try once more.";
  if (/row.level security|permission denied|missing required permission|\b42501\b/i.test(message))
    return "Your workspace permissions don’t allow this action. Contact a workspace admin if you need access.";
  if (
    /failed to fetch|networkerror|network request failed|load failed|timed? out|timeout/i.test(
      message,
    )
  )
    return "We couldn’t reach the server. Check your connection and try again.";

  if (
    !message ||
    message.length > 240 ||
    /^[{[]/.test(message) ||
    /\b(?:PGRST\d+|Supabase|Postgres|TypeError|SyntaxError|ReferenceError|VITE_[A-Z_]+)\b|\b(?:relation|column) .* does not exist|violates .*constraint|\n\s*at\s/i.test(
      message,
    )
  )
    return fallback;

  return message;
}
