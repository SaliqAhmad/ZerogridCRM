import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "./org.server";
import { crmReadClient, requireLeadRecord } from "./record-access.server";
import { OUTREACH_STATUSES, seesAllHouseholds } from "./household-sales";
import { fetchParcels } from "./parcels.server";
import { unitKey, isMultifamily } from "./household-estimates";
import { getUserRoleAndPermissions } from "./roles.server";
import { loadActivityProfiles, activityActorProfile } from "./activity-actors.server";
const org = z.object({ orgId: z.string().uuid() });
export const listSalesHouseholds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) =>
    org
      .extend({
        page: z.number().int().min(1).default(1),
        owner: z.string().uuid().optional(),
        search: z.string().max(100).default(""),
        status: z.enum([...OUTREACH_STATUSES, "converted"]).optional(),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const access = await requireOrgMembership(
      context.supabase,
      context.userId,
      data.orgId,
      "inbox.view",
    );
    await crmReadClient(context.supabase, context.userId, data.orgId);
    let q = context.supabase
      .from("leads")
      .select(
        "id,name,address,email,phone,assigned_to,outreach_status,is_prelead,property_key,property_unit,created_at",
        { count: "exact" },
      )
      .eq("org_id", data.orgId)
      .is("deleted_at", null);
    if (!seesAllHouseholds(access)) q = q.eq("assigned_to", context.userId);
    else if (data.owner) q = q.eq("assigned_to", data.owner);
    if (data.status === "converted") q = q.eq("is_prelead", false);
    else if (data.status) q = q.eq("outreach_status", data.status);
    if (data.search) {
      const pattern = `%${data.search.replace(/[\\%_]/g, "\\$&")}%`;
      const quoted = `"${pattern.replace(/[\\"]/g, "\\$&")}"`;
      q = q.or(`name.ilike.${quoted},address.ilike.${quoted}`);
    }
    const result = await q
      .order("created_at", { ascending: false })
      .order("id")
      .range((data.page - 1) * 25, data.page * 25 - 1);
    if (result.error?.code === "42703" || result.error?.code === "PGRST204")
      return { unavailable: true, rows: [], total: 0 };
    if (result.error) throw new Error("Could not load assigned households.");
    const profiles = await loadActivityProfiles(
      getSupabaseAdmin(),
      (result.data ?? []).map((r) => r.assigned_to),
    );
    return {
      unavailable: false,
      total: result.count ?? 0,
      rows: (result.data ?? []).map((r) => ({
        ...r,
        owner: activityActorProfile(profiles, r.assigned_to, "Unassigned"),
      })),
    };
  });
export const assignSalesHouseholds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) =>
    org
      .extend({
        owner: z.string().uuid(),
        leadIds: z.array(z.string().uuid()).max(100).default([]),
        properties: z
          .array(
            z.object({
              objectId: z.number().int().positive(),
              key: z.string().min(1).max(250),
              unit: z.string().trim().max(80).optional(),
            }),
          )
          .max(100)
          .default([]),
      })
      .refine(
        (x) =>
          x.leadIds.length + x.properties.length > 0 &&
          x.leadIds.length + x.properties.length <= 100,
        "Select 1-100 households",
      )
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    const owner = await getUserRoleAndPermissions(context.supabase, data.orgId, data.owner, true);
    if (
      owner.baseRole !== "sales" ||
      ["manager", "viewer"].includes(owner.roleId) ||
      !owner.permissions.includes("leads.edit")
    )
      throw new Error("Choose an active joined salesperson.");
    const properties = [];
    const sources = new Map<number, Awaited<ReturnType<typeof fetchParcels>>>();
    const ids = [...new Set(data.properties.map((item) => item.objectId))];
    for (let start = 0; start < ids.length; start += 4) {
      await Promise.all(
        ids
          .slice(start, start + 4)
          .map(async (objectId) =>
            sources.set(objectId, await fetchParcels({ mode: "detail", objectId })),
          ),
      );
    }
    for (const item of data.properties) {
      const parcel = sources.get(item.objectId)?.collection.features[0];
      if (
        !parcel ||
        parcel.properties.key !== item.key ||
        parcel.properties.category !== "residential"
      )
        throw new Error("Property changed. Select it again.");
      if (isMultifamily(parcel.properties) && !item.unit)
        throw new Error("Enter a unit identifier for this multifamily household.");
      properties.push({
        key: item.key,
        unit: unitKey(item.unit ? "unit" : "single", item.unit ?? ""),
        address: parcel.properties.address,
        snapshot: parcel,
      });
    }
    const { error } = await getSupabaseAdmin().rpc("crm_assign_households", {
      p_org: data.orgId,
      p_actor: context.userId,
      p_owner: data.owner,
      p_leads: [...new Set(data.leadIds)],
      p_properties: properties,
    });
    if (error) {
      if (error.code === "23514" && error.message.includes("leads_contact_or_property"))
        throw new Error(
          "Apply migration 0028 in Supabase to fix Property Explorer household assignment. No assignment was saved.",
        );
      throw new Error(
        error.code === "PGRST202"
          ? "Apply migration 0026 to enable household assignment."
          : "Assignment was not confirmed. Refresh the list before retrying.",
      );
    }
    return { ok: true };
  });
export const updateHouseholdOutreach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) =>
    org
      .extend({
        leadId: z.string().uuid(),
        status: z.enum(OUTREACH_STATUSES),
        note: z.string().trim().max(500).default(""),
        followup: z.string().datetime().optional(),
      })
      .refine((x) => x.status !== "follow_up" || Boolean(x.followup), "Set a follow-up date")
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "leads.edit");
    await requireLeadRecord(context.supabase, context.userId, data.orgId, data.leadId);
    const { error } = await getSupabaseAdmin().rpc("crm_update_outreach", {
      p_org: data.orgId,
      p_lead: data.leadId,
      p_actor: context.userId,
      p_status: data.status,
      p_note: data.note,
      p_followup: data.followup ?? null,
    });
    if (error)
      throw new Error(
        error.code === "PGRST202"
          ? "Apply migration 0026 to track outreach."
          : "Could not save outreach. Refresh before retrying.",
      );
    return { ok: true };
  });
export const getSalesPerformance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) =>
    org
      .extend({
        page: z.number().int().min(1).max(100000).default(1),
        size: z.number().int().min(1).max(25).default(5),
        search: z.string().trim().max(100).default(""),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "inbox.view");
    await crmReadClient(context.supabase, context.userId, data.orgId);
    const { data: result, error } = await context.supabase.rpc("crm_sales_performance_page", {
      p_org: data.orgId,
      p_page: data.page,
      p_size: data.size,
      p_search: data.search,
    });
    if (error?.code === "PGRST202") return { unavailable: true, rows: [], total: 0 };
    if (error) throw new Error("Could not load sales performance.");
    const records = (result?.rows ?? []) as {
      user_id: string;
      assigned: number;
      contacted: number;
      visited: number;
      hits: number;
      followups: number;
      interested: number;
      converted: number;
    }[];
    const profiles = await loadActivityProfiles(
      getSupabaseAdmin(),
      records.map((r) => r.user_id),
    );
    return {
      unavailable: false,
      total: Number(result?.total ?? 0),
      rows: records.map((r) => ({ ...r, profile: activityActorProfile(profiles, r.user_id) })),
    };
  });

export const getPropertyAssignments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => org.extend({ key: z.string().min(1).max(250) }).parse(raw))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "inbox.view");
    const { data: rows, error } = await context.supabase
      .from("leads")
      .select("id,property_unit,assigned_to")
      .eq("org_id", data.orgId)
      .eq("property_key", data.key)
      .is("deleted_at", null);
    if (error?.code === "42703") return [];
    if (error) throw new Error("Could not read property assignments.");
    const profiles = await loadActivityProfiles(
      getSupabaseAdmin(),
      (rows ?? []).map((r) => r.assigned_to),
    );
    return (rows ?? []).map((r) => ({
      ...r,
      owner: activityActorProfile(profiles, r.assigned_to, "Unassigned"),
    }));
  });
