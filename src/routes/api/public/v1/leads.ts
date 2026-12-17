import { createFileRoute } from "@tanstack/react-router";
import { publicLeadSchema } from "@/lib/schemas";
import { normalizeSource } from "@/lib/lead-import";
import { saveWebsiteInquiry } from "@/lib/lead-dedupe";

// Server-to-server API. Keys must never be embedded in browser code.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-api-key, idempotency-key, x-idempotency-key",
  "Access-Control-Max-Age": "86400",
};

const RATE_LIMIT_PER_MINUTE = 60;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,128}$/;
const INTAKE_SOURCE = "website";

type ErrorCode =
  | "missing_api_key"
  | "invalid_api_key"
  | "rate_limited"
  | "invalid_idempotency_key"
  | "invalid_json"
  | "validation_failed"
  | "internal_error";

function json(body: unknown, status: number, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS, ...extra },
  });
}

function fail(
  status: number,
  code: ErrorCode,
  message: string,
  extra?: { fields?: unknown; headers?: Record<string, string> },
) {
  return json(
    { error: { code, message, ...(extra?.fields ? { fields: extra.fields } : {}) } },
    status,
    extra?.headers,
  );
}

export const Route = createFileRoute("/api/public/v1/leads")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      POST: async ({ request }) => {
        try {
          const apiKey = request.headers.get("x-api-key")?.trim();
          if (!apiKey) return fail(401, "missing_api_key", "Send your key in the x-api-key header");

          const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
          const admin = getSupabaseAdmin();

          const { createHash } = await import("node:crypto");
          const keyHash = createHash("sha256").update(apiKey).digest("hex");

          const { data: keyRecord, error: resolveError } = await admin
            .from("organization_api_keys")
            .update({ last_used_at: new Date().toISOString() })
            .eq("key_hash", keyHash)
            .is("revoked_at", null)
            .select("id, org_id, organizations!inner(status)")
            .eq("organizations.status", "active")
            .maybeSingle();

          if (resolveError || !keyRecord)
            return fail(401, "invalid_api_key", "The API key is invalid or revoked");

          const apiKeyId = keyRecord.id as string;
          const orgId = keyRecord.org_id as string;

          const { data: allowed, error: rateLimitError } = await admin.rpc("check_rate_limit", {
            _api_key_id: apiKeyId,
            _limit: RATE_LIMIT_PER_MINUTE,
          });
          if (rateLimitError || typeof allowed !== "boolean") {
            return fail(
              503,
              "internal_error",
              "Request throttling is temporarily unavailable. Try again later.",
            );
          }
          if (allowed === false) {
            return fail(
              429,
              "rate_limited",
              `Limit is ${RATE_LIMIT_PER_MINUTE} requests per minute`,
              {
                headers: { "Retry-After": "60" },
              },
            );
          }

          const idempotencyKey = (
            request.headers.get("x-idempotency-key") ?? request.headers.get("idempotency-key")
          )?.trim();
          if (idempotencyKey) {
            if (!IDEMPOTENCY_KEY.test(idempotencyKey)) {
              return fail(
                400,
                "invalid_idempotency_key",
                "Use 8–128 letters, digits, '.', '_', ':' or '-'",
              );
            }
            const { data: prior } = await admin
              .from("api_idempotency_keys")
              .select("response")
              .eq("org_id", orgId)
              .eq("idempotency_key", idempotencyKey)
              .maybeSingle();
            if (prior) return json(prior["response"], 200, { "Idempotent-Replayed": "true" });
          }

          let payload: unknown;
          try {
            payload = await request.json();
          } catch {
            return fail(400, "invalid_json", "Body must be valid JSON");
          }

          const parsed = publicLeadSchema.safeParse(payload);
          if (!parsed.success) {
            return fail(400, "validation_failed", "Some fields are invalid", {
              fields: parsed.error.flatten().fieldErrors,
            });
          }
          const lead = parsed.data;
          const submittedSource = normalizeSource(lead.source, "");
          const campaign =
            submittedSource && submittedSource !== INTAKE_SOURCE ? submittedSource : null;
          const { data: result, error } = await saveWebsiteInquiry(
            admin,
            orgId,
            apiKeyId,
            lead,
            campaign,
            idempotencyKey || null,
          );
          if (error?.code === "PGRST202") {
            return fail(503, "internal_error", "Website intake is temporarily unavailable.");
          }
          if (error || !result?.body || (result.status !== 200 && result.status !== 201)) {
            console.error("[zerogrid] website intake failed", error?.code);
            return fail(500, "internal_error", "Could not save the lead");
          }
          return json(
            result.body,
            result.status,
            result.replayed ? { "Idempotent-Replayed": "true" } : {},
          );
        } catch (error) {
          console.error("[zerogrid] public lead endpoint error", error);
          return fail(500, "internal_error", "Something went wrong");
        }
      },
    },
  },
});
