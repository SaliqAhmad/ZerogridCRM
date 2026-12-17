import { createFileRoute } from "@tanstack/react-router";
import {
  MCP_CORS_HEADERS,
  createUserSupabaseClient,
  jsonResponse,
  openAuthCode,
  verifyPkceS256,
} from "@/lib/mcp/oauth.server";

async function parseTokenBody(request: Request): Promise<Record<string, string>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const raw = (await request.json()) as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k, typeof v === "string" ? v : String(v ?? "")]),
    );
  }
  const text = await request.text();
  const params = new URLSearchParams(text);
  return Object.fromEntries(params.entries());
}

export const Route = createFileRoute("/api/oauth/token")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: MCP_CORS_HEADERS }),
      POST: async ({ request }) => {
        let params: Record<string, string>;
        try {
          params = await parseTokenBody(request);
        } catch {
          return jsonResponse({ error: "invalid_request", error_description: "Invalid body" }, 400);
        }

        const grantType = params["grant_type"];

        if (grantType === "authorization_code") {
          const code = params["code"] ?? "";
          const codeVerifier = params["code_verifier"] ?? "";
          const redirectUri = params["redirect_uri"] ?? "";
          const clientId = params["client_id"] ?? "";

          const payload = openAuthCode(code);
          if (!payload) {
            return jsonResponse(
              {
                error: "invalid_grant",
                error_description: "Authorization code is invalid or expired",
              },
              400,
            );
          }

          if (clientId && payload.client_id !== clientId) {
            return jsonResponse(
              { error: "invalid_grant", error_description: "client_id mismatch" },
              400,
            );
          }

          if (payload.redirect_uri !== redirectUri) {
            return jsonResponse(
              { error: "invalid_grant", error_description: "redirect_uri mismatch" },
              400,
            );
          }

          if (!verifyPkceS256(codeVerifier, payload.code_challenge)) {
            return jsonResponse(
              {
                error: "invalid_grant",
                error_description: "PKCE code_verifier verification failed",
              },
              400,
            );
          }

          return jsonResponse({
            access_token: payload.access_token,
            token_type: "Bearer",
            expires_in: 3600,
            refresh_token: payload.refresh_token,
            scope: "crm:read crm:write",
          });
        }

        if (grantType === "refresh_token") {
          const refreshToken = params["refresh_token"] ?? "";
          if (!refreshToken) {
            return jsonResponse(
              { error: "invalid_request", error_description: "Missing refresh_token" },
              400,
            );
          }

          const supabase = createUserSupabaseClient();
          const { data, error } = await supabase.auth.refreshSession({
            refresh_token: refreshToken,
          });
          if (error || !data.session) {
            return jsonResponse(
              { error: "invalid_grant", error_description: "Could not refresh session" },
              400,
            );
          }

          return jsonResponse({
            access_token: data.session.access_token,
            token_type: "Bearer",
            expires_in: data.session.expires_in ?? 3600,
            refresh_token: data.session.refresh_token,
            scope: "crm:read crm:write",
          });
        }

        return jsonResponse(
          {
            error: "unsupported_grant_type",
            error_description: "Supported: authorization_code, refresh_token",
          },
          400,
        );
      },
    },
  },
});
