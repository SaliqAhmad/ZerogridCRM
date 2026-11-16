import { crmUuid } from "@/lib/validation";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "./org.server";
import { crmReadClient } from "./record-access.server";
import { seesAllHouseholds } from "./household-sales";
import { bulkActionSchema } from "./bulk-actions";
export const bulkCrmAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => bulkActionSchema.parse(raw))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId);
    const admin = getSupabaseAdmin();
    const destructive = data.targets.some((t) => t.kind === "key") || data.action === "delete";
    if (destructive && access.role !== "admin")
      throw new Error("Administrator access required for permanent deletion.");
    if (data.targets.some((t) => t.kind === "lead") && !access.permissions.includes("leads.delete"))
      throw new Error("Missing required permission: leads.delete");
    if (
      data.targets.some((t) => t.kind === "household" || t.kind === "intake") &&
      (!access.permissions.includes("proposals.view") ||
        (!destructive && !access.permissions.includes("inbox.qualify")))
    )
      throw new Error("Estimate archive permission required.");
    const reader = await crmReadClient(supabase, userId, data.orgId);
    const items = [];
    for (const target of data.targets) {
      const table = {
        lead: "leads",
        household: "estimate_households",
        intake: "property_evaluation_intakes",
        key: "organization_api_keys",
      }[target.kind];
      const field =
        target.kind === "lead"
          ? "deleted_at"
          : target.kind === "key"
            ? "revoked_at"
            : "archived_at";
      if (target.kind === "household" || target.kind === "intake") {
        const visible = await reader
          .from(table)
          .select("id")
          .eq("org_id", data.orgId)
          .eq("id", target.id)
          .maybeSingle();
        if (visible.error || !visible.data)
          throw new Error("A selected estimate is unavailable or not assigned to you.");
      }
      const { data: row, error } = await admin
        .from(table)
        .select(field + (target.kind === "lead" ? ",assigned_to" : ""))
        .eq("org_id", data.orgId)
        .eq("id", target.id)
        .maybeSingle();
      if (error || !row) throw new Error("A selected record is unavailable. Refresh the list.");
      const record = row as unknown as Record<string, unknown>;
      if (target.kind === "lead" && !seesAllHouseholds(access) && record["assigned_to"] !== userId)
        throw new Error("A selected household is not assigned to you.");
      if (data.action === "delete" && !record[field])
        throw new Error("Archive estimates or revoke keys before deleting them.");
      if (data.action === "archive" && record[field])
        throw new Error("A selected record is already archived. Refresh the list.");
      if (data.action === "restore" && !record[field])
        throw new Error("A selected record is already active. Refresh the list.");
      items.push({
        ...target,
        expected: record[field] ?? null,
        owner: record["assigned_to"] ?? null,
      });
    }
    const { error } = await admin.rpc("crm_bulk_action", {
      p_org: data.orgId,
      p_actor: userId,
      p_action: data.action,
      p_items: items,
    });
    if (error)
      throw new Error(
        error.code === "PGRST202"
          ? "Apply migration 0027 to enable bulk actions and revoked-key deletion."
          : "The selection changed or the action could not be confirmed. Refresh before retrying.",
      );
    return { count: items.length };
  });

export const listArchivedLeads = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        page: z.number().int().min(1).default(1),
        preleads: z.boolean().default(false),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const access = await requireOrgMembership(
      context.supabase,
      context.userId,
      data.orgId,
      "leads.delete",
    );
    let q = getSupabaseAdmin()
      .from("leads")
      .select("id,name,address,assigned_to,deleted_at", { count: "exact" })
      .eq("org_id", data.orgId)
      .not("deleted_at", "is", null)
      .eq("is_prelead", data.preleads);
    if (!seesAllHouseholds(access)) q = q.eq("assigned_to", context.userId);
    const {
      data: rows,
      error,
      count,
    } = await q
      .order("deleted_at", { ascending: false })
      .order("id")
      .range((data.page - 1) * 25, data.page * 25 - 1);
    if (error) throw new Error("Could not load archived leads.");
    return { rows: rows ?? [], total: count ?? 0 };
  });
