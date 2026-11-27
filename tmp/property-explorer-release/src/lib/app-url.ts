/** Validate configuration without depending on browser or server globals. */
export function parseAppUrl(value: string | undefined, production: boolean): string {
  if (!value?.trim()) throw new Error("APP_URL must be configured for this environment");

  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("APP_URL must be an absolute application origin");
  }

  const local =
    url.hostname === "localhost" ||
    url.hostname.endsWith(".localhost") ||
    /^127(?:\.\d{1,3}){3}$/.test(url.hostname) ||
    url.hostname === "[::1]";
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && local && !production)) ||
    (local && production)
  ) {
    throw new Error(
      "APP_URL must be an HTTPS origin (HTTP loopback is allowed only in development)",
    );
  }
  return url.origin;
}
