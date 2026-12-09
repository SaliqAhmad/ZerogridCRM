import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createFileRoute } from "@tanstack/react-router";
import { createCrmMcpServer } from "@/lib/mcp/crm-mcp.server";
import {
  MCP_CORS_HEADERS,
  createUserSupabaseClient,
  jsonResponse,
} from "@/lib/mcp/oauth.server";
import { resolveMcpOrigin } from "@/lib/mcp/origin.server";

function unauthorizedResponse(request: Request) {
  const origin = resolveMcpOrigin(request);
  return jsonResponse(
    { error: "unauthorized", error_description: "Bearer token required" },
    401,
    {
      "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
    },
  );
}

async function handleMcpRequest(request: Request): Promise<Response> {
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return unauthorizedResponse(request);
  }

  const supabase = createUserSupabaseClient(token);
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return unauthorizedResponse(request);
  }

  const server = createCrmMcpServer(supabase, data.user.id, data.user.email ?? "");
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(MCP_CORS_HEADERS)) {
      if (!headers.has(key)) headers.set(key, value);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } finally {
    await transport.close();
    await server.close();
  }
}

export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: MCP_CORS_HEADERS }),
      GET: async ({ request }) => handleMcpRequest(request),
      POST: async ({ request }) => handleMcpRequest(request),
      DELETE: async ({ request }) => handleMcpRequest(request),
    },
  },
});
