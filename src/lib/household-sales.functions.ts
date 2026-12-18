import { activityDescription, activityInputSchema, activityDetails } from "./lead-activity";
import { dashboardDay } from "./dashboard-date";
import { crmUuid } from "@/lib/validation";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership, requireOrgMembershipWithTheme } from "./org.server";
import {
  requireCrmReadAccess,
  requireAssignedCrmAccessReady,
  requireCrmReadAccessWithTheme,
  requireLeadRecord,
} from "./record-access.server";
import {
  outreachRollback,
  householdOutcome,
  householdMarker,
  type HouseholdMarker,
  leadLifecycle,
  OUTREACH_STATUSES,
  seesAllHouseholds,
} from "./household-sales";
import { canAssignPreLeadTo, salesAssignmentPlan } from "./sales-assignment";
import { loadStreetAssignment } from "./street-assignment.server";
import {
  fetchParcelsByKeys,
  savedAssignmentParcels,
  requireParcelAccess,
  resolveHouseholdAssignmentParcels,
} from "./parcels.server";
import { geometrySchema, PARCEL_CATEGORIES, type ParcelFeature } from "./parcels";
import {
  canonicalUnit,
  householdAssignmentEligibility,
  unitKey,
  assignmentUnitIdentity,
} from "./properties/household";
import { getActiveMembersAccess } from "./roles.server";
import { loadActivityProfiles, activityActorProfile } from "./activity-actors.server";
import {
  parcelKeyFilter,
  MAP_FILTER_LIMIT,
  mapFilterBatches,
  matchesParcelCrmFilter,
  PARCEL_CRM_STAGES,
  type ParcelCrmStage,
} from "./parcel-crm-filter";
import { assignmentNavigationSchema, prioritizeDueFollowups } from "./assignment-navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readStatewideOverview, readTownMapOverview } from "./parcel-town-snapshot.server";
import { readParcelFuels, readTownParcelFuels } from "./parcel-fuel.server";
import { FUEL_STYLES, type ParcelFuel } from "./parcel-fuel";
import { collectTownMapMatches } from "./town-map-overview";
import { loadOrgTrainingSummaries } from "./training-summary.server";
import {
  installationStageKind,
  resolveWorkflowConfig,
  stagesForWorkflow,
  type OrgWorkflowConfig,
} from "./workflow";
import type { LeadWorkflowRecord } from "./workflow.server";

function lifecycleFor(theme: Record<string, unknown>) {
  const workflows = theme["lead_workflows"] as Record<string, LeadWorkflowRecord> | undefined;
  const config = resolveWorkflowConfig(theme["workflow_config"] as OrgWorkflowConfig | undefined);
  const stageKinds = new Map<string, Map<string, string>>();
  return (row: { id: string; status?: string; is_prelead: boolean }) => {
    if (row.is_prelead) return {};
    const workflow = workflows?.[row.id];
    const track = workflow?.workflow_type ?? "";
    if (!stageKinds.has(track)) {
      const stages = stagesForWorkflow(config, workflow?.workflow_type);
      stageKinds.set(
        track,
        new Map(stages.map((stage) => [stage.id, installationStageKind(stage)])),
      );
    }
    const stage = workflow?.installation_stage ?? "";
    const kind = stageKinds.get(track)?.get(stage) ?? stage;
    return { lifecycle: leadLifecycle(row.status, kind) };
  };
}

const org = z.object({ orgId: crmUuid() });

async function requireAssignmentOwners(
  supabase: SupabaseClient,
  orgId: string,
  actorId: string,
  actorRole: string,
  owners: string[],
) {
  if (!owners.length) throw new Error("Choose an owner.");
  const ids = [...new Set(owners)];
  const members = await getActiveMembersAccess(supabase, orgId, ids);
  if (members.some((member, i) => !canAssignPreLeadTo(actorRole, member, ids[i] === actorId)))
    throw new Error("Choose an eligible active team member.");
}

async function dueHouseholdFollowups(supabase: SupabaseClient, orgId: string, owner: string) {
  const due = new Set<string>();
  const pageSize = 250;
  // Due dates are calendar dates for the Massachusetts outreach team.
  const today = dashboardDay();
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
  return `name.ilike.${quoted},address.ilike.${quoted},email.ilike.${quoted},phone.ilike.${quoted}`;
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
        owner: z.union([crmUuid(), z.literal("unassigned")]).optional(),
        search: z.string().max(100).default(""),
        status: z.enum([...OUTREACH_STATUSES, "converted"]).optional(),
        record: crmUuid().optional(),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const { access, theme } = await requireCrmReadAccessWithTheme(
      context.supabase,
      context.userId,
      data.orgId,
      "inbox.view",
    );
    const lifecycle = lifecycleFor(theme);
    const broad = seesAllHouseholds(access);
    let q = context.supabase
      .from("leads")
      .select(
        "id,name,address,email,phone,assigned_to,outreach_status,is_prelead,property_key,property_unit,created_at,status,source,notes",
        { count: "exact" },
      )
      .eq("org_id", data.orgId)
      .is("deleted_at", null)
      .neq("status", "lost");
    if (!broad) q = q.eq("assigned_to", context.userId);
    else if (data.owner === "unassigned") q = q.is("assigned_to", null);
    else if (data.owner) q = q.eq("assigned_to", data.owner);

    if (data.record) q = q.eq("id", data.record);
    else if (data.status === "converted") q = q.eq("is_prelead", false);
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
        ...(access.permissions.includes("leads.view") ? lifecycle(r) : {}),
        owner: activityActorProfile(profiles, r.assigned_to, "Unassigned"),
      })),
    };
  });

export const getHouseholdPropertyDetails = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => org.extend({ leadId: crmUuid() }).parse(raw))
  .handler(async ({ data, context }) => {
    const { access, theme } = await requireCrmReadAccessWithTheme(
      context.supabase,
      context.userId,
      data.orgId,
      "inbox.view",
    );
    let query = context.supabase
      .from("leads")
      .select(
        "id,name,address,email,phone,source,notes,status,outreach_status,is_prelead,property_key,property_unit,created_at,assigned_to",
      )
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .is("deleted_at", null);
    if (!seesAllHouseholds(access)) query = query.eq("assigned_to", context.userId);
    const { data: row, error } = await query.maybeSingle();
    if (error || !row) throw new Error("This CRM record is unavailable or is not assigned to you.");
    const parcelKey = typeof row.property_key === "string" ? row.property_key : null;
    const fuelRead = readParcelFuels(parcelKey ? [parcelKey] : []).catch(() => ({
      rows: [],
      unavailable: true,
    }));
    const [resolved, fuel] = await Promise.all([
      parcelKey
        ? resolveHouseholdAssignmentParcels([parcelKey], { fuel: fuelRead }).catch(() => null)
        : null,
      fuelRead,
    ]);
    return {
      lead: {
        ...row,
        ...(access.permissions?.includes("leads.view") ? lifecycleFor(theme)(row) : {}),
      },
      parcel: parcelKey ? (resolved?.get(parcelKey) ?? null) : null,
      parcelError: Boolean(parcelKey && !resolved),
      fuel: fuel.rows[0] ?? null,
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
              wholeBuilding: z.boolean().optional(),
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
    const actor = await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    const [, sources] = await Promise.all([
      requireAssignmentOwners(
        context.supabase,
        data.orgId,
        context.userId,
        actor.customRoleId,
        owners,
      ),
      resolveHouseholdAssignmentParcels(data.properties.map(({ key }) => key)),
    ]);
    const properties = [];
    for (const item of data.properties) {
      const parcel = sources.get(item.key);
      if (!parcel || parcel.properties.key !== item.key)
        throw new Error("Property changed. Select it again.");
      const eligibility = householdAssignmentEligibility(parcel.properties);
      if (!eligibility) throw new Error("This parcel has no recorded residential use.");
      if (eligibility === "unit" && !item.wholeBuilding && !canonicalUnit(item.unit ?? ""))
        throw new Error(`Enter a unit identifier for ${parcel.properties.address}.`);
      properties.push({
        key: item.key,
        unit: assignmentUnitIdentity(eligibility, item.unit, item.wholeBuilding),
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
        error.message.includes("Only a super-admin can assign pre-leads to ")
      )
        throw new Error("Apply migration 0067 to enable administrator self-assignment.");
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
export const recentHouseholdOutreach = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => org.extend({ leadId: crmUuid() }).parse(raw))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    await requireLeadRecord(supabase, userId, data.orgId, data.leadId);
    const { data: events, error } = await supabase
      .from("lead_activities")
      .select("id,actor_id,event_type,description,metadata,created_at")
      .eq("org_id", data.orgId)
      .eq("lead_id", data.leadId)
      .in("event_type", ["outreach_updated", "call_logged", "visit_logged", "text_logged"])
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(6);
    if (error) throw new Error("Could not load recent outreach.");
    const profiles = await loadActivityProfiles(
      getSupabaseAdmin(),
      events.map((e) => e.actor_id),
    );
    return events.map((e) => {
      const details = activityDetails(e.metadata, e.created_at);
      const status = OUTREACH_STATUSES.find((s) => s === e.metadata?.status);
      const previous = OUTREACH_STATUSES.find((s) => s === e.metadata?.previous_status);
      return {
        id: String(e.id),
        actor: activityActorProfile(profiles, e.actor_id).name,
        time: details.occurredAt,
        note: details.note,
        status,
        previous,
        due: typeof e.metadata?.followup === "string" ? String(e.metadata.followup) : null,
        description: String(e.description ?? "Contact logged"),
      };
    });
  });

export const updateHouseholdOutreach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        leadId: crmUuid(),
        expected: z.enum(OUTREACH_STATUSES),
        contact: activityInputSchema.refine((c) => Boolean(c.outcome) && !c.occurredAt).optional(),
        status: z.enum(OUTREACH_STATUSES),
        note: z.string().trim().max(500).default(""),
        followup: z.string().datetime().optional(),
      })
      .refine((x) => x.status !== "follow_up" || Boolean(x.followup), "Set a follow-up date")
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const access = await requireOrgMembership(
      context.supabase,
      context.userId,
      data.orgId,
      "leads.edit",
    );
    await requireLeadRecord(context.supabase, context.userId, data.orgId, data.leadId);
    if (!seesAllHouseholds(access)) {
      const { data: lead, error } = await context.supabase
        .from("leads")
        .select("outreach_status")
        .eq("org_id", data.orgId)
        .eq("id", data.leadId)
        .eq("assigned_to", context.userId)
        .single();
      if (error || !lead) throw new Error("Refresh your assignments before saving.");
      if (outreachRollback(lead.outreach_status, data.status))
        throw new Error("Only admins can move a household back to an earlier status.");
    }
    if (data.status === "follow_up" && data.followup && data.followup.slice(0, 10) < dashboardDay())
      throw new Error("Choose today or later in Massachusetts.");
    const { error } = await getSupabaseAdmin().rpc("crm_save_outreach", {
      p_expected: data.expected,
      p_contact: data.contact
        ? {
            type: data.contact.type,
            outcome: data.contact.outcome,
            description: activityDescription(data.contact),
          }
        : null,
      p_org: data.orgId,
      p_lead: data.leadId,
      p_actor: context.userId,
      p_status: data.status,
      p_note: data.note,
      p_followup: data.status === "follow_up" ? data.followup : null,
    });
    if (error) {
      if (error.code === "PGRST202")
        throw new Error("Outreach needs migration 0069. Nothing was saved.");
      if (error.message === "Assign an owner first")
        throw new Error("Assign an owner before scheduling a follow-up.");
      if (error.message === "Do Not Knock")
        throw new Error("Do Not Knock is active for this property.");
      if (error.message === "Household changed")
        throw new Error("This household changed. Close the dialog and refresh before retrying.");
      throw new Error("Could not save outreach. Refresh before retrying.");
    }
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
    const { supabase, userId } = context;
    const access = await requireCrmReadAccess(supabase, userId, data.orgId, "inbox.view");
    const canViewTeam = seesAllHouseholds(access);
    const { data: result, error } = canViewTeam
      ? await supabase.rpc("crm_sales_performance_page", {
          p_org: data.orgId,
          p_page: data.page,
          p_size: data.size,
          p_search: data.search,
        })
      : await supabase.rpc("crm_sales_performance", { p_org: data.orgId }).eq("user_id", userId);
    if (error?.code === "PGRST202") return { unavailable: true, rows: [], total: 0, canViewTeam };
    if (error) throw new Error("Could not load sales performance.");
    const rows = (canViewTeam ? (result?.rows ?? []) : (result ?? [])) as {
      user_id: string;
      assigned: number;
      contacted: number;
      visited: number;
      hits: number;
      followups: number;
      interested: number;
      converted: number;
    }[];
    const records = canViewTeam ? rows : rows.filter((row) => row.user_id === userId);
    const userIds = records.map((r) => r.user_id);
    const admin = getSupabaseAdmin();
    const [profiles, training, timing] = await Promise.all([
      loadActivityProfiles(admin, userIds),
      loadOrgTrainingSummaries(data.orgId, userIds),
      canViewTeam ? admin.rpc("crm_sales_timing", { p_org: data.orgId, p_users: userIds }) : null,
    ]);
    return {
      unavailable: false,
      canViewTeam,
      trainingUnavailable: training.unavailable,
      total: canViewTeam ? Number(result?.total ?? 0) : records.length,
      rows: records.map((r) => ({
        ...r,
        profile: activityActorProfile(profiles, r.user_id),
        timing:
          !timing || timing.error
            ? null
            : ((timing.data?.[r.user_id] ?? {}) as Record<string, number>),
        training: training.unavailable ? null : training.memberSummary(r.user_id),
      })),
    };
  });

export const filterMapPropertyAssignments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        keys: z.array(z.string().min(1).max(250)).min(1).max(MAP_FILTER_LIMIT),
        owner: z.union([crmUuid(), z.enum(["all", "mine", "unassigned"])]),
        stage: z.enum(PARCEL_CRM_STAGES),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const keys = [...new Set(data.keys)];
    const auth = await requireOrgMembershipWithTheme(
      context.supabase,
      context.userId,
      data.orgId,
      "inbox.view",
    );
    const { owner, management } = mapFilterAccess(auth.access, context.userId, data);
    // Old databases retain the chunked reads until migration 0066 is installed.
    if (keys.length > 40) {
      const result = await context.supabase.rpc("explorer_assignment_filter", {
        p_org_id: data.orgId,
        p_keys: keys,
        p_mine: !management,
      });
      if (!result.error) {
        const records = z
          .array(z.tuple([z.string(), z.string().nullable(), z.boolean()]))
          .parse(result.data);
        const byKey = new Map<string, { assigned_to: string | null; is_prelead: boolean }[]>();
        for (const [key, assigned_to, is_prelead] of records) {
          const group = byKey.get(key) ?? [];
          group.push({ assigned_to, is_prelead });
          byKey.set(key, group);
        }
        return {
          keys: keys.filter((key) =>
            matchesParcelCrmFilter(byKey.get(key) ?? [], owner, data.stage),
          ),
        };
      }
      if (!["PGRST202", "42883"].includes(result.error.code))
        throw new Error("Could not check CRM filters for these properties.");
    }
    const batches = mapFilterBatches(keys);
    const matched: string[] = [];
    for (let start = 0; start < batches.length; start += 4) {
      const groups = await Promise.all(
        batches.slice(start, start + 4).map(async (part) => {
          const { owner, byKey } = await readMapAssignments(
            context.supabase,
            context.userId,
            {
              ...data,
              keys: part,
            },
            auth,
          );
          return part.filter((key) =>
            matchesParcelCrmFilter(byKey.get(key) ?? [], owner, data.stage),
          );
        }),
      );
      matched.push(...groups.flat());
    }
    return { keys: matched };
  });

function mapFilterAccess(
  access: Awaited<ReturnType<typeof requireOrgMembershipWithTheme>>["access"],
  userId: string,
  data: { owner: string; stage: ParcelCrmStage },
) {
  const management = seesAllHouseholds(access);
  const canViewLeads = access.permissions.includes("leads.view");
  if (!management && data.owner !== "mine")
    throw new Error("Sales can only filter their own assignments.");
  if ((data.owner === "unassigned" || data.stage === "lead") && !canViewLeads)
    throw new Error("Lead access is required for this map filter.");
  const owner = data.owner === "mine" ? userId : data.owner;
  return { owner, management, canViewLeads };
}

async function readMapAssignments(
  supabase: SupabaseClient,
  userId: string,
  data: {
    orgId: string;
    owner: string;
    stage: ParcelCrmStage;
    outcomes?: boolean;
  } & ({ keys: string[] } | { townId: number }),
  authorized: Awaited<ReturnType<typeof requireOrgMembershipWithTheme>>,
) {
  type MapRecord = {
    id: string;
    property_key: string;
    assigned_to: string | null;
    is_prelead: boolean;
    outreach_status?: string;
    status?: string;
  };
  const { access, theme } = authorized;
  const lifecycle = lifecycleFor(theme);
  const { owner, management, canViewLeads } = mapFilterAccess(access, userId, data);
  const filter = "keys" in data ? parcelKeyFilter(data.keys) : null;
  const visibleLeads = () => {
    const query = supabase
      .from("leads")
      .select<string, MapRecord>(
        data.outcomes
          ? "id,property_key,assigned_to,is_prelead,outreach_status,status"
          : "id,property_key,assigned_to,is_prelead",
      )
      .eq("org_id", data.orgId)
      .is("deleted_at", null);
    return management ? query : query.eq("assigned_to", userId);
  };
  const read = async <Row>(
    query: {
      filter: (field: string, op: string, value: string) => unknown;
      like: (field: string, pattern: string) => unknown;
    },
    field: string,
  ): Promise<Row[]> => {
    type Page = { data: Row[] | null; error: unknown };
    if (filter !== null) {
      const result = await (query.filter(field, "in", filter) as PromiseLike<Page>);
      if (result.error) throw new Error("Could not check CRM filters for these properties.");
      return result.data ?? [];
    }
    const prefix = `[${"townId" in data ? data.townId : 0},%`;
    const rows: Row[] = [];
    for (let offset = 0; ; offset += 500) {
      const result = await (
        query.like(field, prefix) as {
          order: (key: string) => {
            range: (start: number, end: number) => PromiseLike<Page>;
          };
        }
      )
        .order("id")
        .range(offset, offset + 499);
      if (result.error) throw new Error("Could not check the town’s CRM property filters.");
      rows.push(...(result.data ?? []));
      if ((result.data?.length ?? 0) < 500) return rows;
    }
  };
  const byKey = new Map<string, MapRecord[]>();
  const unresolved = new Map<string, string[]>();
  if (!data.outcomes && data.owner === "all" && data.stage === "all" && "townId" in data)
    return { owner, byKey, canViewLeads, management, lifecycle, unresolved };
  const [direct, estimates, prospects] = await Promise.all([
    read<MapRecord>(visibleLeads(), "property_key"),
    read<{ parcel_key: string; evaluation_lead_id: string }>(
      supabase
        .from("estimate_households")
        .select("parcel_key,evaluation_lead_id")
        .eq("org_id", data.orgId)
        .not("evaluation_lead_id", "is", null),
      "parcel_key",
    ),
    read<{ parcel_key: string; lead_id: string }>(
      supabase
        .from("property_prospects")
        .select("parcel_key,lead_id")
        .eq("org_id", data.orgId)
        .not("lead_id", "is", null),
      "parcel_key",
    ),
  ]);
  const links = [
    ...estimates.map((row) => ({ key: row.parcel_key, id: row.evaluation_lead_id })),
    ...prospects.map((row) => ({ key: row.parcel_key, id: row.lead_id })),
  ];
  const records = new Map(direct.map((row) => [row.id, row]));
  const linkedIds = [...new Set(links.map(({ id }) => id))].filter((id) => !records.has(id));
  for (let offset = 0; offset < linkedIds.length; offset += 100) {
    const linked = await visibleLeads().in("id", linkedIds.slice(offset, offset + 100));
    if (linked.error) throw new Error("Could not check linked leads for these properties.");
    for (const row of linked.data ?? []) records.set(row.id, row);
  }
  for (const { key, id } of [
    ...links,
    ...direct.map((row) => ({ key: row.property_key, id: row.id })),
  ]) {
    const record = records.get(id);
    if (!record) {
      if (!management && data.outcomes) {
        const keys = unresolved.get(id) ?? [];
        keys.push(key);
        unresolved.set(id, keys);
      }
      continue;
    }
    const group = byKey.get(key);
    if (group) group.push(record);
    else byKey.set(key, [record]);
  }
  return { owner, byKey, canViewLeads, management, lifecycle, unresolved };
}

// Only a building footprint may leave this lookup. Never return another rep's
// assessment/unit key, owner, lead ID, workflow or outreach outcome.
async function reservedFootprints(
  orgId: string,
  userId: string,
  townId: number,
  unresolved: Map<string, string[]>,
) {
  const footprints = new Set<string>();
  function add(key: string | null) {
    if (!key) return;
    try {
      const parcel = JSON.parse(key);
      if (
        Array.isArray(parcel) &&
        parcel[0] === townId &&
        typeof parcel[1] === "string" &&
        parcel[1]
      )
        footprints.add(JSON.stringify([townId, parcel[1]]));
    } catch {
      // Older records without a canonical assessment identity have no map location.
    }
  }
  const admin = getSupabaseAdmin();
  const assigned = <Column extends "property_key" | "id">(column: Column) =>
    admin
      .from("leads")
      .select(column)
      .eq("org_id", orgId)
      .neq("assigned_to", userId)
      .neq("status", "lost")
      .is("deleted_at", null);
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await assigned("property_key")
      .like("property_key", `[${townId},%`)
      .order("id")
      .range(offset, offset + 499);
    if (error) throw new Error("Could not check assigned properties.");
    for (const row of data ?? []) add(row.property_key);
    if ((data?.length ?? 0) < 500) break;
  }
  // Some converted properties have only an estimate/prospect link.
  const ids = [...unresolved.keys()];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await assigned("id").in("id", ids.slice(offset, offset + 100));
    if (error) throw new Error("Could not check linked assignments.");
    for (const row of data ?? []) unresolved.get(row.id)?.forEach(add);
  }
  return footprints;
}

export const getStatewideOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => org.parse(raw))
  .handler(async ({ data, context }) => {
    const { access } = await requireParcelAccess(context.supabase, context.userId, data.orgId);
    if (!seesAllHouseholds(access)) throw new Error("Team map access required.");
    return readStatewideOverview();
  });

const overviewBounds = z
  .tuple([
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
  ])
  .refine(([w, s, e, n]) => w <= e && s <= n)
  .optional();

export const getTownHouseholdStatuses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        townId: z.number().int().min(1).max(351),
        owner: z.union([crmUuid(), z.enum(["all", "mine", "unassigned"])]),
        stage: z.enum(PARCEL_CRM_STAGES),
        category: z.enum(PARCEL_CATEGORIES),
        includeMatches: z.boolean().optional(),
        bounds: overviewBounds,
        compactOnly: z.boolean().optional(),
        showRestricted: z.boolean().optional(),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const authorized = await requireParcelAccess(context.supabase, context.userId, data.orgId);
    // A wide viewport needs the overview regardless of its CRM assignments.
    const [assignments, viewportOverview] = await Promise.all([
      readMapAssignments(
        context.supabase,
        context.userId,
        {
          ...data,
          outcomes: true,
        },
        authorized,
      ),
      data.includeMatches ? readTownMapOverview(data.townId, data.compactOnly) : null,
    ]);
    const { owner, byKey, canViewLeads, management, lifecycle, unresolved } = assignments;
    const statuses = Object.fromEntries(
      [...byKey].flatMap(([key, records]) => {
        const outcomes = new Set(
          records
            .filter(
              (record) =>
                (record.assigned_to || !record.is_prelead) &&
                record.status !== "lost" &&
                (record.is_prelead || canViewLeads) &&
                matchesParcelCrmFilter([record], owner, data.stage),
            )
            .map((record) => householdMarker({ ...record, ...lifecycle(record) })),
        );
        const [first] = outcomes;
        return first ? [[key, outcomes.size > 1 ? "mixed" : first] as const] : [];
      }),
    );
    const restricted = !management && data.showRestricted && data.stage === "all";
    const [overview, reserved] = await Promise.all([
      data.includeMatches
        ? viewportOverview
        : restricted || Object.keys(statuses).length
          ? readTownMapOverview(data.townId, data.compactOnly)
          : null,
      restricted ? reservedFootprints(data.orgId, context.userId, data.townId, unresolved) : null,
    ]);
    const locations = new Map<string, [number, number]>();
    if (reserved) {
      for (const point of overview?.points ?? []) {
        if (point.category === "residential" && reserved.has(point.footprint))
          locations.set(point.footprint, point.location);
      }
    }
    // Outreach excludes lost/unassigned records. Match against all authorized records,
    // not just the colored markers, so the town filter retains its usual semantics.
    const matches =
      data.includeMatches && overview
        ? collectTownMapMatches(
            overview.points,
            data.category,
            [],
            new Map(),
            (key) =>
              (data.owner === "all" && data.stage === "all") ||
              Boolean(key && matchesParcelCrmFilter(byKey.get(key) ?? [], owner, data.stage)),
            false,
            data.bounds,
          )
        : null;
    return {
      ...(reserved
        ? {
            restricted: [...reserved].map((footprint) => ({
              footprint,
              location: locations.get(footprint) ?? null,
            })),
          }
        : {}),
      ...(data.includeMatches
        ? { matches: matches && overview ? { ...matches, complete: overview.complete } : null }
        : {}),
      statuses,
      points: (overview?.points ?? []).filter(
        (point) =>
          point.key &&
          statuses[point.key] &&
          (data.category === "all" || data.category === point.category),
      ),
    };
  });

export const getTownMapMatches = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        townId: z.number().int().min(1).max(351),
        owner: z.union([crmUuid(), z.enum(["all", "mine", "unassigned"])]),
        stage: z.enum(PARCEL_CRM_STAGES),
        category: z.enum(PARCEL_CATEGORIES),
        fuels: z
          .array(
            z.custom<ParcelFuel>(
              (value) => typeof value === "string" && Object.hasOwn(FUEL_STYLES, value),
            ),
          )
          .max(7),
        colorByFuel: z.boolean(),
        bounds: overviewBounds,
        compactOnly: z.boolean().optional(),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const authorized = await requireParcelAccess(context.supabase, context.userId, data.orgId);
    const [{ owner, byKey }, overview, fuel] = await Promise.all([
      readMapAssignments(context.supabase, context.userId, data, authorized),
      readTownMapOverview(data.townId, data.compactOnly),
      data.fuels.length || data.colorByFuel ? readTownParcelFuels(data.townId) : null,
    ]);
    if (!overview || (data.fuels.length && fuel?.unavailable)) return null;
    const matches = collectTownMapMatches(
      overview.points,
      data.category,
      data.fuels,
      new Map(fuel?.rows.map(({ parcel_key, fuel }) => [parcel_key, fuel])),
      (key) => {
        if (data.owner === "all" && data.stage === "all") return true;
        return Boolean(key && matchesParcelCrmFilter(byKey.get(key) ?? [], owner, data.stage));
      },
      data.colorByFuel || data.fuels.length > 0,
      data.bounds,
    );
    return { ...matches, complete: overview.complete && !matches.fuelIncomplete };
  });

const parcelKeysInput = org.extend({
  keys: z.array(z.string().min(1).max(250)).min(1).max(100),
});

async function readGeometryBatch(requested: string[]) {
  const saved = new Map<string, ParcelFeature>();
  for (let i = 0; i < requested.length; i += 8) {
    const group = await savedAssignmentParcels(requested.slice(i, i + 8));
    for (const [key, feature] of group) saved.set(key, feature);
  }
  const keys = requested.filter((key) => !saved.has(key));
  const results = await Promise.allSettled(
    Array.from({ length: Math.ceil(keys.length / 25) }, (_, index) =>
      fetchParcelsByKeys(keys.slice(index * 25, (index + 1) * 25)),
    ),
  );
  return {
    parcels: [
      ...saved.values(),
      ...results.flatMap((result) => (result.status === "fulfilled" ? result.value : [])),
    ],
    unavailable: results.some((result) => result.status === "rejected"),
  };
}

// Public assessment facts only. CRM data stays in the separate, role-scoped reads.
export const getParcelOwners = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => parcelKeysInput.parse(raw))
  .handler(async ({ data, context }): Promise<Record<string, string>> => {
    const { access } = await requireParcelAccess(context.supabase, context.userId, data.orgId);
    await requireAssignedCrmAccessReady(context.supabase, access);
    const parcels = await resolveHouseholdAssignmentParcels(data.keys, "owner");
    return Object.fromEntries(
      [...parcels].flatMap(([key, parcel]) =>
        parcel.properties.owner?.trim() ? [[key, parcel.properties.owner.trim()]] : [],
      ),
    );
  });

export const getAssignmentGeometry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => parcelKeysInput.parse(raw))
  .handler(async ({ data, context }) => {
    const { access } = await requireParcelAccess(context.supabase, context.userId, data.orgId);
    await requireAssignedCrmAccessReady(context.supabase, access);
    const { parcels, unavailable } = await readGeometryBatch([...new Set(data.keys)]);
    return {
      parcels: parcels.filter((p) => p.properties.category === "residential"),
      unavailable,
    };
  });

export const listAssignedMapProperties = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        owner: z.union([crmUuid(), z.literal("mine")]),
        stage: z.enum(PARCEL_CRM_STAGES),
        queue: z.boolean().optional(),
        deferGeometry: z.boolean().optional(),
        residentialOnly: z.boolean().optional(),
      })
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
      property_unit?: string | null;
      outreach_status?: string;
      updated_at?: string;
    };
    const records: RecordRow[] = [];
    const pageSize = 250;
    for (let offset = 0; ; offset += pageSize) {
      let query = supabase
        .from("leads")
        .select<string, RecordRow>(
          data.queue
            ? "id,name,address,is_prelead,property_key,property_unit,outreach_status,updated_at"
            : "id,name,address,is_prelead,property_key",
        )
        .eq("org_id", data.orgId)
        .eq("assigned_to", owner)
        .is("deleted_at", null);
      if (data.stage !== "all") query = query.eq("is_prelead", data.stage === "prelead");
      if (data.queue) query = query.neq("status", "lost").order("created_at", { ascending: false });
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
    const deferred =
      data.deferGeometry && data.queue && data.residentialOnly
        ? new Set(missing)
        : new Set<string>();
    let geometryUnavailable = false;
    for (let offset = 0; !deferred.size && offset < missing.length; offset += 100) {
      const result = await readGeometryBatch(missing.slice(offset, offset + 100));
      geometryUnavailable ||= result.unavailable;
      for (const feature of result.parcels) {
        if (feature.properties.key) parcels.set(feature.properties.key, feature);
      }
    }
    if (data.residentialOnly) {
      for (const [key, parcel] of parcels) {
        if (parcel.properties.category !== "residential") parcels.delete(key);
      }
    }
    const visibleRecords = data.residentialOnly
      ? records.filter(({ id }) =>
          [...(linkedKeys.get(id) ?? [])].some((key) => parcels.has(key) || deferred.has(key)),
        )
      : records;
    return {
      parcels: [...parcels.values()],
      missingKeys: [...deferred],
      records: prioritizeDueFollowups(
        visibleRecords,
        visibleRecords.length
          ? await dueHouseholdFollowups(supabase, data.orgId, owner)
          : new Set<string>(),
      ).map(
        ({
          id,
          name,
          address,
          is_prelead,
          followupDue,
          property_key,
          property_unit,
          outreach_status,
          updated_at,
        }) => ({
          id,
          name,
          address,
          isPrelead: is_prelead,
          followupDue,
          ...(data.queue
            ? {
                directKey: property_key,
                observedUpdate: updated_at,
                unit: property_unit ?? null,
                outcome: householdOutcome({ is_prelead, outreach_status }),
              }
            : {}),
          parcelKeys: [...(linkedKeys.get(id) ?? [])].filter(
            (key) => parcels.has(key) || deferred.has(key),
          ),
        }),
      ),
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
    const { access, theme } = await requireOrgMembershipWithTheme(
      supabase,
      userId,
      data.orgId,
      "inbox.view",
    );
    const visibleLeads = () => {
      let query = supabase
        .from("leads")
        .select("id,name,property_unit,assigned_to,is_prelead,status,outreach_status")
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
    const lifecycle = lifecycleFor(theme);
    return records.map((r) => ({
      ...(access.permissions?.includes("leads.view") ? lifecycle(r) : {}),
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
  residentialOnly: z.boolean().optional(),
};
const streetParcel = {
  objectId: z.number().int().positive(),
  expectedFootprint: z.string().min(1).max(300),
  residentialOnly: z.boolean().optional(),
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
    const actor = await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    await requireAssignmentOwners(
      context.supabase,
      data.orgId,
      context.userId,
      actor.customRoleId,
      data.owners,
    );
    const preview = await loadStreetAssignment(data.orgId, data, true);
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
      error?.message.includes("Only a super-admin can assign pre-leads to ")
    )
      throw new Error("Apply migration 0067 to enable administrator self-assignment.");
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

export const getParcelListSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        keys: z.array(z.string().min(1).max(250)).min(1).max(100),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { access, theme } = await requireOrgMembershipWithTheme(
      supabase,
      userId,
      data.orgId,
      "inbox.view",
    );
    const canViewLeads = access.permissions.includes("leads.view");
    const management = seesAllHouseholds(access);
    const keys = [...new Set(data.keys)];
    const keyFilter = parcelKeyFilter(keys);

    let leadsQuery = supabase
      .from("leads")
      .select("id,status,property_key,assigned_to,is_prelead,outreach_status")
      .eq("org_id", data.orgId)
      .neq("status", "lost")
      .is("deleted_at", null)
      .filter("property_key", "in", keyFilter);
    if (!management) leadsQuery = leadsQuery.eq("assigned_to", userId);

    const [leadsResult, prospectsResult] = await Promise.all([
      leadsQuery,
      supabase
        .from("property_prospects")
        .select("parcel_key")
        .eq("org_id", data.orgId)
        .filter("parcel_key", "in", keyFilter),
    ]);

    if (leadsResult.error) throw new Error("Could not load property statuses.");

    const leadRows = (leadsResult.data ?? []).filter(
      (
        row,
      ): row is {
        id: string;
        status: string;
        property_key: string;
        assigned_to: string | null;
        is_prelead: boolean;
        outreach_status: string;
      } => Boolean(row.property_key && (row.is_prelead || canViewLeads)),
    );
    const ownerIds = [
      ...new Set(leadRows.flatMap((row) => (row.assigned_to ? [row.assigned_to] : []))),
    ];
    const profiles = ownerIds.length
      ? await loadActivityProfiles(getSupabaseAdmin(), ownerIds)
      : new Map();

    const ownersByKey: Record<string, { id: string; name: string; avatarPath: string | null }[]> =
      {};
    for (const row of leadRows) {
      if (!row.assigned_to) continue;
      const list = ownersByKey[row.property_key] ?? [];
      if (list.some((item) => item.id === row.assigned_to)) continue;
      const profile = activityActorProfile(profiles, row.assigned_to);
      list.push({ id: row.assigned_to, name: profile.name, avatarPath: profile.avatarPath });
      ownersByKey[row.property_key] = list;
    }

    const savedKeys =
      prospectsResult.error &&
      (prospectsResult.error.code === "42P01" || prospectsResult.error.code === "PGRST205")
        ? []
        : [...new Set((prospectsResult.data ?? []).map((row) => row.parcel_key).filter(Boolean))];

    const lifecycle = lifecycleFor(theme);
    const statusesByKey: Record<string, HouseholdMarker> = {};
    for (const row of leadRows) {
      const marker = householdMarker({ ...row, ...lifecycle(row) });
      const previous = statusesByKey[row.property_key];
      statusesByKey[row.property_key] = previous && previous !== marker ? "mixed" : marker;
    }
    return { ownersByKey, savedKeys, statusesByKey };
  });
