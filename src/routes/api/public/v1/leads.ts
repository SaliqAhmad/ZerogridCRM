import { createFileRoute } from "@tanstack/react-router";
import { publicLeadSchema } from "@/lib/schemas";
import { normalizeSource } from "@/lib/lead-import";
import { findDuplicateLead } from "@/lib/lead-dedupe";

// Server-to-server API. Keys must never be embedded in browser code.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-api-key, idempotency-key, x-idempotency-key",
  "Access-Control-Max-Age": "86400",
};

const RATE_LIMIT_PER_MINUTE = 60;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,128}$/;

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
          const source = normalizeSource(lead.source, "inquiry");

          const existingId = await findDuplicateLead(admin, orgId, lead.email, lead.phone);
          if (existingId) {
            await admin.from("lead_activities").insert({
              org_id: orgId,
              lead_id: existingId,
              event_type: "api_duplicate",
              description: `Duplicate submission received via API (${source})`,
              metadata: { source },
            });
            const body = { id: existingId, duplicate: true };
            if (idempotencyKey) {
              await admin.from("api_idempotency_keys").insert({
                org_id: orgId,
                idempotency_key: idempotencyKey,
                lead_id: existingId,
                response: body,
              });
            }
            return json(body, 200);
          }

          const { data: inserted, error: insertError } = await admin
            .from("leads")
            .insert({
              org_id: orgId,
              name: lead.name,
              email: lead.email ? lead.email : null,
              phone: lead.phone ?? null,
              address: lead.address ?? null,
              service_type: lead.service_type,
              status: lead.status,
              source,
              estimated_value: lead.estimated_value ?? null,
              notes: lead.notes ?? null,
            })
            .select("id, created_at")
            .single();

          if (insertError || !inserted) {
            console.error("[servn] lead insert failed", insertError);
            return fail(500, "internal_error", "Could not save the lead");
          }

          const body = {
            id: inserted["id"] as string,
            created_at: inserted["created_at"] as string,
            duplicate: false,
          };

          await admin.from("lead_activities").insert({
            org_id: orgId,
            lead_id: body.id,
            event_type: "lead_created",
            description: `Lead created via API (${source})`,
            metadata: { source, api_key_id: apiKeyId },
          });

          if (idempotencyKey) {
            await admin.from("api_idempotency_keys").insert({
              org_id: orgId,
              idempotency_key: idempotencyKey,
              lead_id: body.id,
              response: body,
            });
          }

          return json(body, 201);
        } catch (error) {
          console.error("[servn] public lead endpoint error", error);
          return fail(500, "internal_error", "Something went wrong");
        }
      },
    },
  },
});
