import { crmUuid } from "@/lib/validation";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import { apiKeySchema } from "@/lib/schemas";

export type ApiKey = {
  id: string;
  name: string;
  key_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
};

export const listApiKeys = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<ApiKey[]> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "api_keys.manage");

    const { data: rows, error } = await supabase
      .from("organization_api_keys")
      .select("id, name, key_prefix, last_used_at, revoked_at, created_at")
      .eq("org_id", data.orgId)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Could not load API keys");
    return (rows ?? []) as unknown as ApiKey[];
  });

export const createApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid(), key: apiKeySchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "api_keys.manage");

    const { randomBytes, createHash } = await import("node:crypto");
    const secret = randomBytes(24).toString("hex");
    const fullKey = `zerogrid_live_${secret}`;
    const keyHash = createHash("sha256").update(fullKey).digest("hex");

    const { error } = await supabase.from("organization_api_keys").insert({
      org_id: data.orgId,
      name: data.key.name,
      key_hash: keyHash,
      key_prefix: fullKey.slice(0, 16),
      created_by: userId,
    });
    if (error) throw new Error("Could not create the API key");

    return { key: fullKey };
  });

export const revokeApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid(), keyId: crmUuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "api_keys.manage");

    const { error } = await supabase
      .from("organization_api_keys")
      .update({ revoked_at: new Date().toISOString() })
      .eq("org_id", data.orgId)
      .eq("id", data.keyId)
      .is("revoked_at", null);
    if (error) throw new Error("Could not revoke the API key");
    return { ok: true };
  });
