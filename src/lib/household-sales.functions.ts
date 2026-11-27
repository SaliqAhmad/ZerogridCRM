import { crmUuid } from "@/lib/validation";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "./org.server";
import { crmReadClient, requireLeadRecord } from "./record-access.server";
import { OUTREACH_STATUSES, seesAllHouseholds } from "./household-sales";
import { canAssignPreLeadTo, salesAssignmentPlan } from "./sales-assignment";
import { loadStreetAssignment } from "./street-assignment.server";
import { fetchParcelsByKeys, fetchParcelsByObjectIds } from "./parcels.server";
import { geometrySchema, type ParcelFeature } from "./parcels";
import { unitKey, isMultifamily } from "./household-estimates";
import { getUserRoleAndPermissions } from "./roles.server";
import { loadActivityProfiles, activityActorProfile } from "./activity-actors.server";
import { matchesParcelCrmFilter, PARCEL_CRM_STAGES } from "./parcel-crm-filter";
import { assignmentNavigationSchema, prioritizeDueFollowups } from "./assignment-navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
const org = z.object({ orgId: crmUuid() });

async function requireAssignmentOwners(
  supabase: SupabaseClient,
  orgId: string,
  actorId: string,
  owners: string[],
) {
  const actor = await requireOrgMembership(supabase, actorId, orgId, "admin");
  if (!owners.length) throw new Error("Choose an owner.");
  for (const id of new Set(owners)) {
    const owner = await getUserRoleAndPermissions(supabase, orgId, id, true);
    if (!canAssignPreLeadTo(actor.customRoleId, owner))
      throw new Error("Choose an eligible active team member.");
  }
}

const householdFollowupDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

async function dueHouseholdFollowups(supabase: SupabaseClient, orgId: string, owner: string) {
  const due = new Set<string>();
  const pageSize = 250;
  // Due dates are calendar dates for the Massachusetts outreach team.
  const today = householdFollowupDay.format(new Date());
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("lead_tasks")
      .select("lead_id")
      .eq("org_id", orgId)
      .eq("assigned_to", owner)
      .eq("title", "Household follow-up")
      .eq("status", "open")
      .lte("due_date", today)
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error("Could not check due household follow-ups.");
    for (const row of data ?? []) if (row.lead_id) due.add(row.lead_id);
    if ((data?.length ?? 0) < pageSize) return due;
  }
}

function householdSearchPattern(search: string) {
  const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  const quoted = `"${pattern.replace(/[\\"]/g, "\\$&")}"`;
  return `name.ilike.${quoted},address.ilike.${quoted}`;
}

export const listAssignmentNavigation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => org.extend({ navigation: assignmentNavigationSchema }).parse(raw))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "inbox.view");
    const filter = data.navigation;
    const owner = filter.owner === "mine" ? userId : filter.owner;
    if (owner !== userId && !seesAllHouseholds(access))
      throw new Error("Sales can only review their own assignments.");
    const records: { id: string }[] = [];
    const pageSize = 250;
    for (let offset = 0; ; offset += pageSize) {
      let query = supabase
        .from("leads")
        .select("id")
        .eq("org_id", data.orgId)
        .eq("assigned_to", owner)
        .is("deleted_at", null);
      if (filter.status === "converted") query = query.eq("is_prelead", false);
      else if (filter.status) query = query.eq("outreach_status", filter.status);
      if (filter.search) query = query.or(householdSearchPattern(filter.search));
      const { data: rows, error } = await query
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + pageSize - 1);
      if (error) throw new Error("Could not load the assignment list.");
      records.push(...(rows ?? []));
      if ((rows?.length ?? 0) < pageSize) break;
    }
    return records.length
      ? prioritizeDueFollowups(records, await dueHouseholdFollowups(supabase, data.orgId, owner))
      : [];
  });
export const listSalesHouseholds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        page: z.number().int().min(1).default(1),
        owner: crmUuid().optional(),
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
    if (data.search) q = q.or(householdSearchPattern(data.search));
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
  .validator((raw: unknown) =>
    org
      .extend({
        owner: crmUuid().optional(),
        owners: z.array(crmUuid()).min(1).max(20).optional(),
        leadIds: z.array(crmUuid()).max(100).default([]),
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
    const owners = [...new Set(data.owners ?? (data.owner ? [data.owner] : []))];
    await requireAssignmentOwners(context.supabase, data.orgId, context.userId, owners);
    const properties = [];
    const sources = await fetchParcelsByObjectIds(data.properties.map(({ objectId }) => objectId));
    for (const item of data.properties) {
      const parcel = sources.get(item.objectId);
      if (
        !parcel ||
        parcel.properties.key !== item.key ||
        parcel.properties.category !== "residential"
      )
        throw new Error("Property changed. Select it again.");
      if (isMultifamily(parcel.properties) && !item.unit)
        throw new Error(`Enter a unit identifier for ${parcel.properties.address}.`);
      properties.push({
        key: item.key,
        unit: unitKey(item.unit ? "unit" : "single", item.unit ?? ""),
        address: parcel.properties.address,
        snapshot: parcel,
      });
    }
    const plan = salesAssignmentPlan(
      [
        ...data.leadIds.map((leadId) => ({ leadId, address: leadId })),
        ...properties.map((property) => ({ property, address: property.address })),
      ],
      owners,
    );
    const { error } =
      owners.length > 1
        ? await getSupabaseAdmin().rpc("crm_assign_sales_batch", {
            p_org: data.orgId,
            p_actor: context.userId,
            p_groups: plan.groups,
          })
        : await getSupabaseAdmin().rpc("crm_assign_households", {
            p_org: data.orgId,
            p_actor: context.userId,
            p_owner: owners[0],
            p_leads: [...new Set(data.leadIds)],
            p_properties: properties,
          });
    if (error) {
      if (
        error.message.includes("Choose a joined salesperson") ||
        error.message.includes("Only a super-admin can assign pre-leads to themselves or an admin")
      )
        throw new Error("Apply migration 0052 to enable assignment to admins and super-admins.");
      if (error.message.includes("Only pre-leads can be assigned to an administrator"))
        throw new Error(error.message);
      if (error.code === "23514" && error.message.includes("leads_contact_or_property"))
        throw new Error(
          "Apply migration 0028 in Supabase to fix Property Explorer household assignment. No assignment was saved.",
        );
      throw new Error(
        error.code === "PGRST202"
          ? owners.length > 1
            ? "Apply migration 0030 to enable team assignment."
            : "Apply migration 0026 to enable household assignment."
          : "Assignment was not confirmed. Refresh the list before retrying.",
      );
    }
    return { ok: true };
  });
export const updateHouseholdOutreach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        leadId: crmUuid(),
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
  .validator((raw: unknown) =>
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

// Parcel keys are JSON. PostgREST's quoted list syntax requires escaped quotes and backslashes.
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

export const listAssignedMapProperties = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({ owner: z.union([crmUuid(), z.literal("mine")]), stage: z.enum(PARCEL_CRM_STAGES) })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "inbox.view");
    const owner = data.owner === "mine" ? userId : data.owner;
    if (owner !== userId && !seesAllHouseholds(access))
      throw new Error("Sales can only view their own assignments.");
    if (data.stage === "lead" && !access.permissions.includes("leads.view"))
      throw new Error("Lead access is required for this map filter.");

    type RecordRow = {
      id: string;
      name: string;
      address: string | null;
      is_prelead: boolean;
      property_key: string | null;
    };
    const records: RecordRow[] = [];
    const pageSize = 250;
    for (let offset = 0; ; offset += pageSize) {
      let query = supabase
        .from("leads")
        .select("id,name,address,is_prelead,property_key")
        .eq("org_id", data.orgId)
        .eq("assigned_to", owner)
        .is("deleted_at", null);
      if (data.stage !== "all") query = query.eq("is_prelead", data.stage === "prelead");
      const { data: rows, error } = await query.order("id").range(offset, offset + pageSize - 1);
      if (error) throw new Error("Could not load assigned properties.");
      records.push(...(rows ?? []));
      if ((rows?.length ?? 0) < pageSize) break;
    }

    const parcels = new Map<string, ParcelFeature>();
    const linkedKeys = new Map<string, Set<string>>();
    const link = (leadId: string, key: string | null, snapshot?: unknown) => {
      if (!key) return;
      const keys = linkedKeys.get(leadId) ?? new Set<string>();
      keys.add(key);
      linkedKeys.set(leadId, keys);
      const feature = snapshot as ParcelFeature | undefined;
      if (
        feature?.type === "Feature" &&
        feature.properties?.key === key &&
        geometrySchema.safeParse(feature.geometry).success
      )
        parcels.set(key, feature);
    };
    for (const row of records) link(row.id, row.property_key);

    for (let offset = 0; offset < records.length; offset += 100) {
      const ids = records.slice(offset, offset + 100).map(({ id }) => id);
      const [prospects, estimates, intakes] = await Promise.all([
        supabase
          .from("property_prospects")
          .select("lead_id,parcel_key,snapshot")
          .eq("org_id", data.orgId)
          .in("lead_id", ids),
        supabase
          .from("estimate_households")
          .select("evaluation_lead_id,parcel_key,parcel_snapshot")
          .eq("org_id", data.orgId)
          .in("evaluation_lead_id", ids),
        supabase
          .from("property_evaluation_intakes")
          .select("lead_id,evaluation_lead_id,parcel_key,parcel_snapshot")
          .eq("org_id", data.orgId)
          .not("parcel_key", "is", null)
          .or(`lead_id.in.(${ids.join(",")}),evaluation_lead_id.in.(${ids.join(",")})`),
      ]);
      if (prospects.error || estimates.error || intakes.error)
        throw new Error("Could not load assignment parcel links.");
      for (const row of prospects.data ?? []) link(row.lead_id, row.parcel_key, row.snapshot);
      for (const row of estimates.data ?? [])
        link(row.evaluation_lead_id, row.parcel_key, row.parcel_snapshot);
      for (const row of intakes.data ?? []) {
        for (const id of [row.lead_id, row.evaluation_lead_id])
          if (ids.includes(id)) link(id, row.parcel_key, row.parcel_snapshot);
      }
    }
    const missing = [...new Set([...linkedKeys.values()].flatMap((keys) => [...keys]))].filter(
      (key) => !parcels.has(key),
    );
    let geometryUnavailable = false;
    for (let offset = 0; offset < missing.length; offset += 100) {
      const wave = missing.slice(offset, offset + 100);
      const results = await Promise.allSettled(
        Array.from({ length: Math.ceil(wave.length / 25) }, (_, index) =>
          fetchParcelsByKeys(wave.slice(index * 25, (index + 1) * 25)),
        ),
      );
      for (const result of results) {
        if (result.status === "rejected") geometryUnavailable = true;
        else
          for (const feature of result.value)
            if (feature.properties.key) parcels.set(feature.properties.key, feature);
      }
    }
    return {
      parcels: [...parcels.values()],
      records: prioritizeDueFollowups(
        records,
        records.length
          ? await dueHouseholdFollowups(supabase, data.orgId, owner)
          : new Set<string>(),
      ).map(({ id, name, address, is_prelead, followupDue }) => ({
        id,
        name,
        address,
        isPrelead: is_prelead,
        followupDue,
        parcelKeys: [...(linkedKeys.get(id) ?? [])].filter((key) => parcels.has(key)),
      })),
      geometryUnavailable,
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
    const profiles = await loadActivityProfiles(
      getSupabaseAdmin(),
      records.map((r) => r.assigned_to),
    );
    return records.map((r) => ({
      ...r,
      owner: activityActorProfile(
        profiles,
        r.assigned_to,
        r.assigned_to ? "Assigned team member" : "Unassigned",
      ),
    }));
  });

const streetSearch = {
  town: z.string().trim().min(1).max(100),
  street: z.string().trim().min(2).max(200),
  magicKey: z.string().max(500).optional(),
};
const streetParcel = {
  objectId: z.number().int().positive(),
  expectedFootprint: z.string().min(1).max(300),
};
const streetInput = z.union([org.extend(streetParcel), org.extend(streetSearch)]);
const assignmentConfirmation = {
  owners: z.array(crmUuid()).min(1).max(20),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
};
export const previewStreetAssignment = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => streetInput.parse(raw))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    const preview = await loadStreetAssignment(data.orgId, data);
    return {
      ...preview,
      count: preview.targets.length,
      targets: undefined,
      sample: preview.targets.slice(0, 10).map((t) => ({ address: t.address, unit: t.unit })),
    };
  });
export const assignStreetHouseholds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z
      .union([
        org.extend({ ...streetParcel, ...assignmentConfirmation }),
        org.extend({ ...streetSearch, ...assignmentConfirmation }),
      ])
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    await requireAssignmentOwners(context.supabase, data.orgId, context.userId, data.owners);
    const preview = await loadStreetAssignment(data.orgId, data);
    if (preview.fingerprint !== data.fingerprint)
      throw new Error(
        "Street households or assignments changed. Refresh the preview before assigning.",
      );
    const plan = salesAssignmentPlan(preview.targets, data.owners);
    const { error } = await getSupabaseAdmin().rpc("crm_assign_sales_batch", {
      p_org: data.orgId,
      p_actor: context.userId,
      p_groups: plan.groups.map((group) => ({
        ...group,
        preleadOnly: true,
        expectedOwners: Object.fromEntries(
          preview.targets
            .filter((t) => t.leadId && group.leadIds.includes(t.leadId))
            .map((t) => [t.leadId!, t.owner]),
        ),
      })),
    });
    if (
      error?.message.includes("Choose a joined salesperson") ||
      error?.message.includes("Only a super-admin can assign pre-leads to themselves or an admin")
    )
      throw new Error("Apply migration 0052 to enable assignment to admins and super-admins.");
    if (error?.message.includes("Only pre-leads can be assigned to an administrator"))
      throw new Error(error.message);
    if (error)
      throw new Error(
        error.code === "PGRST202"
          ? "Apply migration 0030 to enable street assignment."
          : "Street assignment was not saved. Refresh the preview before retrying.",
      );
    return { count: plan.count };
  });
