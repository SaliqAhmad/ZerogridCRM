import { leadListInputSchema as listInput } from "./lead-list-input";
import { canMoveHouseholdToLeads, seesAllHouseholds } from "./household-sales";
import { TASK_ACTIVITY_FILTER } from "./tasks.functions";
import { preLeadEstimateGenerationEnabled } from "./prelead-estimates";
import { findDuplicateLead } from "./lead-dedupe";
import {
  csvImportSource,
  leadImportIssue,
  normalizeEmail,
  normalizePhone,
  parseLeadImportRow,
  readLeadImportCsv,
} from "./lead-import";
import { crmUuid } from "@/lib/validation";
import {
  crmReadClient,
  requireLeadRecord,
  requireLeadRecordForMember,
} from "./record-access.server";
import { fetchParcels, requireParcelAccess } from "./parcels.server";
import { searchLocation, singleParcelSelection } from "./parcels";
import { isMultifamily, unitKey } from "./properties/household";
import { estimateSchemaUnavailable } from "./household-estimates.server";
import { estimateLeadValue } from "./lead-estimate-value";
import { savedLeadEstimateValue } from "./lead-estimate-value.server";
import { conversionOwner, requireActiveLeadOwner } from "./lead-ownership.server";
import { partnerStageLabels } from "./lead-installation";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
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
  SERVICE_TYPES,
  manualLeadInputSchema,
  leadNoteSchema,
  leadUpdateSchema,
  leadContactFields,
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
  getOrgWorkflowSnapshot,
  getLeadWorkflow,
  updateLeadWorkflow,
  type LeadWorkflowRecord,
} from "@/lib/workflow.server";
import {
  isManualJDriveEnabled,
  isManualJTestLead,
  manualJDriveSource,
} from "@/lib/manual-j-drive.server";
import { isInstallationTestLead } from "@/lib/installation-test.server";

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

const filterInput = listInput.omit({ page: true });

function buildLeadQuery(
  supabase: SupabaseClient,
  data: z.output<typeof filterInput>,
  legacy: boolean,
  columns = LEAD_COLUMNS,
  count?: "exact",
) {
  let query = supabase
    .from("leads")
    .select(columns, count ? { count } : undefined)
    .eq("org_id", data.orgId)
    .is("deleted_at", null);
  if (data.mode !== "all") query = query.or(leadPlacementFilter(data.mode, data.inboxTab, legacy));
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
}

function filterLeadStage(
  query: ReturnType<typeof buildLeadQuery>,
  stageFilter: string,
  leadWorkflows: Record<string, LeadWorkflowRecord>,
) {
  const workflows = Object.entries(leadWorkflows);
  if (stageFilter === "unassigned" || stageFilter === "not_started") {
    const excludedIds = workflows
      .filter(
        ([, workflow]) =>
          workflow?.workflow_type ||
          (stageFilter === "not_started" && workflow?.installation_stage !== "not_started"),
      )
      .map(([id]) => id);
    return excludedIds.length ? query.not("id", "in", `(${excludedIds.join(",")})`) : query;
  }
  const matchingIds = workflows
    .filter(([, workflow]) => {
      const stage = workflow.installation_stage ?? "not_started";
      return (
        (workflow.workflow_type ? `${workflow.workflow_type}:${stage}` : stage) === stageFilter
      );
    })
    .map(([id]) => id);
  return matchingIds.length ? query.in("id", matchingIds) : null;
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
      const buildQuery = (legacy: boolean, columns: string = LEAD_COLUMNS) => {
        const query = buildLeadQuery(supabase, data, legacy, columns, "exact");
        return data.record ? query.eq("id", data.record) : query;
      };
      const { workflowConfig, leadWorkflows } = await getOrgWorkflowSnapshot(
        getSupabaseAdmin(),
        data.orgId,
      );
      const deadlineFor = (row: Pick<Lead, "id" | "created_at">) => {
        const wf = leadWorkflows[row.id];
        return calculateStageDeadline({
          installationStage: wf?.installation_stage ?? "not_started",
          stageStartedAt: wf?.stage_updated_at ?? row.created_at,
          customDueDate: wf?.stage_due_date ?? null,
          workflowConfig: {
            ...workflowConfig,
            stages: stagesForWorkflow(workflowConfig, wf?.workflow_type),
          },
        });
      };
      const priorityOrder = { critical: 0, overdue: 1, warning: 2, normal: 3 };
      const load = async (
        legacy: boolean,
      ): Promise<{
        data: Lead[] | null;
        count: number | null;
        error: { code?: string; message: string } | null;
      }> => {
        const priority = data.mode === "pipeline" && data.sort === "priority";
        let query = buildQuery(legacy, priority ? "id,status,created_at" : LEAD_COLUMNS);
        if (data.installationStage && data.installationStage !== "all") {
          const filtered = filterLeadStage(query, data.installationStage, leadWorkflows);
          if (!filtered) return { data: [], count: 0, error: null };
          query = filtered;
        }
        query = query.order("created_at", { ascending: false }).order("id");
        if (!priority) return query.range(from, from + LEADS_PAGE_SIZE - 1).returns<Lead[]>();

        type SortRow = Pick<Lead, "id" | "status" | "created_at">;
        const batchSize = 500;
        const ranked: { id: string; priority: number; days: number }[] = [];
        let total = 0;
        for (let offset = 0; ;) {
          const batch = await query.range(offset, offset + batchSize - 1).returns<SortRow[]>();
          if (batch.error) return { data: null, count: null, error: batch.error };
          total = batch.count ?? ranked.length + batch.data.length;
          for (const row of batch.data) {
            const due = row.status === "won" || row.status === "lost" ? null : deadlineFor(row);
            const level = priorityOrder[due?.severity ?? "normal"];
            ranked.push({
              id: row.id,
              priority: level,
              days: level < 3 ? (due?.daysRemaining ?? 0) : 0,
            });
          }
          if (!batch.data.length || ranked.length >= total) break;
          offset += batch.data.length;
        }
        ranked.sort((a, b) => a.priority - b.priority || a.days - b.days);
        const ids = ranked.slice(from, from + LEADS_PAGE_SIZE).map(({ id }) => id);
        if (!ids.length) return { data: [], count: total, error: null };
        const page = await buildQuery(legacy).in("id", ids).returns<Lead[]>();
        if (page.error) return { data: null, count: null, error: page.error };
        const byId = new Map(page.data.map((row) => [row.id, row]));
        return { data: ids.flatMap((id) => byId.get(id) ?? []), count: total, error: null };
      };
      const { data: rows, count, error } = await withLeadPlacement(load);

      if (error) throw new Error(`Could not load leads: ${error.message}`);

      // Older won records can still have a linked estimate without a copied value.
      const estimateValues = new Map<string, number>();
      if (data.wonOnly) {
        await Promise.all(
          (rows ?? [])
            .filter((row) => row.estimated_value == null)
            .map(async (row) => {
              try {
                const { value } = await savedLeadEstimateValue(
                  getSupabaseAdmin(),
                  data.orgId,
                  row.id,
                );
                if (value !== null) estimateValues.set(row.id, value);
              } catch {
                // An unavailable estimate should not prevent access to the customer list.
              }
            }),
        );
      }

      const leads: Lead[] = (rows ?? []).map((row: Lead) => {
        const wf = leadWorkflows[row.id];
        const stage = wf?.installation_stage ?? "not_started";
        const stageStartedAt = wf?.stage_updated_at ?? row.created_at;
        const customDueDate = wf?.stage_due_date ?? null;
        const deadline_info = deadlineFor(row);

        const matchedStatus = workflowConfig.leadStatuses?.find((s) => s.id === row.status);

        return {
          ...(row as Lead),
          estimated_value: row.estimated_value ?? estimateValues.get(row.id) ?? null,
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
  .validator((raw: unknown) =>
    z.object({ orgId: crmUuid(), leadId: crmUuid(), household: z.boolean().optional() }).parse(raw),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "inbox.qualify");
    if (data.household)
      await requireLeadRecord(context.supabase, context.userId, data.orgId, data.leadId);
    const lead = await context.supabase
      .from("leads")
      .select(
        data.household ? "estimated_value,assigned_to,email,phone" : "estimated_value,assigned_to",
      )
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .eq("is_prelead", true)
      .is("deleted_at", null)
      .maybeSingle()
      .overrideTypes<
        { estimated_value: number | null; email?: string | null; phone?: string | null },
        { merge: false }
      >();
    if (lead.error || !lead.data)
      throw new Error("This inquiry is no longer available for conversion.");
    if (data.household) {
      const config = await getOrgWorkflowConfig(getSupabaseAdmin(), data.orgId);
      return {
        estimatedValue: lead.data.estimated_value ?? null,
        unavailable: false,
        hasContact: Boolean(lead.data.email || lead.data.phone),
        workflows: workflowOptions(config),
      };
    }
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
        estimatedValue: z.number().min(0).max(100_000_000).optional(),
        notes: z.string().max(2000).optional(),
        household: z.boolean().optional(),
        contact: leadContactFields.optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "inbox.qualify");

    let query = supabase
      .from("leads")
      .select("assigned_to,is_prelead,status,outreach_status,email,phone")
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .is("deleted_at", null);
    if (!seesAllHouseholds(access)) query = query.eq("assigned_to", userId);
    const { data: current, error: currentError } = await query.maybeSingle();
    if (currentError || !current)
      throw new Error("This CRM record is unavailable or is not assigned to you.");
    if (!current.is_prelead) throw new Error("This pre-lead has already moved or is unavailable.");
    if (
      data.household &&
      (current.status === "lost" || !canMoveHouseholdToLeads(current.outreach_status))
    )
      throw new Error("Mark the household as Interested before moving it to Leads.");
    const contact = data.household ? data.contact : undefined;
    const effectiveEmail = contact?.email || current.email;
    const effectivePhone = contact?.phone || current.phone;
    if (!effectiveEmail && !effectivePhone)
      throw new Error("Add an email or phone in household details before moving it to Leads.");
    const owner = await conversionOwner(supabase, data.orgId, userId, current.assigned_to);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const savedValue =
      data.household && !preLeadEstimateGenerationEnabled
        ? { value: null, unavailable: false }
        : await savedLeadEstimateValue(getSupabaseAdmin(), data.orgId, data.leadId);
    if (savedValue.unavailable)
      throw new Error("Apply migration 0025 before converting pre-leads.");
    const config = await getOrgWorkflowConfig(getSupabaseAdmin(), data.orgId);
    if (!configuredWorkflow(config, data.workflowType))
      throw new Error("Choose a configured workflow.");
    if (contact?.email || contact?.phone) {
      const { data: saved, error: contactError } = await supabase
        .from("leads")
        .update({
          ...(contact.email ? { email: contact.email } : {}),
          ...(contact.phone ? { phone: contact.phone } : {}),
        })
        .eq("org_id", data.orgId)
        .eq("id", data.leadId)
        .eq("is_prelead", true)
        .eq("outreach_status", "interested")
        .is("deleted_at", null)
        .select("id")
        .maybeSingle();
      if (contactError || !saved)
        throw new Error("Could not save the household contact. Check the details and retry.");
    }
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
  isPrelead: boolean;
  manualJDemo?: "google_drive" | "test_drive";
  installationDemo?: true;
  installerOptions?: string[];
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
    const access = await requireOrgMembership(supabase, userId, data.orgId);

    const { data: lead, error } = await supabase
      .from("leads")
      .select(`${LEAD_COLUMNS},is_prelead`)
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !lead) throw new Error("Lead not found");

    const loadActivities = () => {
      const query = supabase
        .from("lead_activities")
        .select("id, actor_id, event_type, description, metadata, created_at")
        .eq("org_id", data.orgId)
        .eq("lead_id", data.leadId)
        .order("created_at", { ascending: false });
      return seesAllHouseholds(access)
        ? query
        : query.not("event_type", "in", TASK_ACTIVITY_FILTER);
    };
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
      loadActivities(),
      getLeadWorkflow(getSupabaseAdmin(), data.orgId, data.leadId, {
        withProposalCompletion: true,
        withInstallers: access.role === "admin",
      }),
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

    const manualJTest = isManualJTestLead(data.orgId, data.leadId);
    const installationDemo = isInstallationTestLead(data.leadId) || manualJTest;
    const manualJDemo = manualJTest && isManualJDriveEnabled() ? manualJDriveSource() : null;
    return {
      isPrelead: lead.is_prelead === true,
      ...(manualJDemo ? { manualJDemo } : {}),
      ...(installationDemo ? { installationDemo: true } : {}),
      ...(leadWf.installerOptions ? { installerOptions: leadWf.installerOptions } : {}),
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

export const getNewLeadProperty = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        text: z.string().trim().min(3).max(160),
        magicKey: z.string().min(1).max(2048),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.create");
    const canViewEstimates =
      access.role === "admin" || access.permissions.includes("proposals.view");
    await requireParcelAccess(supabase, userId, data.orgId);
    const location = searchLocation(data.text);
    if (!location) return null;
    const unitPattern = /(?:[\s,]+(?:apt\.?|unit|suite)\s+|\s*#\s*)([a-z0-9][a-z0-9-]*)(?=\s*,|$)/i;
    const selectedUnit = data.text.match(unitPattern)?.[1];
    const result = await fetchParcels({
      mode: "search",
      town: location.town,
      term: data.text,
      magicKey: data.magicKey,
      field: "address",
      category: "all",
    });
    let parcel = singleParcelSelection(
      result,
      result.collection.features,
      "search",
      "all",
    )?.properties;
    if (!parcel && selectedUnit) {
      const street = location.query.replace(unitPattern, "").trim();
      const base = await fetchParcels({
        mode: "search",
        town: location.town,
        term: street,
        field: "address",
        category: "all",
      });
      parcel = singleParcelSelection(base, base.collection.features, "search", "all")?.properties;
    }
    if (!parcel) return null;
    const address = selectedUnit
      ? data.text
      : [parcel.address, [parcel.town, "MA", parcel.zip].filter(Boolean).join(" ")]
          .filter(Boolean)
          .join(", ");
    let estimatedValue: number | null = null;
    const estimateUnit = selectedUnit
      ? unitKey("unit", selectedUnit)
      : isMultifamily(parcel)
        ? null
        : "single";
    if (parcel.key && canViewEstimates && estimateUnit) {
      await requireParcelAccess(supabase, userId, data.orgId, false, "proposals.view");
      const reader = await crmReadClient(supabase, userId, data.orgId);
      const household = await reader
        .from("estimate_households")
        .select("id,latest_version")
        .eq("org_id", data.orgId)
        .eq("parcel_key", parcel.key)
        .eq("unit_key", estimateUnit)
        .is("archived_at", null)
        .gt("latest_version", 0)
        .maybeSingle();
      if (household.error && !estimateSchemaUnavailable(household.error))
        throw new Error("Could not check the saved estimate.");
      if (household.data) {
        const version = await reader
          .from("household_estimate_versions")
          .select("payload")
          .eq("org_id", data.orgId)
          .eq("household_id", household.data.id)
          .eq("version", household.data.latest_version)
          .maybeSingle();
        if (version.error) throw new Error("Could not load the saved estimate.");
        estimatedValue = estimateLeadValue(version.data?.payload);
      }
    }
    return { address, name: parcel.owner?.trim() ?? "", estimatedValue };
  });

export const createLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        lead: manualLeadInputSchema,
        workflowType: z.string().regex(WORKFLOW_ID_PATTERN).max(80).default("general_rebates"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.create");

    const payload = data.lead;
    if (access.role !== "admin" && payload.assigned_to && payload.assigned_to !== userId)
      throw new Error("You can only assign a new lead to yourself.");
    const assignedTo = await requireActiveLeadOwner(
      supabase,
      data.orgId,
      payload.assigned_to || userId,
    );
    const admin = getSupabaseAdmin();
    const duplicateId = await findDuplicateLead(admin, data.orgId, payload.email, payload.phone);
    if (duplicateId) {
      throw new Error("A lead with this email or phone number already exists.");
    }
    const config = await getOrgWorkflowConfig(admin, data.orgId);
    if (!configuredWorkflow(config, data.workflowType))
      throw new Error("Choose a configured workflow.");
    const stage = stagesForWorkflow(config, data.workflowType)[0];
    if (!stage) throw new Error("The chosen workflow has no stages.");
    const id = crypto.randomUUID();
    const { error } = await admin.rpc("create_qualified_workspace_lead", {
      p_org: data.orgId,
      p_actor: userId,
      p_lead: id,
      p_owner: assignedTo,
      p_contact: payload,
      p_workflow: data.workflowType,
      p_stage: stage,
    });

    if (error) {
      if (error.code === "PGRST202")
        throw new Error(
          "Direct lead creation requires migration 0035. Ask an Admin to complete setup.",
        );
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

    return { id };
  });

export const updateLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), leadId: crmUuid(), lead: leadUpdateSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");

    const payload = data.lead;
    await requireLeadRecordForMember(supabase, access, data.leadId);
    const admin = getSupabaseAdmin();
    const emailDup = payload.email
      ? await findDuplicateLead(admin, data.orgId, payload.email, null)
      : null;
    if (emailDup && emailDup !== data.leadId) {
      throw new Error("A lead with this email or phone number already exists.");
    }
    const phoneDup = payload.phone
      ? await findDuplicateLead(admin, data.orgId, null, payload.phone)
      : null;
    if (phoneDup && phoneDup !== data.leadId) {
      throw new Error("A lead with this email or phone number already exists.");
    }
    if (access.role === "admin" && payload.assigned_to === "") {
      const { data: current, error } = await supabase
        .from("leads")
        .select("is_prelead")
        .eq("org_id", data.orgId)
        .eq("id", data.leadId)
        .is("deleted_at", null)
        .maybeSingle();
      if (error || !current) throw new Error("Could not verify this Lead.");
      if (!current.is_prelead) throw new Error("Choose an active owner before saving this Lead.");
    }
    const ownership =
      access.role === "admin" && payload.assigned_to !== undefined
        ? {
            assigned_to: payload.assigned_to
              ? await requireActiveLeadOwner(supabase, data.orgId, payload.assigned_to)
              : null,
          }
        : {};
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
        ...ownership,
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
        status: z.literal("lost"),
        lostReason: z.string().trim().min(1, "Enter a reason for closing this Lead.").max(500),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    await requireLeadRecord(supabase, userId, data.orgId, data.leadId);

    const { data: current } = await supabase
      .from("leads")
      .select("status")
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .eq("is_prelead", false)
      .is("deleted_at", null)
      .maybeSingle();
    if (!current) throw new Error("Lead not found");
    const from = current["status"] as LeadStatus;
    if (from === "won" || from === "lost") throw new Error("Only open Leads can be marked Lost.");

    const lostReason = data.lostReason;
    const { data: updated, error } = await supabase
      .from("leads")
      .update({ status: data.status, lost_reason: lostReason })
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .eq("is_prelead", false)
      .is("deleted_at", null)
      .eq("status", from)
      .select("id")
      .maybeSingle();
    if (error || !updated) throw new Error("Could not mark this Lead Lost. Refresh and try again.");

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
        // PostgreSQL supplies the current time when the caller did not choose a contact time.
        ...(data.activity.occurredAt ? { occurred_at: data.activity.occurredAt } : {}),
      },
    });
    if (error?.message === "Do Not Knock")
      throw new Error("Do Not Knock is active for this property.");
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

    const workflowSnapshot = getOrgWorkflowSnapshot(getSupabaseAdmin(), data.orgId);
    const load = async (legacy: boolean) => {
      let query = buildLeadQuery(supabase, data, legacy);
      if (data.installationStage && data.installationStage !== "all") {
        const { leadWorkflows } = await workflowSnapshot;
        const filtered = filterLeadStage(query, data.installationStage, leadWorkflows);
        if (!filtered) return { data: [], error: null };
        query = filtered;
      }
      return query.order("created_at", { ascending: false }).limit(5000).returns<Lead[]>();
    };
    const [{ data: rows, error }, { data: members }, { workflowConfig, leadWorkflows }] =
      await Promise.all([
        withLeadPlacement(load),
        supabase.from("organization_members").select("user_id").eq("org_id", data.orgId),
        workflowSnapshot,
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
    const leads = rows ?? [];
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

const csvImportInput = z.object({
  orgId: crmUuid(),
  csv: z
    .string()
    .min(1, "Choose a CSV file with at least one lead.")
    .max(2_000_000, "Choose a CSV file under 2 MB."),
  defaultSource: z.string().optional(),
});

async function csvImportOwners(
  supabase: Parameters<typeof requireOrgMembership>[0],
  orgId: string,
  records: { data: Record<string, string> }[],
) {
  const owners = new Map<string, string>();
  if (!records.some(({ data }) => data["owner_email"])) return owners;
  const { data: members, error: membershipError } = await supabase
    .from("organization_members")
    .select("user_id")
    .eq("org_id", orgId)
    .not("joined_at", "is", null);
  if (membershipError) throw new Error("We couldn’t check the lead owners. Try again.");
  const ids = [...new Set((members ?? []).map((member) => member.user_id))];
  if (!ids.length) return owners;
  const { data: profiles, error: profileError } = await supabase
    .from("profiles")
    .select("id, email")
    .in("id", ids);
  if (profileError) throw new Error("We couldn’t check the lead owners. Try again.");
  for (const profile of profiles ?? []) {
    if (profile.email) owners.set(profile.email.toLowerCase(), profile.id);
  }
  return owners;
}

async function validateCsvImportRow(
  record: Record<string, string>,
  options: {
    intake: boolean;
    ownerByEmail: ReadonlyMap<string, string>;
    isAdmin: boolean;
    userId: string;
    orgId: string;
    seen: ReadonlySet<string>;
    admin?: SupabaseClient;
  },
) {
  const parsed = parseLeadImportRow(record, options.intake);
  if (!parsed.success) {
    return { kind: "invalid", reason: leadImportIssue(parsed) } as const;
  }

  const lead = parsed.data;
  const ownerEmail = (record["owner_email"] ?? "").toLowerCase();
  const ownerId = ownerEmail ? options.ownerByEmail.get(ownerEmail) : undefined;
  if (!options.isAdmin && ownerId && ownerId !== options.userId) {
    return {
      kind: "invalid",
      reason:
        "Only admins can import leads for another team member. Use your own email or leave the owner blank.",
    } as const;
  }
  if (ownerEmail && !ownerId) {
    return {
      kind: "invalid",
      reason: "Use the email of an active team member or leave the owner blank.",
    } as const;
  }

  const keys = [normalizeEmail(lead.email), normalizePhone(lead.phone)].filter(
    (key): key is string => Boolean(key),
  );
  if (keys.some((key) => options.seen.has(key))) {
    return { kind: "duplicate", reason: "Duplicate of an earlier row in this file" } as const;
  }
  if (
    await findDuplicateLead(
      options.admin ?? getSupabaseAdmin(),
      options.orgId,
      lead.email,
      lead.phone,
    )
  ) {
    return { kind: "duplicate", reason: "A lead with this email or phone already exists" } as const;
  }
  return { kind: "valid", lead, ownerId, keys } as const;
}

/** Previews and validates CSV rows with duplicate detection before committing. */
export const previewCsvImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => csvImportInput.parse(input))
  .handler(async ({ data, context }): Promise<CsvPreviewResult> => {
    const { supabase, userId } = context;
    const importAccess = await requireOrgMembership(supabase, userId, data.orgId, "leads.create");
    const records = readLeadImportCsv(data.csv);

    const ownerByEmail = await csvImportOwners(supabase, data.orgId, records);

    const seen = new Set<string>();
    const validation = {
      intake: data.defaultSource === "pre-lead",
      ownerByEmail,
      isAdmin: importAccess.role === "admin",
      userId,
      orgId: data.orgId,
      seen,
    };
    const previewRows: CsvPreviewRow[] = [];
    let validCount = 0;
    let invalidCount = 0;
    let duplicateCount = 0;

    for (const { data: rec, rowNumber } of records) {
      const result = await validateCsvImportRow(rec, validation);
      if (result.kind === "valid") {
        result.keys.forEach((key) => seen.add(key));
        previewRows.push({ rowNumber, data: rec, isValid: true, isDuplicate: false });
        validCount++;
      } else {
        previewRows.push({
          rowNumber,
          data: rec,
          isValid: false,
          isDuplicate: result.kind === "duplicate",
          error: result.reason,
        });
        if (result.kind === "duplicate") duplicateCount++;
        else invalidCount++;
      }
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
  warnings: { row: number; reason: string }[];
};

/** Imports up to CSV_MAX_ROWS leads. Invalid and duplicate rows are skipped and reported. */
export const importLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => csvImportInput.parse(input))
  .handler(async ({ data, context }): Promise<ImportResult> => {
    const { supabase, userId } = context;
    const importAccess = await requireOrgMembership(supabase, userId, data.orgId, "leads.create");
    const admin = getSupabaseAdmin();

    const records = readLeadImportCsv(data.csv);

    const ownerByEmail = await csvImportOwners(supabase, data.orgId, records);

    const seen = new Set<string>();
    const skipped: ImportResult["skipped"] = [];
    const warnings: ImportResult["warnings"] = [];
    let imported = 0;
    const intakeImport = data.defaultSource === "pre-lead";
    const validation = {
      intake: intakeImport,
      ownerByEmail,
      isAdmin: importAccess.role === "admin",
      userId,
      orgId: data.orgId,
      seen,
      admin,
    };

    for (const { data: rec, rowNumber: rowNum } of records) {
      const result = await validateCsvImportRow(rec, validation);
      if (result.kind !== "valid") {
        skipped.push({ row: rowNum, reason: result.reason });
        continue;
      }
      const { lead, ownerId, keys } = result;
      const source = csvImportSource(lead.source, data.defaultSource);
      // Keep the authenticated INSERT policy. A RETURNING clause would also
      // invoke the read policy before the newly inserted lead is visible to it.
      const leadId = crypto.randomUUID();
      const { error } = await supabase.from("leads").insert({
        id: leadId,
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
        assigned_to: ownerId ?? (validation.isAdmin ? null : userId),
      });
      if (error) {
        const reason =
          error.code === "42501"
            ? "Your workspace permissions did not allow this row to be saved."
            : error.message.includes("New records must be assigned to yourself")
              ? "Choose yourself as the lead owner."
              : error.code === "23503"
                ? "The workspace or lead owner is no longer available."
                : error.code === "23514" && /leads_(check|contact_or_property)/.test(error.message)
                  ? "Provide at least an email or a phone number."
                  : "The database could not save this row. Retry the import.";
        console.warn("CSV lead insert failed", { row: rowNum, code: error.code });
        skipped.push({ row: rowNum, reason });
        continue;
      }
      keys.forEach((k) => seen.add(k));

      // Handle installation stage if specified
      if (!intakeImport && rec["installation_stage"]) {
        const rawStage = rec["installation_stage"].toLowerCase().replace(/[\s-]+/g, "_");
        try {
          await updateLeadWorkflow({
            admin,
            orgId: data.orgId,
            leadId,
            leadStatus: lead.status,
            stageId: rawStage,
            stageName: rec["installation_stage"],
            notes: "Imported with stage from CSV",
          });
        } catch {
          warnings.push({
            row: rowNum,
            reason: "The lead was saved. Open it to set the installation stage.",
          });
        }
      }

      await supabase.from("lead_activities").insert({
        org_id: data.orgId,
        lead_id: leadId,
        actor_id: userId,
        event_type: "lead_created",
        description: "Lead imported from CSV",
        metadata: {
          source: "csv_import",
          ...(lead.source ? { submitted_source: lead.source } : {}),
        },
      });
      imported++;
    }

    return { imported, skipped, warnings };
  });
