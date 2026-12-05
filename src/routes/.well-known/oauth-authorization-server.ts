import { createFileRoute } from "@tanstack/react-router";
import { MCP_CORS_HEADERS, jsonResponse } from "@/lib/mcp/oauth.server";
import { resolveMcpOrigin } from "@/lib/mcp/origin.server";

export const Route = createFileRoute("/.well-known/oauth-authorization-server")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: MCP_CORS_HEADERS }),
      GET: async ({ request }) => {
        const origin = resolveMcpOrigin(request);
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
      },
    },
  },
});
