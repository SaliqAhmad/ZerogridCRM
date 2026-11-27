import { crmUuid } from "@/lib/validation";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "./org.server";
import { seesAllHouseholds } from "./household-sales";
import { loadActivityActors } from "./activity-actors.server";
import { matchesParcelCrmFilter, PARCEL_CRM_STAGES } from "./parcel-crm-filter";
const org = z.object({ orgId: crmUuid() });

function parcelKeyFilter(keys: string[]) {
  return `(${keys.map((key) => `"${key.replace(/[\\"]/g, "\\$&")}"`).join(",")})`;
}

export const filterMapPropertyAssignments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        keys: z.array(z.string().min(1).max(250)).min(1).max(100),
        owner: z.union([crmUuid(), z.enum(["all", "mine", "unassigned"])]),
        stage: z.enum(PARCEL_CRM_STAGES),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "inbox.view");
    const management = seesAllHouseholds(access);
    if (!management && data.owner !== "mine")
      throw new Error("Sales can only filter their own assignments.");
    if (
      (data.owner === "unassigned" || data.stage === "lead") &&
      !access.permissions.includes("leads.view")
    )
      throw new Error("Lead access is required for this map filter.");
    const owner = data.owner === "mine" ? userId : data.owner;
    const keys = [...new Set(data.keys)];
    const filter = parcelKeyFilter(keys);
    const visibleLeads = () => {
      const query = supabase
        .from("leads")
        .select("id,property_key,assigned_to,is_prelead")
        .eq("org_id", data.orgId)
        .is("deleted_at", null);
      return management ? query : query.eq("assigned_to", userId);
    };
    const [direct, estimates, prospects] = await Promise.all([
      visibleLeads().filter("property_key", "in", filter),
      supabase
        .from("estimate_households")
        .select("parcel_key,evaluation_lead_id")
        .eq("org_id", data.orgId)
        .filter("parcel_key", "in", filter)
        .not("evaluation_lead_id", "is", null),
      supabase
        .from("property_prospects")
        .select("parcel_key,lead_id")
        .eq("org_id", data.orgId)
        .filter("parcel_key", "in", filter)
        .not("lead_id", "is", null),
    ]);
    if (direct.error || estimates.error || prospects.error)
      throw new Error("Could not check CRM filters for these properties.");
    const links = [
      ...(estimates.data ?? []).map((row) => ({ key: row.parcel_key, id: row.evaluation_lead_id })),
      ...(prospects.data ?? []).map((row) => ({ key: row.parcel_key, id: row.lead_id })),
    ];
    const records = new Map((direct.data ?? []).map((row) => [row.id, row]));
    const linkedIds = [...new Set(links.map(({ id }) => id))].filter((id) => !records.has(id));
    for (let offset = 0; offset < linkedIds.length; offset += 100) {
      const linked = await visibleLeads().in("id", linkedIds.slice(offset, offset + 100));
      if (linked.error) throw new Error("Could not check linked leads for these properties.");
      for (const row of linked.data ?? []) records.set(row.id, row);
    }
    const byKey = new Map<string, { assigned_to: string | null; is_prelead: boolean }[]>();
    for (const { key, id } of [
      ...links,
      ...(direct.data ?? []).map((row) => ({ key: row.property_key, id: row.id })),
    ]) {
      const record = records.get(id);
      if (!record) continue;
      const group = byKey.get(key);
      if (group) group.push(record);
      else byKey.set(key, [record]);
    }
    return {
      keys: keys.filter((key) => matchesParcelCrmFilter(byKey.get(key) ?? [], owner, data.stage)),
    };
  });

export const getPropertyAssignments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        key: z.string().min(1).max(250),
        map: z
          .object({
            footprint: z.string().min(1).max(250),
            relatedKeys: z.array(z.string().min(1).max(250)).max(100),
          })
          .optional(),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "inbox.view");
    const visibleLeads = () => {
      let query = supabase
        .from("leads")
        .select("id,property_unit,assigned_to,is_prelead,status,outreach_status")
        .eq("org_id", data.orgId)
        .is("deleted_at", null);
      if (!seesAllHouseholds(access)) query = query.eq("assigned_to", userId);
      return query;
    };
    const keys = [...new Set([data.key, ...(data.map?.relatedKeys ?? [])])];
    const keyFilter = parcelKeyFilter(keys);
    const { data: rows, error } = await (keys.length === 1
      ? visibleLeads().eq("property_key", data.key)
      : visibleLeads().filter("property_key", "in", keyFilter));
    if (error?.code === "42703" && !data.map) return [];
    if (error) throw new Error("Could not read property assignments.");

    const byId = new Map((rows ?? []).map((row) => [row.id, row]));
    if (data.map) {
      const [estimates, prospects] = await Promise.all([
        supabase
          .from("estimate_households")
          .select("evaluation_lead_id,unit_key")
          .eq("org_id", data.orgId)
          .eq("footprint", data.map.footprint)
          .not("evaluation_lead_id", "is", null),
        supabase
          .from("property_prospects")
          .select("lead_id")
          .eq("org_id", data.orgId)
          .filter("parcel_key", "in", keyFilter)
          .not("lead_id", "is", null),
      ]);
      if (estimates.error || prospects.error)
        throw new Error("Could not read linked property records.");
      const units = new Map<string, string>(
        (estimates.data ?? []).map((row) => [row.evaluation_lead_id, row.unit_key]),
      );
      const linkedIds = [
        ...new Set([
          ...units.keys(),
          ...(prospects.data ?? []).map((row) => row.lead_id as string),
        ]),
      ].filter((id) => !byId.has(id));
      if (linkedIds.length) {
        const linked = await visibleLeads().in("id", linkedIds);
        if (linked.error) throw new Error("Could not read linked property records.");
        for (const row of linked.data ?? [])
          byId.set(row.id, {
            ...row,
            property_unit: row.property_unit ?? units.get(row.id) ?? null,
          });
      }
    }
    const records = [...byId.values()];
    const profiles = await loadActivityActors(
      getSupabaseAdmin(),
      records.map((r) => r.assigned_to),
    );
    return records.map((r) => ({
      ...r,
      owner: { name: r.assigned_to ? (profiles.get(r.assigned_to) ?? "Assigned team member") : "Unassigned" },
    }));
  });

