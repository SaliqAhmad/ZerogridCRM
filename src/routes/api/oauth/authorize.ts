import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  MCP_CORS_HEADERS,
  createUserSupabaseClient,
  isAllowedRedirectUri,
  jsonResponse,
  sealAuthCode,
} from "@/lib/mcp/oauth.server";

const authorizeSchema = z.object({
  access_token: z.string().min(10),
  refresh_token: z.string().min(4),
  client_id: z.string().trim().min(1).max(200),
  redirect_uri: z.string().trim().min(1),
  code_challenge: z.string().trim().min(43).max(128),
  code_challenge_method: z.literal("S256"),
  state: z.string().max(500).optional(),
});

export const Route = createFileRoute("/api/oauth/authorize")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: MCP_CORS_HEADERS }),
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ error: "invalid_request", error_description: "Invalid JSON" }, 400);
        }

        const parsed = authorizeSchema.safeParse(body);
        if (!parsed.success) {
          return jsonResponse(
            { error: "invalid_request", error_description: "Missing or invalid OAuth parameters" },
            400,
          );
        }

        const {
          access_token,
          refresh_token,
          client_id,
          redirect_uri,
          code_challenge,
          code_challenge_method,
          state,
        } = parsed.data;

        if (!isAllowedRedirectUri(redirect_uri)) {
          return jsonResponse(
            { error: "invalid_request", error_description: "Disallowed redirect_uri" },
            400,
          );
        }

        const supabase = createUserSupabaseClient(access_token);
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError || !userData.user) {
          return jsonResponse(
            { error: "access_denied", error_description: "Invalid or expired CRM session" },
            401,
          );
        }

        const code = sealAuthCode({
          access_token,
          refresh_token,
          client_id,
          redirect_uri,
          code_challenge,
          code_challenge_method,
        });

        const redirectUrl = new URL(redirect_uri);
        redirectUrl.searchParams.set("code", code);
        if (state) redirectUrl.searchParams.set("state", state);

        return jsonResponse({ redirect_to: redirectUrl.toString() });
      },
    },
  },
});
