import { createHash } from "node:crypto";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCrmMcpServer } from "./crm-mcp.server";
import {
  isAllowedRedirectUri,
  openAuthCode,
  sealAuthCode,
  verifyPkceS256,
} from "./oauth.server";
import { resolveMcpOrigin } from "./origin.server";
import { handleWellKnownOAuth } from "./well-known.server";

describe("MCP OAuth & origin helpers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("resolves forwarded HTTPS origin for temporary Vercel domains", () => {
    vi.stubEnv("NODE_ENV", "production");
    const req = new Request("http://internal.local/api/mcp", {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "zerogrid-crm-git-dev.vercel.app",
      },
    });
    expect(resolveMcpOrigin(req)).toBe("https://zerogrid-crm-git-dev.vercel.app");
  });

  it("rejects non-HTTPS forwarded hosts in production and falls back to APP_URL", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://zerogrid-crm.vercel.app");
    const req = new Request("http://insecure.example/api/mcp", {
      headers: {
        "x-forwarded-proto": "http",
        "x-forwarded-host": "insecure.example",
      },
    });
    expect(resolveMcpOrigin(req)).toBe("https://zerogrid-crm.vercel.app");
  });

  it("seals and opens PKCE authorization codes and rejects expired or tampered codes", () => {
    vi.stubEnv("MCP_OAUTH_SECRET", "test-mcp-secret-at-least-32-chars-long");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));

    const code = sealAuthCode({
      access_token: "sb-access-token",
      refresh_token: "sb-refresh-token",
      client_id: "mcp_client_1",
      redirect_uri: "https://claude.ai/api/mcp/auth_callback",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
    });

    const opened = openAuthCode(code);
    expect(opened?.access_token).toBe("sb-access-token");
    expect(opened?.client_id).toBe("mcp_client_1");

    expect(openAuthCode(`${code}tampered`)).toBeNull();

    vi.advanceTimersByTime(121_000);
    expect(openAuthCode(code)).toBeNull();
  });

  it("verifies PKCE S256 code_verifier against code_challenge", () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = createHash("sha256").update(verifier, "ascii").digest("base64url");

    expect(verifyPkceS256(verifier, challenge)).toBe(true);
    expect(verifyPkceS256(`${verifier}x`, challenge)).toBe(false);
    expect(verifyPkceS256("too-short", challenge)).toBe(false);
  });

  it("validates OAuth redirect URIs", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("http://localhost:6274/oauth/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1:8080/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://evil.example.com/callback")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
  });

  it("serves OAuth protected-resource and authorization-server metadata for .well-known paths", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const prRes = handleWellKnownOAuth(
      new Request("https://zerogrid-crm.vercel.app/.well-known/oauth-protected-resource/api/mcp"),
    );
    expect(prRes?.status).toBe(200);
    expect(await prRes?.json()).toMatchObject({
      resource: "https://zerogrid-crm.vercel.app/api/mcp",
      authorization_servers: ["https://zerogrid-crm.vercel.app"],
    });

    const asRes = handleWellKnownOAuth(
      new Request("https://zerogrid-crm.vercel.app/.well-known/oauth-authorization-server"),
    );
    expect(asRes?.status).toBe(200);
    expect(await asRes?.json()).toMatchObject({
      issuer: "https://zerogrid-crm.vercel.app",
      authorization_endpoint: "https://zerogrid-crm.vercel.app/auth/mcp-consent",
      token_endpoint: "https://zerogrid-crm.vercel.app/api/oauth/token",
      registration_endpoint: "https://zerogrid-crm.vercel.app/api/oauth/register",
    });

    expect(
      handleWellKnownOAuth(new Request("https://zerogrid-crm.vercel.app/api/mcp")),
    ).toBeNull();
  });

  it("exposes the CRM tools without any delete tools", async () => {
    const fakeSupabase = {} as SupabaseClient;

    async function callMcp(body: unknown) {
      const server = createCrmMcpServer(fakeSupabase, "user-1", "user@example.com");
      const transport = new WebStandardStreamableHTTPServerTransport({
        enableJsonResponse: true,
      });
      await server.connect(transport);
      try {
        return await transport.handleRequest(
          new Request("https://zerogrid-crm.vercel.app/api/mcp", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              accept: "application/json, text/event-stream",
            },
            body: JSON.stringify(body),
          }),
        );
      } finally {
        await transport.close();
        await server.close();
      }
    }

    const initResponse = await callMcp({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" },
      },
    });
    expect(initResponse.status).toBe(200);

    const listResponse = await callMcp({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: {},
    });
    expect(listResponse.status).toBe(200);
    const body = (await listResponse.json()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const names = (body.result?.tools ?? []).map((t) => t.name).sort();
    expect(names).toEqual([
      "add_task",
      "list_task_assignees",
      "list_tasks",
      "list_workspaces",
      "search_contacts",
      "update_task",
    ]);
    expect(names.some((name) => name.includes("delete"))).toBe(false);
  });
});
