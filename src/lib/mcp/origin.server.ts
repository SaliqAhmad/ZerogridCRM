import { parseAppUrl } from "@/lib/app-url";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function validateOriginCandidate(candidate: string, isProd: boolean): string | null {
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:") return parsed.origin;
    if (!isProd && parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname)) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Resolves the public origin for MCP & OAuth metadata endpoints.
 * Prefers the incoming forwarded/request origin so temporary Vercel preview
 * or production domains work immediately, and falls back to APP_URL.
 */
export function resolveMcpOrigin(request: Request): string {
  const isProd = process.env["NODE_ENV"] === "production";

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (forwardedHost) {
    const fromForwarded = validateOriginCandidate(`${forwardedProto}://${forwardedHost}`, isProd);
    if (fromForwarded) return fromForwarded;
  }

  const fromRequest = validateOriginCandidate(request.url, isProd);
  if (fromRequest) return fromRequest;

  return parseAppUrl(process.env["APP_URL"], isProd);
}
