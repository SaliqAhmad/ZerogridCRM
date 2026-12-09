import { crmUuid } from "@/lib/validation";
import { requireCrmReadAccess } from "./record-access.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LEAD_STATUSES, type LeadStatus, type OrgRole, type OrgTheme } from "@/lib/schemas";
import { calculatePipelineValue, isOpenLeadStatus } from "@/lib/pipeline";
import { leadPlacementFilter, withLeadPlacement } from "./lead-placement";
import { loadActivityProfiles, activityActorProfile } from "@/lib/activity-actors.server";
import {
  filterTasksByAssignee,
  missingTaskAssignees,
  TASK_ACTIVITY_FILTER,
  taskAssignees,
} from "@/lib/tasks.functions";
import { seesAllHouseholds } from "./household-sales";
import { dashboardActivityLead } from "@/lib/dashboard-activity";
import { dashboardDay } from "@/lib/dashboard-date";
import { activityDetails } from "@/lib/lead-activity";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { getUserRoleAndPermissions } from "./roles.server";
import { resolveOrgTheme } from "@/lib/theme";
import { WORKSPACE_DEVELOPER_ROLE_NAME, type PermissionKey } from "@/lib/permissions";
import type { RoleTesting } from "./role-testing";
import {
  calculateStageDeadline,
  DEFAULT_INSTALLATION_STAGES,
  stagesForWorkflow,
  WORKFLOW_TYPES,
  workflowOptions,
  type WorkflowType,
  resolveWorkflowConfig,
  type DeadlineRulesConfig,
  type OrgWorkflowConfig,
} from "@/lib/workflow";
import {
  getOrgWorkflowConfig,
  type LeadWorkflowRecord,
} from "@/lib/workflow.server";

export type Membership = {
  roleTesting?: RoleTesting;
  org_id: string;
  role: OrgRole;
  custom_role?: string;
  role_name?: string;
  permissions?: PermissionKey[];
  name: string;
  slug: string;
  logo_url: string | null;
  status: "active" | "suspended";
  theme: OrgTheme | null;
};

export type SessionSummary = {
  userId: string;
  email: string;
  fullName: string;
  avatarPath: string | null;
  isPlatformAdmin: boolean;
  memberships: Membership[];
};

export const getSessionSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SessionSummary> => {
    const { supabase, userId, email } = context;

    const [memberResult, { data: adminRow }, { data: profile }] = await Promise.all([
      supabase
        .from("organization_members")
        .select("org_id, role, created_at, organizations(name, slug, logo_url, status)")
        .eq("user_id", userId)
        .order("created_at", { ascending: true }),
      supabase.from("platform_admins").select("id").eq("user_id", userId).maybeSingle(),
      supabase.from("profiles").select("full_name, avatar_url").eq("id", userId).maybeSingle(),
    ]);

    let memberRows: Array<Record<string, unknown>> | null =
      (memberResult.data as Array<Record<string, unknown>> | null) ?? null;
    if (memberResult.error) {
      const fallback = await supabase
        .from("organization_members")
        .select("org_id, role, created_at, organizations(name, slug, logo_url, status)")
        .eq("user_id", userId)
        .order("created_at", { ascending: true });
      memberRows = (fallback.data as Array<Record<string, unknown>> | null) ?? null;
    }

    const memberships = (
      await Promise.all(
        (memberRows ?? []).map(async (row): Promise<Membership | null> => {
          const raw = row["organizations"] as unknown;
          const org = (Array.isArray(raw) ? raw[0] : raw) as
            | {
                name: string;
                slug: string;
                logo_url: string | null;
                status: "active" | "suspended";
                theme?: OrgTheme | null;
              }
            | null
            | undefined;
          if (!org) return null;

          const access = await getUserRoleAndPermissions(supabase, row["org_id"] as string, userId);
          const roleDef = access.roleDef;
          const effectivePermissions = access.permissions;
          const { data: branding } = await getSupabaseAdmin()
            .from("organizations")
            .select("theme")
            .eq("id", row["org_id"] as string)
            .maybeSingle();
          return {
            org_id: row["org_id"] as string,
            role: access.baseRole,
            ...(access.roleTesting ? { roleTesting: access.roleTesting } : {}),
            custom_role: roleDef.id,
            role_name: effectivePermissions.includes("api_keys.manage")
              ? WORKSPACE_DEVELOPER_ROLE_NAME
              : roleDef.name,
            permissions: effectivePermissions,
            name: org.name,
            slug: org.slug,
            logo_url: org.logo_url,
            status: org.status,
            theme: resolveOrgTheme(branding?.theme, org.slug),
          };
        }),
      )
    ).filter((m): m is Membership => m !== null);

    return {
      userId,
      email,
      fullName: (profile?.["full_name"] as string | null) ?? email,
      avatarPath: (profile?.["avatar_url"] as string | null) ?? null,
      isPlatformAdmin: Boolean(adminRow),
      memberships,
    };
  });

export type ActionItemType = "workflow" | "task" | "followup";

export type DashboardActionItem = {
  id: string;
  type: ActionItemType;
  leadId: string | null;
  leadName: string;
  title: string;
  stageId?: string;
  stageName?: string;
  status: "overdue" | "due_today" | "upcoming" | "pending";
  severity: "critical" | "overdue" | "warning" | "today" | "normal";
  dueDate: string | null;
  dueDateFormatted: string | null;
  daysRemaining: number | null;
  daysInStage?: number;
  assignedTo: {
    id: string;
    name: string;
    avatarPath: string | null;
  } | null;
  assignees?: NonNullable<DashboardActionItem["assignedTo"]>[];
  canOpenLead?: boolean;
  leadStatus: LeadStatus;
  phone: string | null;
  email: string | null;
  serviceType: string;
  urgencyLabel: string;
  detailUrl: string;
};

export type InstallationStageSummary = {
  id: string;
  name: string;
  order: number;
  color: string;
  count: number;
  isTerminal?: boolean;
  workflowType?: WorkflowType;
  workflowLabel?: string;
};

export type DashboardOperations = {
  tasksIncomplete: boolean;
  counts: {
    overdue: number;
    dueToday: number;
    upcoming: number;
    activeInstallations: number;
    pendingFollowups: number;
    completedInstallations: number;
  };
  overdueItems: DashboardActionItem[];
  dueTodayItems: DashboardActionItem[];
  upcomingItems: DashboardActionItem[];
  activeInstallations: DashboardActionItem[];
  pendingFollowups: DashboardActionItem[];
  stageDistribution: InstallationStageSummary[];
  deadlineRules?: DeadlineRulesConfig;
};

export type DashboardData = {
  totals: {
    leads: number;
    won: number;
    lost: number;
    open: number;
    pipelineValue: number | null;
    wonValue: number | null;
    avgDealValue: number | null;
    winRate: number;
    newLast30: number;
  };
  pipeline: { status: LeadStatus; count: number }[];
  bySource: { source: string; count: number }[];
  topLeads: {
    id: string;
    name: string;
    status: LeadStatus;
    estimated_value: number | null;
  }[];
  recent: {
    id: string;
    lead_id: string | null;
    leadName: string;
    actor: string;
    avatarPath: string | null;
    event_type: string;
    description: string | null;
    created_at: string;
    note: string;
    occurredAt: string;
  }[];
  operations: DashboardOperations;
};

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        today: z.iso.date().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<DashboardData> => {
    const { supabase, userId } = context;
    const access = await requireCrmReadAccess(supabase, userId, data.orgId, "leads.view");
    const financial = access.customRoleId === "super_admin";
    const canViewTeam = seesAllHouseholds(access);
    const now = new Date();
    const todayStr = data.today ?? dashboardDay(now);
    const todayTime = new Date(`${todayStr}T00:00:00Z`).getTime();
    const upcomingDays = 7;
    const taskCutoff = new Date(todayTime + upcomingDays * 86_400_000).toISOString().slice(0, 10);

    const loadTasks = async () => {
      const pageSize = 200;
      const rows = [];
      const query = (offset: number, multi: boolean) => {
        const tasks = supabase
          .from("lead_tasks")
          .select(
            "id, lead_id, title, due_date, assigned_to, status, leads(name, status, phone, email)" +
              (multi ? ", assignee_ids" : ""),
          )
          .eq("org_id", data.orgId)
          .eq("status", "open")
          .lte("due_date", taskCutoff)
          .order("due_date", { ascending: true })
          .order("id");
        const scoped = canViewTeam ? tasks : filterTasksByAssignee(tasks, multi, userId);
        return scoped.range(offset, offset + pageSize - 1);
      };
      let multi = true;
      for (let offset = 0; ; offset += pageSize) {
        let page = await query(offset, multi);
        if (multi && missingTaskAssignees(page.error)) {
          multi = false;
          page = await query(offset, multi);
        }
        if (page.error) return { rows, incomplete: true };
        rows.push(...page.data);
        if (page.data.length < pageSize) return { rows, incomplete: false };
      }
    };
    const recentActivities = supabase
      .from("lead_activities")
      .select(
        "id, lead_id, actor_id, event_type, description, metadata, created_at, leads(name, deleted_at)",
      )
      .eq("org_id", data.orgId)
      .order("created_at", { ascending: false })
      .limit(10);
    const [leadsRes, tasksRes, orgThemeRes, recentRes] = await Promise.all([
      withLeadPlacement((legacy) => {
        const leads = supabase
          .from("leads")
          .select(
            "id, name, status, estimated_value, source, service_type, created_at, phone, email, assigned_to",
          )
          .eq("org_id", data.orgId)
          .is("deleted_at", null)
          .or(leadPlacementFilter("pipeline", "all", legacy));
        return canViewTeam ? leads : leads.eq("assigned_to", userId);
      }),
      loadTasks(),
      getSupabaseAdmin().from("organizations").select("theme").eq("id", data.orgId).maybeSingle(),
      canViewTeam ? recentActivities : recentActivities.not("event_type", "in", TASK_ACTIVITY_FILTER),
    ]);

    if (leadsRes.error) {
      console.error("Dashboard leads lookup failed", {
        code: leadsRes.error.code,
        message: leadsRes.error.message,
      });
      throw new Error("Could not load dashboard leads");
    }

    const rows = leadsRes.data ?? [];
    const visibleLeadIds = new Set(rows.map((lead) => lead.id));
    const orgTheme = (orgThemeRes.data?.["theme"] as Record<string, unknown> | null) ?? {};
    const rawWorkflowConfig = orgTheme["workflow_config"] as Partial<OrgWorkflowConfig> | undefined;
    const workflowConfig = resolveWorkflowConfig(rawWorkflowConfig);
    const leadWorkflows = Object.fromEntries(
      Object.entries(
        (orgTheme["lead_workflows"] as Record<string, LeadWorkflowRecord> | undefined) ?? {},
      ).filter(([id]) => visibleLeadIds.has(id)),
    );

    const openTasks = tasksRes.rows as unknown as (Record<
      string,
      unknown
    > &
      Parameters<typeof taskAssignees>[0])[];
    const recent = recentRes.error ? [] : (recentRes.data ?? []);

    const profiles = await loadActivityProfiles(supabase, [
      ...rows.map((lead) => lead.assigned_to),
      ...openTasks.flatMap(taskAssignees),
      ...recent.map((entry) => entry.actor_id),
    ]);

    const counts: Record<string, number> = {};
    const sourceCounts: Record<string, number> = {};
    const pipelineValue = calculatePipelineValue(
      rows.map((row) => ({
        status: row["status"] as LeadStatus,
        estimated_value: row["estimated_value"] == null ? null : Number(row["estimated_value"]),
      })),
    );
    let wonValue = 0;
    let newLast30 = 0;
    const thirtyDaysAgo = Date.now() - 30 * 86_400_000;
    for (const row of rows) {
      const status = row["status"] as LeadStatus;
      const value = Number(row["estimated_value"] ?? 0);
      counts[status] = (counts[status] ?? 0) + 1;
      if (status === "won") wonValue += value;
      const source = (row["source"] as string | null) || "manual";
      sourceCounts[source] = (sourceCounts[source] ?? 0) + 1;
      if (new Date(row["created_at"] as string).getTime() >= thirtyDaysAgo) newLast30 += 1;
    }

    const won = counts["won"] ?? 0;
    const lost = counts["lost"] ?? 0;
    const decided = won + lost;
    const topLeads = rows
      .filter((r) => isOpenLeadStatus(r["status"] as LeadStatus))
      .sort((a, b) => Number(b["estimated_value"] ?? 0) - Number(a["estimated_value"] ?? 0))
      .slice(0, 5)
      .map((r) => ({
        id: r["id"] as string,
        name: r["name"] as string,
        status: r["status"] as LeadStatus,
        estimated_value: (r["estimated_value"] as number | null) ?? null,
      }));

    const statuses: LeadStatus[] = [...LEAD_STATUSES];

    // ==========================================
    // Operations & Action-Oriented Logic
    // ==========================================

    const overdueItems: DashboardActionItem[] = [];
    const dueTodayItems: DashboardActionItem[] = [];
    const upcomingItems: DashboardActionItem[] = [];
    const activeInstallations: DashboardActionItem[] = [];
    const pendingFollowups: DashboardActionItem[] = [];
    let completedInstallationsCount = 0;

    const stageCounts: Record<string, number> = {};

    for (const row of rows) {
      const leadId = row["id"] as string;
      const leadName = row["name"] as string;
      const leadStatus = row["status"] as LeadStatus;
      const assignedId = (row["assigned_to"] as string | null) ?? null;
      const assignedUser = assignedId
        ? { id: assignedId, ...activityActorProfile(profiles, assignedId, "Team member") }
        : null;

      const wf = leadWorkflows[leadId];
      const stageId = wf?.installation_stage ?? "not_started";
      const stagesList = stagesForWorkflow(workflowConfig, wf?.workflow_type);
      const stageDef = stagesList.find((s) => s.id === stageId) ?? DEFAULT_INSTALLATION_STAGES[0];
      const stageStartedAt = wf?.stage_updated_at ?? (row["created_at"] as string);
      const customDueDate = wf?.stage_due_date ?? null;

      const stageKey = wf?.workflow_type ? wf.workflow_type + ":" + stageId : stageId;
      stageCounts[stageKey] = (stageCounts[stageKey] ?? 0) + 1;

      if (stageDef.isTerminal) {
        completedInstallationsCount++;
      }

      // Check active installation workflow
      if (stageId !== "not_started" && !stageDef.isTerminal && leadStatus !== "lost") {
        const deadlineInfo = calculateStageDeadline({
          installationStage: stageId,
          stageStartedAt,
          customDueDate,
          workflowConfig: { ...workflowConfig, stages: stagesList },
          calendarDay: todayStr,
        });

        const isDueToday = deadlineInfo.daysRemaining === 0;

        const actionItem: DashboardActionItem = {
          id: `wf-${leadId}`,
          type: "workflow",
          leadId,
          leadName,
          title: stageDef.name,
          stageId,
          stageName: stageDef.name,
          status: isDueToday
            ? "due_today"
            : deadlineInfo.isOverdue
              ? "overdue"
              : deadlineInfo.daysRemaining !== null && deadlineInfo.daysRemaining <= 7
                ? "upcoming"
                : "pending",
          severity: isDueToday
            ? "today"
            : deadlineInfo.severity === "critical"
              ? "critical"
              : deadlineInfo.isOverdue
                ? "overdue"
                : deadlineInfo.severity === "warning"
                  ? "warning"
                  : "normal",
          dueDate: deadlineInfo.dueDate,
          dueDateFormatted: deadlineInfo.dueDateFormatted,
          daysRemaining: deadlineInfo.daysRemaining,
          daysInStage: deadlineInfo.daysInStage,
          assignedTo: assignedUser,
          leadStatus,
          phone: (row["phone"] as string | null) ?? null,
          email: (row["email"] as string | null) ?? null,
          serviceType: (row["service_type"] as string | null) || "hvac",
          urgencyLabel: isDueToday ? `Due today: ${stageDef.name}` : deadlineInfo.label,
          detailUrl: `/leads/${leadId}`,
        };

        activeInstallations.push(actionItem);

        if (isDueToday) {
          dueTodayItems.push(actionItem);
        } else if (deadlineInfo.daysRemaining !== null) {
          if (deadlineInfo.daysRemaining < 0) {
            overdueItems.push(actionItem);
          } else if (deadlineInfo.daysRemaining <= upcomingDays) {
            upcomingItems.push(actionItem);
          }
        }
      }

      // Pending follow-ups: New or Contacted leads
      if (leadStatus === "new" || leadStatus === "contacted") {
        const createdDate = new Date(row["created_at"] as string);
        const ageInDays = Math.max(
          0,
          Math.floor((now.getTime() - createdDate.getTime()) / 86_400_000),
        );
        const urgencyLabel =
          leadStatus === "new"
            ? ageInDays > 2
              ? `New inquiry · ${ageInDays}d without initial contact`
              : "New inquiry awaiting review"
            : `Contacted lead · ${ageInDays}d pending follow-up`;

        pendingFollowups.push({
          id: `followup-${leadId}`,
          type: "followup",
          leadId,
          leadName,
          title: leadStatus === "new" ? "Initial Outreach & Qualification" : "Follow-up Contact",
          status: "pending",
          severity: ageInDays > 3 ? "warning" : "normal",
          dueDate: null,
          dueDateFormatted: null,
          daysRemaining: null,
          assignedTo: assignedUser,
          leadStatus,
          phone: (row["phone"] as string | null) ?? null,
          email: (row["email"] as string | null) ?? null,
          serviceType: (row["service_type"] as string | null) || "hvac",
          urgencyLabel,
          detailUrl: `/leads/${leadId}`,
        });
      }
    }

    // Process open tasks
    for (const task of openTasks) {
      const rawLead = task["leads"] as unknown;
      const leadInfo = (Array.isArray(rawLead) ? rawLead[0] : rawLead) as {
        name: string;
        status: LeadStatus;
        phone: string | null;
        email: string | null;
      } | null;

      const leadId = task["lead_id"] as string | null;
      const leadName = leadInfo?.name ?? (leadId ? "Lead" : "Standalone task");
      const assignees = taskAssignees(task).map((id) => ({
        id,
        ...activityActorProfile(profiles, id, "Team member"),
      }));
      const assignedUser = assignees[0] ?? null;

      const taskDue = task["due_date"] as string | null;
      if (!taskDue) continue;
      const taskDueTime = new Date(`${taskDue}T00:00:00Z`).getTime();
      const diffDays = Math.round((taskDueTime - todayTime) / 86_400_000);

      const targetDate = new Date(`${taskDue}T00:00:00`);
      const dueDateFormatted = targetDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });

      const isDueToday = taskDue === todayStr || diffDays === 0;

      const taskItem: DashboardActionItem = {
        id: `task-${task["id"]}`,
        type: "task",
        leadId,
        leadName,
        title: task["title"] as string,
        status: isDueToday ? "due_today" : diffDays < 0 ? "overdue" : "upcoming",
        severity: isDueToday
          ? "today"
          : diffDays < -2
            ? "critical"
            : diffDays < 0
              ? "overdue"
              : diffDays <= workflowConfig.deadlines.warningThresholdDays
                ? "warning"
                : "normal",
        dueDate: taskDue,
        dueDateFormatted,
        daysRemaining: diffDays,
        assignedTo: assignedUser,
        assignees,
        canOpenLead: Boolean(leadInfo),
        leadStatus: leadInfo?.status ?? "qualified",
        phone: leadInfo?.phone ?? null,
        email: leadInfo?.email ?? null,
        serviceType: "hvac",
        urgencyLabel: isDueToday
          ? `Due today: ${task["title"]}`
          : diffDays < 0
            ? `${Math.abs(diffDays)}d overdue: ${task["title"]}`
            : `Due in ${diffDays}d: ${task["title"]}`,
        detailUrl: leadInfo && leadId ? `/leads/${leadId}` : `/tasks#task-${task["id"]}`,
      };

      if (isDueToday) {
        dueTodayItems.push(taskItem);
      } else if (diffDays < 0) {
        overdueItems.push(taskItem);
      } else if (diffDays <= upcomingDays) {
        upcomingItems.push(taskItem);
      }
    }

    // Sort items for optimal actionability
    overdueItems.sort((a, b) => (a.daysRemaining ?? 0) - (b.daysRemaining ?? 0));
    upcomingItems.sort((a, b) => (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999));
    activeInstallations.sort((a, b) => {
      if (a.status === "overdue" && b.status !== "overdue") return -1;
      if (b.status === "overdue" && a.status !== "overdue") return 1;
      return (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999);
    });

    const stageDistribution: InstallationStageSummary[] = [
      undefined,
      ...workflowOptions(workflowConfig).map((o) => o.id),
    ]
      .filter(
        (type) => !type || Object.values(leadWorkflows).some((wf) => wf.workflow_type === type),
      )
      .flatMap((type) =>
        (type
          ? stagesForWorkflow(workflowConfig, type)
          : [{ id: "unassigned", name: "Assign workflow", order: 0, color: "", isTerminal: false }]
        ).map((stage) => {
          const id = type ? type + ":" + stage.id : stage.id;
          return {
            id,
            name: stage.name,
            ...(type
              ? {
                  workflowType: type,
                  workflowLabel:
                    workflowOptions(workflowConfig).find((o) => o.id === type)?.name ?? "Workflow",
                }
              : {}),
            order: stage.order,
            color: stage.color,
            count: type
              ? (stageCounts[id] ?? 0)
              : Object.entries(stageCounts)
                  .filter(([key]) => !key.includes(":"))
                  .reduce((sum, [, count]) => sum + count, 0),
            isTerminal: !!stage.isTerminal,
          };
        }),
      );

    const operations: DashboardOperations = {
      tasksIncomplete: tasksRes.incomplete,
      counts: {
        overdue: overdueItems.length,
        dueToday: dueTodayItems.length,
        upcoming: upcomingItems.length,
        activeInstallations: activeInstallations.length,
        pendingFollowups: pendingFollowups.length,
        completedInstallations: completedInstallationsCount,
      },
      overdueItems,
      dueTodayItems,
      upcomingItems,
      activeInstallations,
      pendingFollowups,
      stageDistribution,
      deadlineRules: workflowConfig.deadlines,
    };

    return {
      totals: {
        leads: rows.length,
        won,
        lost,
        open: rows.filter((r) => isOpenLeadStatus(r["status"] as LeadStatus)).length,
        pipelineValue: financial ? pipelineValue : null,
        wonValue: financial ? wonValue : null,
        avgDealValue: financial ? (won > 0 ? Math.round(wonValue / won) : 0) : null,
        winRate: decided > 0 ? Math.round((won / decided) * 100) : 0,
        newLast30,
      },
      pipeline: statuses.map((status) => ({ status, count: counts[status] ?? 0 })),
      bySource: Object.entries(sourceCounts)
        .map(([source, count]) => ({ source, count }))
        .sort((a, b) => b.count - a.count),
      topLeads,
      recent: (recent ?? []).map((r) => {
        const actor = activityActorProfile(profiles, r["actor_id"] as string | null);
        const rawLead = r["leads"] as unknown;
        const lead = (Array.isArray(rawLead) ? rawLead[0] : rawLead) as {
          name: string;
          deleted_at: string | null;
        } | null;
        return {
          id: r["id"] as string,
          ...dashboardActivityLead(lead, r["lead_id"] as string),
          actor: actor.name,
          avatarPath: actor.avatarPath,
          event_type: r["event_type"] as string,
          description: (r["description"] as string | null) ?? null,
          created_at: r["created_at"] as string,
          ...activityDetails(r["metadata"], r["created_at"] as string),
        };
      }),
      operations,
    };
  });
