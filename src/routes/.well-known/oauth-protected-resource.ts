import { createFileRoute } from "@tanstack/react-router";
import { MCP_CORS_HEADERS, jsonResponse } from "@/lib/mcp/oauth.server";
import { resolveMcpOrigin } from "@/lib/mcp/origin.server";

export const Route = createFileRoute("/.well-known/oauth-protected-resource")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: MCP_CORS_HEADERS }),
      GET: async ({ request }) => {
        const origin = resolveMcpOrigin(request);
        return jsonResponse({
          resource: `${origin}/api/mcp`,
          authorization_servers: [origin],
          bearer_methods_supported: ["header"],
          scopes_supported: ["crm:read", "crm:write"],
        });
      },
    },
  },
});
