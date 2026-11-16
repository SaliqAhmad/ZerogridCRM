import { crmUuid } from "@/lib/validation";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { createServerFn } from "@tanstack/react-start";
import { loadActivityProfiles, activityActorProfile } from "@/lib/activity-actors.server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import { orgSettingsSchema, type OrgTheme } from "@/lib/schemas";
import { resolveOrgTheme } from "@/lib/theme";
import { mergeBrandingTheme } from "@/lib/branding-theme";

export const getOrgSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "admin");
    const { data: org, error } = await getSupabaseAdmin()
      .from("organizations")
      .select("name, slug, logo_url, theme")
      .eq("id", data.orgId)
      .maybeSingle();

    if (error) {
      const fallback = await getSupabaseAdmin()
        .from("organizations")
        .select("name, slug, logo_url")
        .eq("id", data.orgId)
        .maybeSingle();
      if (fallback.error || !fallback.data) throw new Error("Could not load settings");
      const slug = fallback.data["slug"] as string;
      return {
        name: fallback.data["name"] as string,
        slug,
        logo_url: (fallback.data["logo_url"] as string | null) ?? "",
        theme: resolveOrgTheme(null, slug),
      };
    }

    if (!org) throw new Error("Could not load settings");
    const slug = org["slug"] as string;
    const rawTheme = (org["theme"] as OrgTheme | null) ?? null;
    return {
      name: org["name"] as string,
      slug,
      logo_url: (org["logo_url"] as string | null) ?? "",
      theme: resolveOrgTheme(rawTheme, slug),
    };
  });

export const updateOrgSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), settings: orgSettingsSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "admin");
    const updatePayload: Record<string, unknown> = {
      name: data.settings.name,
      logo_url: data.settings.logo_url || null,
    };
    if (data.settings["theme"] !== undefined) {
      const { data: current, error: themeError } = await getSupabaseAdmin()
        .from("organizations")
        .select("theme")
        .eq("id", data.orgId)
        .maybeSingle();
      if (themeError && themeError.code !== "42703" && themeError.code !== "PGRST204") {
        throw new Error("Could not load existing organization settings");
      }
      if (!themeError) {
        if (!current) throw new Error("Organization not found");
        updatePayload["theme"] = mergeBrandingTheme(
          (current["theme"] as Record<string, unknown> | null) ?? null,
          data.settings["theme"],
        );
      }
    }
    const { error } = await getSupabaseAdmin()
      .from("organizations")
      .update(updatePayload)
      .eq("id", data.orgId);
    if (error) {
      // If theme column does not exist yet, try updating without theme so name/logo still save
      if (/theme|does not exist/i.test(error.message)) {
        const { error: retryError } = await getSupabaseAdmin()
          .from("organizations")
          .update({ name: data.settings.name, logo_url: data.settings.logo_url || null })
          .eq("id", data.orgId);
        if (retryError) throw new Error("Could not save settings");
        return { ok: true };
      }
      throw new Error("Could not save settings");
    }
    return { ok: true };
  });

export type AuditEntry = {
  id: string;
  action: string;
  actor: string;
  avatarPath: string | null;
  metadata: Record<string, string>;
  created_at: string;
};

export const listAuditLog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), page: z.number().int().min(1).default(1) }).parse(input),
  )
  .handler(async ({ data, context }): Promise<{ entries: AuditEntry[]; hasMore: boolean }> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "admin");
    const size = 25;
    const from = (data.page - 1) * size;
    const { data: rows, error } = await supabase
      .from("audit_log")
      .select("id, action, actor_id, metadata, created_at")
      .eq("org_id", data.orgId)
      .order("created_at", { ascending: false })
      .range(from, from + size);
    if (error) throw new Error("Could not load the audit log");

    const list = rows ?? [];
    const profiles = await loadActivityProfiles(
      supabase,
      list.map((r) => r.actor_id),
    );
    return {
      entries: list.slice(0, size).map((r) => {
        const actor = activityActorProfile(profiles, r["actor_id"] as string | null);
        return {
          id: r["id"] as string,
          action: r["action"] as string,
          actor: actor.name,
          avatarPath: actor.avatarPath,
          metadata: Object.fromEntries(
            Object.entries((r["metadata"] as Record<string, unknown>) ?? {}).map(([k, v]) => [
              k,
              typeof v === "string" ? v : JSON.stringify(v),
            ]),
          ),
          created_at: r["created_at"] as string,
        };
      }),
      hasMore: list.length > size,
    };
  });
