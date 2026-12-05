import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const MCP_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-session-id, mcp-protocol-version",
  "Access-Control-Expose-Headers": "mcp-session-id",
  "Access-Control-Max-Age": "86400",
};

const CODE_TTL_MS = 120_000;
const PKCE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;

let ephemeralDevSecret: Buffer | null = null;

function getOAuthSecretKey(): Buffer {
  const configured =
    process.env["MCP_OAUTH_SECRET"]?.trim() || process.env["CRON_SECRET"]?.trim();
  if (configured) {
    return createHash("sha256").update(configured).digest();
  }
  if (process.env["NODE_ENV"] === "production") {
    throw new Error("MCP_OAUTH_SECRET (or CRON_SECRET) must be configured in production");
  }
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = randomBytes(32);
  }
  return ephemeralDevSecret;
}

export function createUserSupabaseClient(accessToken?: string): SupabaseClient {
  const url = process.env["SUPABASE_URL"];
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_ANON_KEY"] ?? "";
  if (!url || !key) {
    throw new Error("Missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(accessToken
      ? { global: { headers: { Authorization: `Bearer ${accessToken}` } } }
      : {}),
  });
}

export type AuthCodePayload = {
  access_token: string;
  refresh_token: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: "S256";
  exp: number;
};

export function sealAuthCode(payload: Omit<AuthCodePayload, "exp">): string {
  const key = getOAuthSecretKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const fullPayload: AuthCodePayload = {
    ...payload,
    exp: Date.now() + CODE_TTL_MS,
  };
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(fullPayload), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function openAuthCode(code: string): AuthCodePayload | null {
  try {
    const raw = Buffer.from(code, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const key = getOAuthSecretKey();
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const json = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(json) as Partial<AuthCodePayload>;
    if (
      typeof parsed.access_token !== "string" ||
      typeof parsed.refresh_token !== "string" ||
      typeof parsed.client_id !== "string" ||
      typeof parsed.redirect_uri !== "string" ||
      typeof parsed.code_challenge !== "string" ||
      parsed.code_challenge_method !== "S256" ||
      typeof parsed.exp !== "number" ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return parsed as AuthCodePayload;
  } catch {
    return null;
  }
}

export function verifyPkceS256(codeVerifier: string, codeChallenge: string): boolean {
  if (!PKCE_VERIFIER_RE.test(codeVerifier)) return false;
  const computed = createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(codeChallenge, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isAllowedRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...MCP_CORS_HEADERS,
      ...extraHeaders,
    },
  });
}
