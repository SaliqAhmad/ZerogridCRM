import { resolveHouseholdAssignmentParcels } from "./parcels.server";
import type { ParcelFeature } from "./parcels";
import { loadActivityProfiles, activityActorProfile } from "./activity-actors.server";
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
    const inquiries = data.targets.filter((target) => target.kind === "inquiry");
    if (inquiries.length) {
      if (
        !access.permissions.includes("inbox.view") ||
        !access.permissions.includes("leads.delete")
      )
        throw new Error("Permission to delete incoming inquiries is required.");

      // Recheck placement in the update itself in case an inquiry was moved to Leads.
      let update = admin
        .from("leads")
        .update({
          deleted_at: new Date().toISOString(),
          ...(data.archiveReason ? { lost_reason: data.archiveReason } : {}),
        })
        .eq("org_id", data.orgId)
        .eq("is_prelead", true)
        .is("deleted_at", null)
        .in(
          "id",
          inquiries.map(({ id }) => id),
        );
      if (!seesAllHouseholds(access)) update = update.eq("assigned_to", userId);
      const { data: removed, error } = await update.select("id");
      if (error) throw new Error("Could not delete the selected inquiries. Try again.");
      if (!removed?.length)
        throw new Error("The selected inquiries are no longer available. Refresh the list.");

      await admin.from("audit_log").insert(
        removed.map(({ id }) => ({
          org_id: data.orgId,
          actor_id: userId,
          action: "crm.bulk_archive",
          target_table: "lead",
          target_id: id,
          metadata: { source: "incoming_inquiries" },
        })),
      );
      return { count: removed.length };
    }
    if (
      data.targets.some((t) => t.kind === "key") &&
      !access.permissions.includes("api_keys.manage")
    )
      throw new Error("Workspace Developer access required.");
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
      if (target.kind === "inquiry") continue;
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
      .select(
        "id,name,address,assigned_to,deleted_at,lost_reason,email,phone,outreach_status,property_key,property_unit,is_prelead,source,notes,created_at",
        { count: "exact" },
      )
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
    const [profiles, propertyParcels] = await Promise.all([
      loadActivityProfiles(
        getSupabaseAdmin(),
        (rows ?? []).map((row) => row.assigned_to),
      ),
      data.preleads
        ? resolveHouseholdAssignmentParcels(
            (rows ?? []).flatMap((row) => (row.property_key ? [row.property_key] : [])),
            true,
          ).catch(() => new Map<string, ParcelFeature>())
        : new Map<string, ParcelFeature>(),
    ]);
    return {
      rows: (rows ?? []).map((row) => ({
        ...row,
        propertyOwner:
          propertyParcels.get(row.property_key ?? "")?.properties.owner?.trim() || null,
        owner: activityActorProfile(profiles, row.assigned_to, "Unassigned"),
      })),
      total: count ?? 0,
    };
  });

export const deleteArchivedPreLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        ids: z.array(crmUuid()).min(1).max(100),
        preleads: z.boolean().default(true),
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
    if (access.role !== "admin") {
      throw new Error("Administrator access required for permanent deletion.");
    }
    const ids = [...new Set(data.ids)];
    let q = getSupabaseAdmin()
      .from("leads")
      .delete({ count: "exact" })
      .eq("org_id", data.orgId)
      .eq("is_prelead", data.preleads)
      .not("deleted_at", "is", null)
      .in("id", ids);
    if (!seesAllHouseholds(access)) q = q.eq("assigned_to", context.userId);
    const { error, count } = await q;
    if (error) throw new Error("Could not permanently delete the selected archived records.");
    return { count: count ?? 0 };
  });
