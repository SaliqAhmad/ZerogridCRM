/**
 * Admin-generated recovery links have no browser PKCE verifier and return an
 * implicit token fragment. Supabase rejects those callbacks on a PKCE client.
 * Only select that mode for a complete recovery callback on the reset page;
 * Supabase still validates the supplied credentials when initializing.
 */
export function authFlowForCallback(href?: string): "pkce" | "implicit" {
  if (!href) return "pkce";
  try {
    const url = new URL(href);
    const hash = new URLSearchParams(url.hash.slice(1));
    if (
      url.pathname.replace(/\/$/, "") === "/auth/reset-password" &&
      !url.searchParams.has("code") &&
      hash.get("type") === "recovery" &&
      hash.get("access_token") &&
      hash.get("refresh_token") &&
      hash.get("token_type") === "bearer"
    ) {
      return "implicit";
    }
  } catch {
    // Server rendering and malformed locations retain the standard flow.
  }
  return "pkce";
}
