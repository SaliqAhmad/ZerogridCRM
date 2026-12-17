import { createFileRoute } from "@tanstack/react-router";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { MCP_CORS_HEADERS, isAllowedRedirectUri, jsonResponse } from "@/lib/mcp/oauth.server";

const registerSchema = z.object({
  client_name: z.string().trim().min(1).max(120).optional(),
  redirect_uris: z.array(z.string().trim().min(1)).min(1).max(10),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  token_endpoint_auth_method: z.string().optional(),
});

export const Route = createFileRoute("/api/oauth/register")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: MCP_CORS_HEADERS }),
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonResponse(
            { error: "invalid_client_metadata", error_description: "Invalid JSON" },
            400,
          );
        }

        const parsed = registerSchema.safeParse(body);
        if (!parsed.success) {
          return jsonResponse(
            { error: "invalid_client_metadata", error_description: "Invalid registration payload" },
            400,
          );
        }

        const invalidUri = parsed.data.redirect_uris.find((uri) => !isAllowedRedirectUri(uri));
        if (invalidUri) {
          return jsonResponse(
            {
              error: "invalid_redirect_uri",
              error_description: "Redirect URIs must use HTTPS or localhost",
            },
            400,
          );
        }

        const clientId = `mcp_${randomUUID()}`;
        return jsonResponse(
          {
            client_id: clientId,
            client_id_issued_at: Math.floor(Date.now() / 1000),
            client_name: parsed.data.client_name ?? "Claude MCP Client",
            redirect_uris: parsed.data.redirect_uris,
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
          },
          201,
        );
      },
    },
  },
});
