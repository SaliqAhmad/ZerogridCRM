import { MCP_CORS_HEADERS, jsonResponse } from "@/lib/mcp/oauth.server";
import { resolveMcpOrigin } from "@/lib/mcp/origin.server";

/**
 * Handles OAuth 2.1 / RFC 9728 / RFC 8414 discovery endpoints directly in the
 * server entry because TanStack Router's file-route generator ignores `.well-known`.
 */
export function handleWellKnownOAuth(request: Request): Response | null {
  const { pathname } = new URL(request.url);
  const isProtectedResource =
    pathname === "/.well-known/oauth-protected-resource" ||
    pathname.startsWith("/.well-known/oauth-protected-resource/");
  const isAuthServer =
    pathname === "/.well-known/oauth-authorization-server" ||
    pathname.startsWith("/.well-known/oauth-authorization-server/") ||
    pathname === "/.well-known/openid-configuration";

  if (!isProtectedResource && !isAuthServer) {
    return null;
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  const origin = resolveMcpOrigin(request);

  if (isProtectedResource) {
    return jsonResponse({
      resource: `${origin}/api/mcp`,
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
      scopes_supported: ["crm:read", "crm:write"],
    });
  }

  return jsonResponse({
    issuer: origin,
    authorization_endpoint: `${origin}/auth/mcp-consent`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
    scopes_supported: ["crm:read", "crm:write"],
  });
}
