import { leadListInputSchema as listInput } from "./lead-list-input";
import { crmUuid } from "@/lib/validation";
import { requireConversionContact, requireLeadRecord } from "./record-access.server";
import { savedLeadEstimateValue } from "./lead-estimate-value.server";
import { requireActiveLeadOwner } from "./lead-ownership.server";
import { partnerStageLabels } from "./lead-installation";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import { leadPlacementFilter, withLeadPlacement } from "./lead-placement";
import {
  activityInputSchema,
  activityDescription,
  activityDetails,
  canLogActivity,
} from "@/lib/lead-activity";
import { loadActivityProfiles, activityActorProfile } from "@/lib/activity-actors.server";
import {
  LEADS_PAGE_SIZE,
  LEAD_STATUSES,
  SERVICE_TYPES,
  leadInputSchema,
  manualLeadInputSchema,
  leadNoteSchema,
  leadUpdateSchema,
  type LeadStatus,
  type ServiceType,
} from "@/lib/schemas";
import {
  calculateStageDeadline,
  WORKFLOW_TYPES,
  WORKFLOW_ID_PATTERN,
  configuredWorkflow,
  workflowOptions,
  proposalStageError,
  stagesForWorkflow,
  WORKFLOW_LABELS,
  type WorkflowType,
  type StageDeadlineInfo,
  type OrgWorkflowConfig,
} from "@/lib/workflow";
import {
  getOrgWorkflowConfig,
  getOrgLeadWorkflows,
  getLeadWorkflow,
  updateLeadWorkflow,
  type LeadWorkflowRecord,
} from "@/lib/workflow.server";

export type Lead = {
  id: string;
  org_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  service_type: ServiceType;
  status: LeadStatus;
  source: string;
  estimated_value: number | null;
  notes: string | null;
  lost_reason: string | null;
  assigned_to: string | null;
  created_at: string;
  installation_stage?: string;
  workflow_type?: WorkflowType;
  stage_updated_at?: string;
  stage_due_date?: string | null;
  deadline_info?: StageDeadlineInfo;
  status_color?: string;
  status_label?: string;
};

const LEAD_COLUMNS =
  "id, org_id, name, email, phone, address, service_type, status, source, estimated_value, notes, lost_reason, assigned_to, created_at";

/** Returns a valid owner id for the org, or null. Rejects non-members. */
async function resolveOwner(
  supabase: SupabaseClient,
  orgId: string,
  assignedTo: string | undefined,
): Promise<string | null> {
  if (!assignedTo) return null;
  const { data } = await supabase
    .from("organization_members")
    .select("user_id")
    .eq("org_id", orgId)
    .eq("user_id", assignedTo)
    .maybeSingle();
  if (!data) throw new Error("Owner must be a member of this organization");
  return assignedTo;
}

export const listLeads = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => listInput.parse(input))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ leads: Lead[]; total: number; page: number; config: OrgWorkflowConfig }> => {
      const { supabase, userId } = context;
      await requireOrgMembership(
        supabase,
        userId,
        data.orgId,
        data.mode === "inbox" || data.mode === "all" ? "inbox.view" : undefined,
      );

      const from = (data.page - 1) * LEADS_PAGE_SIZE;
      const buildQuery = (legacy: boolean) => {
        let query = supabase
          .from("leads")
          .select(LEAD_COLUMNS, { count: "exact" })
          .eq("org_id", data.orgId)
          .is("deleted_at", null);
        if (data.record) query = query.eq("id", data.record);
        if (data.mode !== "all")
          query = query.or(leadPlacementFilter(data.mode, data.inboxTab, legacy));
        if (data.wonOnly) query = query.eq("status", "won");
        else if (data.status) query = query.eq("status", data.status);
        if (data.serviceType) query = query.eq("service_type", data.serviceType);
        if (data.owner === "unassigned") query = query.is("assigned_to", null);
        else if (data.owner) query = query.eq("assigned_to", data.owner);
        if (data.search) {
          const term = `%${data.search}%`;
          query = query.or(`name.ilike.${term},email.ilike.${term},phone.ilike.${term}`);
        }

        return query;
      };
      const [workflowConfig, leadWorkflows] = await Promise.all([
        getOrgWorkflowConfig(getSupabaseAdmin(), data.orgId),
        getOrgLeadWorkflows(getSupabaseAdmin(), data.orgId),
      ]);
      const load = async (
        legacy: boolean,
      ): Promise<{
        data: Lead[] | null;
        count: number | null;
        error: { code?: string; message: string } | null;
      }> => {
        let query = buildQuery(legacy);
        if (data.installationStage && data.installationStage !== "all") {
          const stageFilter = data.installationStage;
          const matchingIds = Object.entries(leadWorkflows)
            .filter(([, workflow]) => {
              const stage = workflow.installation_stage ?? "not_started";
              return (
                (workflow.workflow_type ? workflow.workflow_type + ":" + stage : stage) ===
                stageFilter
              );
            })
            .map(([id]) => id);
          if (stageFilter === "unassigned") {
            const assigned = Object.keys(leadWorkflows).filter((id) =>
              Boolean(leadWorkflows[id]?.workflow_type),
            );
            if (assigned.length) query = query.not("id", "in", "(" + assigned.join(",") + ")");
          } else if (stageFilter === "not_started") {
            const startedIds = Object.keys(leadWorkflows).filter(
              (id) =>
                leadWorkflows[id]?.workflow_type ||
                leadWorkflows[id]?.installation_stage !== "not_started",
            );
            if (startedIds.length) query = query.not("id", "in", "(" + startedIds.join(",") + ")");
          } else {
            if (!matchingIds.length)
              return Promise.resolve({ data: [] as Lead[], count: 0, error: null });
            query = query.in("id", matchingIds);
          }
        }
        return query
          .order("created_at", { ascending: false })
          .range(from, from + LEADS_PAGE_SIZE - 1);
      };
      const { data: rows, count, error } = await withLeadPlacement(load);

      if (error) throw new Error(`Could not load leads: ${error.message}`);

      const leads: Lead[] = (rows ?? []).map((row: Lead) => {
        const wf = leadWorkflows[row.id];
        const stage = wf?.installation_stage ?? "not_started";
        const stageStartedAt = wf?.stage_updated_at ?? row.created_at;
        const customDueDate = wf?.stage_due_date ?? null;
        const deadline_info = calculateStageDeadline({
          installationStage: stage,
          stageStartedAt,
          customDueDate,
          workflowConfig: {
            ...workflowConfig,
            stages: stagesForWorkflow(workflowConfig, wf?.workflow_type),
          },
        });

        const matchedStatus = workflowConfig.leadStatuses?.find((s) => s.id === row.status);

        return {
          ...(row as Lead),
          installation_stage: stage,
          ...(wf?.workflow_type ? { workflow_type: wf.workflow_type } : {}),
          stage_updated_at: stageStartedAt,
          stage_due_date: customDueDate,
          deadline_info,
          ...(matchedStatus?.color !== undefined ? { status_color: matchedStatus.color } : {}),
          status_label: matchedStatus?.name ?? row.status,
        };
      });

      return { leads, total: count ?? 0, page: data.page, config: workflowConfig };
    },
  );

export const getInboxCount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<{ count: number }> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "inbox.view");

    const { count, error } = await withLeadPlacement((legacy) =>
      supabase
        .from("leads")
        .select("id", { count: "exact", head: true })
        .eq("org_id", data.orgId)
        .is("deleted_at", null)
        .or(leadPlacementFilter("inbox", "pending", legacy)),
    );

    if (error) throw new Error("Could not count incoming inquiries.");
    return { count: count ?? 0 };
  });

export const getLeadConversionPreview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => z.object({ orgId: crmUuid(), leadId: crmUuid() }).parse(raw))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "inbox.qualify");
    const lead = await context.supabase
      .from("leads")
      .select("estimated_value,assigned_to")
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .eq("is_prelead", true)
      .is("deleted_at", null)
      .maybeSingle();
    if (lead.error || !lead.data)
      throw new Error("This inquiry is no longer available for conversion.");
    const estimate = await savedLeadEstimateValue(getSupabaseAdmin(), data.orgId, data.leadId);
    return {
      estimatedValue: estimate.value ?? lead.data.estimated_value ?? null,
      unavailable: estimate.unavailable,
    };
  });

export const qualifyWebsiteLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        leadId: crmUuid(),
        status: z.literal("qualified").default("qualified"),
        workflowType: z.string().regex(WORKFLOW_ID_PATTERN).max(80).default("general_rebates"),
        assignedTo: crmUuid("Assign an active team member before converting."),
        estimatedValue: z.number().min(0).max(100_000_000).optional(),
        notes: z.string().max(2000).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "inbox.qualify");

    await requireLeadRecord(supabase, userId, data.orgId, data.leadId);
    const access = await requireOrgMembership(supabase, userId, data.orgId);
    if (access.role !== "admin") {
      const { data: current } = await supabase
        .from("leads")
        .select("assigned_to")
        .eq("org_id", data.orgId)
        .eq("id", data.leadId)
        .maybeSingle();
      if (!current || data.assignedTo !== current.assigned_to)
        throw new Error("Only Admins can reassign households.");
    }
    await requireConversionContact(supabase, data.orgId, data.leadId);
    const owner = await requireActiveLeadOwner(supabase, data.orgId, data.assignedTo);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const savedValue = await savedLeadEstimateValue(getSupabaseAdmin(), data.orgId, data.leadId);
    if (savedValue.unavailable)
      throw new Error("Apply migration 0025 before converting pre-leads.");
    const config = await getOrgWorkflowConfig(getSupabaseAdmin(), data.orgId);
    if (!configuredWorkflow(config, data.workflowType))
      throw new Error("Choose a configured workflow.");
    const { data: updated, error } = await getSupabaseAdmin().rpc("convert_prelead_workflow", {
      p_org_id: data.orgId,
      p_lead_id: data.leadId,
      p_type: data.workflowType,
      p_default_stage: stagesForWorkflow(config, data.workflowType)[0],
      p_status: data.status,
      p_owner: owner,
      p_value: savedValue.value ?? data.estimatedValue ?? null,
    });
    if (error || !updated) {
      if (error?.code === "PGRST202")
        throw new Error("Workflow conversion requires migration 0014.");
      throw new Error(
        error
          ? "Could not qualify the lead."
          : "This pre-lead has already moved or is unavailable.",
      );
    }

    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: "lead_qualified",
      description: `Inquiry moved to ${workflowOptions(config).find((o) => o.id === data.workflowType)?.name} (status: ${data.status})`,
      metadata: {
        status: data.status,
        workflow_type: data.workflowType,
        assigned_to: owner,
        estimated_value: savedValue.value ?? data.estimatedValue,
      },
    });

    if (data.notes && data.notes.trim()) {
      await supabase.from("lead_notes").insert({
        org_id: data.orgId,
        lead_id: data.leadId,
        user_id: userId,
        content: `Qualification note:\n${data.notes.trim()}`,
      });
    }

    return { ok: true, lead: { id: data.leadId, status: data.status } };
  });

export const rejectWebsiteLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        leadId: crmUuid(),
        reason: z.string().trim().min(1, "Please provide a reason").max(300),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "inbox.qualify");

    const { data: updated, error } = await withLeadPlacement((legacy) =>
      supabase
        .from("leads")
        .update({
          status: "lost",
          lost_reason: data.reason,
          updated_at: new Date().toISOString(),
        })
        .eq("org_id", data.orgId)
        .eq("id", data.leadId)
        .is("deleted_at", null)
        .or(leadPlacementFilter("inbox", "pending", legacy))
        .select("id, name")
        .single(),
    );

    if (error || !updated) {
      throw new Error(`Could not archive inquiry: ${error?.message || "Not found"}`);
    }

    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: "inquiry_rejected",
      description: `Inquiry rejected from Inbox: ${data.reason}`,
      metadata: { reason: data.reason },
    });

    return { ok: true, lead: updated };
  });

export type LeadDetail = {
  workflowOptions: ReturnType<typeof workflowOptions>;
  workflowConfig: OrgWorkflowConfig;
  proposalError: string | null;
  lead: Lead;
  workflow: LeadWorkflowRecord & { deadline_info: StageDeadlineInfo };
  stages: import("./workflow").InstallationStageDefinition[];
  notes: {
    id: string;
    content: string;
    created_at: string;
    author: string;
    avatarPath: string | null;
  }[];
  activities: {
    id: string;
    event_type: string;
    description: string | null;
    created_at: string;
    actor: string;
    avatarPath: string | null;
    note: string;
    occurredAt: string;
  }[];
};

export const getLead = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid(), leadId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<LeadDetail> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);

    const { data: lead, error } = await supabase
      .from("leads")
      .select(LEAD_COLUMNS)
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !lead) throw new Error("Lead not found");

    const [
      { data: notes, error: notesError },
      { data: activities, error: activitiesError },
      leadWf,
      workflowConfig,
      savedEstimate,
    ] = await Promise.all([
      supabase
        .from("lead_notes")
        .select("id, user_id, content, created_at")
        .eq("org_id", data.orgId)
        .eq("lead_id", data.leadId)
        .order("created_at", { ascending: false }),
      supabase
        .from("lead_activities")
        .select("id, actor_id, event_type, description, metadata, created_at")
        .eq("org_id", data.orgId)
        .eq("lead_id", data.leadId)
        .order("created_at", { ascending: false }),
      getLeadWorkflow(getSupabaseAdmin(), data.orgId, data.leadId),
      getOrgWorkflowConfig(getSupabaseAdmin(), data.orgId),
      lead.estimated_value == null
        ? savedLeadEstimateValue(getSupabaseAdmin(), data.orgId, data.leadId)
        : Promise.resolve({ value: null }),
    ]);

    if (notesError || activitiesError) {
      const error = notesError ?? activitiesError;
      console.error("Lead timeline lookup failed", { code: error?.code, message: error?.message });
      throw new Error("Could not load lead timeline");
    }
    const actors = await loadActivityProfiles(supabase, [
      ...(notes ?? []).map((n) => n["user_id"] as string | null),
      ...(activities ?? []).map((a) => a["actor_id"] as string | null),
    ]);

    const stages = partnerStageLabels(
      stagesForWorkflow(workflowConfig, leadWf.workflow_type),
      leadWf,
    );
    const deadline_info = calculateStageDeadline({
      installationStage: leadWf.installation_stage,
      stageStartedAt: leadWf.stage_updated_at,
      customDueDate: leadWf.stage_due_date,
      workflowConfig: { ...workflowConfig, stages },
    });

    const matchedStatus = workflowConfig.leadStatuses?.find(
      (s) => s.id === (lead as unknown as Lead).status,
    );

    const fullLead: Lead = {
      ...(lead as unknown as Lead),
      estimated_value: lead.estimated_value ?? savedEstimate.value,
      installation_stage: leadWf.installation_stage,
      stage_updated_at: leadWf.stage_updated_at,
      stage_due_date: leadWf.stage_due_date,
      deadline_info,
      ...(matchedStatus?.color !== undefined ? { status_color: matchedStatus.color } : {}),
      status_label: matchedStatus?.name ?? (lead as unknown as Lead).status,
    };

    return {
      lead: fullLead,
      workflowOptions: workflowOptions(workflowConfig),
      workflowConfig,
      proposalError: proposalStageError(workflowConfig, leadWf),
      stages,
      workflow: {
        ...leadWf,
        deadline_info,
      },
      notes: (notes ?? []).map((n) => {
        const author = activityActorProfile(actors, n["user_id"] as string | null);
        return {
          id: n["id"] as string,
          content: n["content"] as string,
          created_at: n["created_at"] as string,
          author: author.name,
          avatarPath: author.avatarPath,
        };
      }),
      activities: (activities ?? [])
        .map((a) => {
          const actor = activityActorProfile(actors, a["actor_id"] as string | null);
          return {
            id: a["id"] as string,
            event_type: a["event_type"] as string,
            description: (a["description"] as string | null) ?? null,
            created_at: a["created_at"] as string,
            actor: actor.name,
            avatarPath: actor.avatarPath,
            ...activityDetails(a["metadata"], a["created_at"] as string),
          };
        })
        .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)),
    };
  });

export const createLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), lead: manualLeadInputSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.create");

    const payload = data.lead;
    if (access.role !== "admin" && payload.assigned_to && payload.assigned_to !== userId)
      throw new Error("You can only assign a new lead to yourself.");
    const assignedTo =
      access.role !== "admin"
        ? userId
        : payload.assigned_to
          ? await requireActiveLeadOwner(supabase, data.orgId, payload.assigned_to)
          : null;
    // INSERT RETURNING evaluates the read policy before its lookup can see the new row.
    const id = crypto.randomUUID();
    const { error } = await supabase.from("leads").insert({
      id,
      org_id: data.orgId,
      created_by: userId,
      name: payload.name,
      email: payload.email ? payload.email : null,
      phone: payload.phone ?? null,
      address: payload.address ?? null,
      service_type: "hvac",
      status: payload.status,
      source: payload.source ?? "manual",
      estimated_value: payload.estimated_value ?? null,
      notes: payload.notes ?? null,
      assigned_to: assignedTo,
    });

    if (error) {
      if (error.code === "42501")
        throw new Error("Your workspace access does not allow you to create this lead.");
      if (error.code === "23514" && /leads_(check|contact_or_property)/.test(error.message))
        throw new Error("Provide at least an email or a phone number.");
      if (error.code === "23503")
        throw new Error(
          "The workspace or lead owner is no longer available. Refresh and try again.",
        );
      throw new Error("The lead could not be saved. Try again.");
    }

    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: id,
      actor_id: userId,
      event_type: "lead_created",
      description: "Lead created manually",
      metadata: { source: payload.source ?? "manual" },
    });

    return { id };
  });

export const updateLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), leadId: crmUuid(), lead: leadUpdateSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");

    const payload = data.lead;
    await requireLeadRecord(supabase, userId, data.orgId, data.leadId);
    const assignedTo = await resolveOwner(supabase, data.orgId, payload.assigned_to || undefined);
    const { error } = await supabase
      .from("leads")
      .update({
        name: payload.name,
        email: payload.email ? payload.email : null,
        phone: payload.phone ?? null,
        address: payload.address ?? null,
        service_type: payload.service_type,
        source: payload.source ?? "manual",
        ...(payload.estimated_value !== undefined
          ? { estimated_value: payload.estimated_value }
          : {}),
        notes: payload.notes ?? null,
        assigned_to: assignedTo,
      })
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .is("deleted_at", null);
    if (error) throw new Error("Could not update the lead");

    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: "lead_updated",
      description: "Lead details updated",
      metadata: {},
    });

    return { ok: true };
  });

export const updateLeadStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        leadId: crmUuid(),
        status: z.enum(LEAD_STATUSES),
        lostReason: z.string().trim().max(500).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");

    const { data: current } = await supabase
      .from("leads")
      .select("status")
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!current) throw new Error("Lead not found");
    const from = current["status"] as LeadStatus;
    if (data.status === "won" && from !== "won")
      throw new Error("Complete the final installation step to mark this lead Won.");

    const lostReason = data.status === "lost" ? data.lostReason || null : null;
    const { error } = await supabase
      .from("leads")
      .update({ status: data.status, lost_reason: lostReason })
      .eq("org_id", data.orgId)
      .eq("id", data.leadId);
    if (error) throw new Error("Could not update the lead status");

    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: "status_changed",
      description: `Status changed from ${from} to ${data.status}`,
      metadata: { from, to: data.status, lost_reason: lostReason },
    });

    return { ok: true };
  });

export const logLeadActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        leadId: crmUuid(),
        activity: activityInputSchema,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const membership = await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    if (!canLogActivity(membership.role))
      throw new Error("Only admin and sales members can log activity");
    const { data: lead, error: leadError } = await supabase
      .from("leads")
      .select("id, status")
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .is("deleted_at", null)
      .maybeSingle();
    if (leadError || !lead) throw new Error("Lead not found");

    const occurredAt = data.activity.occurredAt ?? new Date().toISOString();
    const { error } = await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: `${data.activity.type}_logged`,
      description: activityDescription(data.activity),
      metadata: {
        type: data.activity.type,
        outcome: data.activity.outcome ?? null,
        note: data.activity.note,
        occurred_at: occurredAt,
      },
    });
    if (error) throw new Error("Could not save activity");
    return { ok: true, suggestContacted: lead["status"] === "new" };
  });

export const addLeadNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), leadId: crmUuid(), note: leadNoteSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");

    const { error } = await supabase.from("lead_notes").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      user_id: userId,
      content: data.note.content,
    });
    if (error) throw new Error("Could not save the note");

    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: "note_added",
      description: "Note added",
      metadata: {},
    });

    return { ok: true };
  });

export const deleteLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid(), leadId: crmUuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "admin");

    const { error } = await supabase
      .from("leads")
      .update({ deleted_at: new Date().toISOString() })
      .eq("org_id", data.orgId)
      .eq("id", data.leadId);
    if (error) throw new Error("Could not delete the lead");

    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: "lead_archived",
      description: "Lead archived (soft-deleted)",
      metadata: {},
    });

    return { ok: true };
  });

const filterInput = listInput.omit({ page: true });

/** Returns the current filtered lead list as CSV text (max 5000 rows). */
export const exportLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => filterInput.parse(input))
  .handler(async ({ data, context }): Promise<{ csv: string; count: number }> => {
    const { supabase, userId } = context;
    await requireOrgMembership(
      supabase,
      userId,
      data.orgId,
      data.mode === "inbox" ? "inbox.view" : undefined,
    );
    const { toCsv, CSV_HEADERS } = await import("@/lib/lead-import");

    const load = (legacy: boolean) => {
      let query = supabase
        .from("leads")
        .select(LEAD_COLUMNS)
        .eq("org_id", data.orgId)
        .is("deleted_at", null);
      if (data.mode !== "all")
        query = query.or(leadPlacementFilter(data.mode, data.inboxTab, legacy));
      if (data.wonOnly) query = query.eq("status", "won");
      else if (data.status) query = query.eq("status", data.status);
      if (data.serviceType) query = query.eq("service_type", data.serviceType);
      if (data.owner === "unassigned") query = query.is("assigned_to", null);
      else if (data.owner) query = query.eq("assigned_to", data.owner);
      if (data.search) {
        const term = `%${data.search}%`;
        query = query.or(`name.ilike.${term},email.ilike.${term},phone.ilike.${term}`);
      }
      return query.order("created_at", { ascending: false }).limit(5000);
    };
    const [{ data: rows, error }, { data: members }, workflowConfig, leadWorkflows] =
      await Promise.all([
        withLeadPlacement(load),
        supabase.from("organization_members").select("user_id").eq("org_id", data.orgId),
        getOrgWorkflowConfig(getSupabaseAdmin(), data.orgId),
        getOrgLeadWorkflows(getSupabaseAdmin(), data.orgId),
      ]);
    if (error) throw new Error("Could not export leads");

    const memberIds = [...new Set((members ?? []).map((m) => m["user_id"] as string))];
    const { data: memberProfiles } =
      memberIds.length > 0
        ? await supabase.from("profiles").select("id, email").in("id", memberIds)
        : { data: [] };

    const emailById = new Map<string, string>();
    for (const p of memberProfiles ?? []) {
      if (p.email) emailById.set(p.id, p.email);
    }
    const leads = (rows ?? []) as unknown as Lead[];
    const csv = toCsv(
      [...CSV_HEADERS, "created_at", "deadline_status"],
      leads.map((l) => {
        const wf = leadWorkflows[l.id];
        const stage = wf?.installation_stage ?? "not_started";
        const deadline = calculateStageDeadline({
          installationStage: stage,
          stageStartedAt: wf?.stage_updated_at ?? l.created_at,
          customDueDate: wf?.stage_due_date,
          workflowConfig: {
            ...workflowConfig,
            stages: stagesForWorkflow(workflowConfig, wf?.workflow_type),
          },
        });

        return [
          l.name,
          l.email,
          l.phone,
          l.address,
          l.service_type,
          l.status,
          l.source,
          l.estimated_value,
          l.notes,
          l.assigned_to ? (emailById.get(l.assigned_to) ?? "") : "",
          stage,
          l.created_at,
          deadline.label,
        ];
      }),
    );
    return { csv, count: leads.length };
  });

export type CsvPreviewRow = {
  rowNumber: number;
  data: Record<string, string>;
  isValid: boolean;
  isDuplicate: boolean;
  error?: string;
};

export type CsvPreviewResult = {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  previewRows: CsvPreviewRow[];
};

/** Previews and validates CSV rows with duplicate detection before committing. */
export const previewCsvImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), csv: z.string().min(1).max(2_000_000) }).parse(input),
  )
  .handler(async ({ data, context }): Promise<CsvPreviewResult> => {
    const { supabase, userId } = context;
    const importAccess = await requireOrgMembership(supabase, userId, data.orgId, "leads.create");
    const { parseCsv, csvToRecords, normalizeEmail, normalizePhone, CSV_MAX_ROWS } =
      await import("@/lib/lead-import");
    const { findDuplicateLead } = await import("@/lib/lead-dedupe");

    const records = csvToRecords(parseCsv(data.csv));
    if (records.length === 0) throw new Error("The file has no lead rows. Check the header row.");
    if (records.length > CSV_MAX_ROWS) {
      throw new Error(
        `Preview supports up to ${CSV_MAX_ROWS} rows at a time (this file has ${records.length}).`,
      );
    }

    const { data: members } = await supabase
      .from("organization_members")
      .select("user_id")
      .eq("org_id", data.orgId);
    const memberIds = [...new Set((members ?? []).map((m) => m["user_id"] as string))];
    const { data: memberProfiles } =
      memberIds.length > 0
        ? await supabase.from("profiles").select("id, email").in("id", memberIds)
        : { data: [] };

    const ownerByEmail = new Map<string, string>();
    for (const p of memberProfiles ?? []) {
      if (p.email) ownerByEmail.set(p.email.toLowerCase(), p.id);
    }

    const seen = new Set<string>();
    const previewRows: CsvPreviewRow[] = [];
    let validCount = 0;
    let invalidCount = 0;
    let duplicateCount = 0;

    for (const [i, rec] of records.entries()) {
      const rowNum = i + 2;
      const parsed = leadInputSchema.safeParse({
        name: rec["name"] ?? "",
        email: rec["email"] ?? "",
        phone: rec["phone"] || undefined,
        address: rec["address"] || undefined,
        service_type: (rec["service_type"] || "solar").toLowerCase(),
        status: (rec["status"] || "new").toLowerCase(),
        source: rec["source"] || undefined,
        estimated_value: rec["estimated_value"]
          ? rec["estimated_value"].replace(/[$,\s]/g, "")
          : undefined,
        notes: rec["notes"] || undefined,
      });

      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const error = `${issue?.path.join(".") || "row"}: ${issue?.message ?? "invalid"}`;
        previewRows.push({
          rowNumber: rowNum,
          data: rec,
          isValid: false,
          isDuplicate: false,
          error,
        });
        invalidCount++;
        continue;
      }

      const lead = parsed.data;
      const ownerEmail = (rec["owner_email"] ?? "").toLowerCase();
      const ownerId = ownerEmail ? ownerByEmail.get(ownerEmail) : undefined;
      if (importAccess.role !== "admin" && ownerId && ownerId !== userId) {
        previewRows.push({
          rowNumber: rowNum,
          data: rec,
          isValid: false,
          isDuplicate: false,
          error: "Only Admins can assign households to another user.",
        });
        invalidCount++;
        continue;
      }
      if (ownerEmail && !ownerId) {
        previewRows.push({
          rowNumber: rowNum,
          data: rec,
          isValid: false,
          isDuplicate: false,
          error: `owner_email: ${ownerEmail} is not on this team`,
        });
        invalidCount++;
        continue;
      }

      const keys = [normalizeEmail(lead.email), normalizePhone(lead.phone)].filter(
        Boolean,
      ) as string[];
      if (keys.some((k) => seen.has(k))) {
        previewRows.push({
          rowNumber: rowNum,
          data: rec,
          isValid: false,
          isDuplicate: true,
          error: "Duplicate of an earlier row in this file",
        });
        duplicateCount++;
        continue;
      }

      const isExisting = await findDuplicateLead(
        getSupabaseAdmin(),
        data.orgId,
        lead.email,
        lead.phone,
      );
      if (isExisting) {
        previewRows.push({
          rowNumber: rowNum,
          data: rec,
          isValid: false,
          isDuplicate: true,
          error: "A lead with this email or phone already exists in the database",
        });
        duplicateCount++;
        continue;
      }

      keys.forEach((k) => seen.add(k));
      previewRows.push({
        rowNumber: rowNum,
        data: rec,
        isValid: true,
        isDuplicate: false,
      });
      validCount++;
    }

    return {
      totalRows: records.length,
      validCount,
      invalidCount,
      duplicateCount,
      previewRows,
    };
  });

export type ImportResult = {
  imported: number;
  skipped: { row: number; reason: string }[];
};

/** Imports up to CSV_MAX_ROWS leads. Invalid and duplicate rows are skipped and reported. */
export const importLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        csv: z.string().min(1).max(2_000_000),
        defaultSource: z.string().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<ImportResult> => {
    const { supabase, userId } = context;
    const importAccess = await requireOrgMembership(supabase, userId, data.orgId, "leads.create");
    const {
      parseCsv,
      csvToRecords,
      normalizeEmail,
      normalizePhone,
      normalizeSource,
      CSV_MAX_ROWS,
    } = await import("@/lib/lead-import");
    const { findDuplicateLead } = await import("@/lib/lead-dedupe");
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();

    const records = csvToRecords(parseCsv(data.csv));
    if (records.length === 0) throw new Error("The file has no lead rows. Check the header row.");
    if (records.length > CSV_MAX_ROWS) {
      throw new Error(
        `Import up to ${CSV_MAX_ROWS} rows at a time (this file has ${records.length}).`,
      );
    }

    const { data: members } = await supabase
      .from("organization_members")
      .select("user_id")
      .eq("org_id", data.orgId);
    const memberIds = [...new Set((members ?? []).map((m) => m["user_id"] as string))];
    const { data: memberProfiles } =
      memberIds.length > 0
        ? await supabase.from("profiles").select("id, email").in("id", memberIds)
        : { data: [] };

    const ownerByEmail = new Map<string, string>();
    for (const p of memberProfiles ?? []) {
      if (p.email) ownerByEmail.set(p.email.toLowerCase(), p.id);
    }

    const seen = new Set<string>();
    const skipped: ImportResult["skipped"] = [];
    let imported = 0;

    for (const [i, rec] of records.entries()) {
      const rowNum = i + 2; // header is row 1
      const parsed = leadInputSchema.safeParse({
        name: rec["name"] ?? "",
        email: rec["email"] ?? "",
        phone: rec["phone"] || undefined,
        address: rec["address"] || undefined,
        service_type: (rec["service_type"] || "solar").toLowerCase(),
        status: (rec["status"] || "new").toLowerCase(),
        source: rec["source"] || undefined,
        estimated_value: rec["estimated_value"]
          ? rec["estimated_value"].replace(/[$,\s]/g, "")
          : undefined,
        notes: rec["notes"] || undefined,
      });
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        skipped.push({
          row: rowNum,
          reason: `${issue?.path.join(".") || "row"}: ${issue?.message ?? "invalid"}`,
        });
        continue;
      }
      const lead = parsed.data;
      const ownerEmail = (rec["owner_email"] ?? "").toLowerCase();
      const ownerId = ownerEmail ? ownerByEmail.get(ownerEmail) : undefined;
      if (importAccess.role !== "admin" && ownerId && ownerId !== userId) {
        skipped.push({ row: rowNum, reason: "Only Admins can assign households to another user." });
        continue;
      }
      if (ownerEmail && !ownerId) {
        skipped.push({ row: rowNum, reason: `owner_email: ${ownerEmail} is not on this team` });
        continue;
      }

      const keys = [normalizeEmail(lead.email), normalizePhone(lead.phone)].filter(
        Boolean,
      ) as string[];
      if (keys.some((k) => seen.has(k))) {
        skipped.push({ row: rowNum, reason: "Duplicate of an earlier row in this file" });
        continue;
      }
      if (await findDuplicateLead(getSupabaseAdmin(), data.orgId, lead.email, lead.phone)) {
        skipped.push({ row: rowNum, reason: "A lead with this email or phone already exists" });
        continue;
      }
      keys.forEach((k) => seen.add(k));

      const intakeImport = data.defaultSource === "pre-lead";
      const source = intakeImport
        ? "pre-lead"
        : normalizeSource(lead.source, data.defaultSource ?? "crm-import");
      const { data: inserted, error } = await supabase
        .from("leads")
        .insert({
          org_id: data.orgId,
          created_by: userId,
          name: lead.name,
          email: lead.email ? lead.email : null,
          phone: lead.phone ?? null,
          address: lead.address ?? null,
          service_type: lead.service_type,
          status: intakeImport ? "new" : lead.status,
          source,
          estimated_value: lead.estimated_value ?? null,
          notes: lead.notes ?? null,
          assigned_to: ownerId ?? (importAccess.role === "admin" ? null : userId),
        })
        .select("id")
        .single();
      if (error || !inserted) {
        skipped.push({ row: rowNum, reason: "Could not save this row" });
        continue;
      }

      const leadId = inserted["id"] as string;

      // Handle installation stage if specified
      if (!intakeImport && rec["installation_stage"]) {
        const rawStage = rec["installation_stage"].toLowerCase().replace(/[\s-]+/g, "_");
        await updateLeadWorkflow({
          admin,
          orgId: data.orgId,
          leadId,
          stageId: rawStage,
          stageName: rec["installation_stage"],
          notes: "Imported with stage from CSV",
        });
      }

      await supabase.from("lead_activities").insert({
        org_id: data.orgId,
        lead_id: leadId,
        actor_id: userId,
        event_type: "lead_created",
        description: "Lead imported from CSV",
        metadata: { source: "csv_import" },
      });
      imported++;
    }

    return { imported, skipped };
  });
