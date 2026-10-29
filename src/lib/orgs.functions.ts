import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import { LEAD_STATUSES, type LeadStatus, type OrgRole, type OrgTheme } from "@/lib/schemas";
import { calculatePipelineValue, isOpenLeadStatus } from "@/lib/pipeline";
import { loadActivityActors, activityActorLabel } from "@/lib/activity-actors.server";
import { dashboardActivityLead } from "@/lib/dashboard-activity";
import { activityDetails } from "@/lib/lead-activity";
import { resolveOrgTheme } from "@/lib/theme";
import { ALL_PERMISSIONS, DEFAULT_ROLES, resolveOrgRoles, type PermissionKey } from "@/lib/permissions";
import { calculateStageDeadline, DEFAULT_INSTALLATION_STAGES } from "@/lib/workflow";
import { getOrgWorkflowConfig, getOrgLeadWorkflows } from "@/lib/workflow.server";

export type Membership = {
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
        .select("org_id, role, created_at, organizations(name, slug, logo_url, status, theme)")
        .eq("user_id", userId)
        .order("created_at", { ascending: true }),
      supabase.from("platform_admins").select("id").eq("user_id", userId).maybeSingle(),
      supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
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

    const memberships: Membership[] = (memberRows ?? [])
      .map((row) => {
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

        const themeObj = (org.theme ?? {}) as Record<string, unknown>;
        const memberRoles = (themeObj["member_roles"] as Record<string, string> | null) ?? {};
        const proposalAccess = (themeObj["proposal_access"] as Record<string, boolean> | null) ?? {};
        const customRoles = resolveOrgRoles(themeObj["custom_roles"] as any);
        const assignedRoleId = memberRoles[userId] || (row["role"] as string);
        const roleDef =
          customRoles.find((r) => r.id === assignedRoleId) ||
          DEFAULT_ROLES.find((r) => r.id === row["role"]) ||
          DEFAULT_ROLES[0];

        const explicitProposalAccess = proposalAccess[userId];
        let effectivePermissions = [...roleDef.permissions];
        if (roleDef.id === "admin" || roleDef.baseRole === "admin" || (row["role"] as string) === "admin") {
          effectivePermissions = [...ALL_PERMISSIONS];
        } else if (explicitProposalAccess === true) {
          if (!effectivePermissions.includes("proposals.create")) effectivePermissions.push("proposals.create");
          if (!effectivePermissions.includes("proposals.view")) effectivePermissions.push("proposals.view");
        } else if (explicitProposalAccess === false) {
          effectivePermissions = effectivePermissions.filter((p) => p !== "proposals.create");
        }

        return {
          org_id: row["org_id"] as string,
          role: row["role"] as OrgRole,
          custom_role: roleDef.id,
          role_name: roleDef.name,
          permissions: effectivePermissions,
          name: org.name,
          slug: org.slug,
          logo_url: org.logo_url,
          status: org.status,
          theme: resolveOrgTheme(org.theme, org.slug),
        };
      })
      .filter((m): m is Membership => m !== null);

    return {
      userId,
      email,
      fullName: (profile?.["full_name"] as string | null) ?? email,
      isPlatformAdmin: Boolean(adminRow),
      memberships,
    };
  });

export type ActionItemType = "workflow" | "task" | "followup";

export type DashboardActionItem = {
  id: string;
  type: ActionItemType;
  leadId: string;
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
  } | null;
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
};

export type DashboardOperations = {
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
};

export type DashboardData = {
  totals: {
    leads: number;
    won: number;
    lost: number;
    open: number;
    pipelineValue: number;
    wonValue: number;
    avgDealValue: number;
    winRate: number;
    newLast30: number;
  };
  pipeline: { status: LeadStatus; count: number }[];
  bySource: { source: string; count: number }[];
  byService: { service_type: string; count: number; value: number }[];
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
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<DashboardData> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);

    const [
      leadsRes,
      tasksRes,
      orgThemeRes,
      profilesRes,
      recentRes,
    ] = await Promise.all([
      supabase
        .from("leads")
        .select("id, name, status, estimated_value, source, service_type, created_at, phone, email, assigned_to")
        .eq("org_id", data.orgId)
        .is("deleted_at", null),
      supabase
        .from("lead_tasks")
        .select("id, lead_id, title, due_date, assigned_to, status, leads(name, status, phone, email)")
        .eq("org_id", data.orgId)
        .eq("status", "open")
        .order("due_date", { ascending: true })
        .limit(100),
      supabase
        .from("organizations")
        .select("theme")
        .eq("id", data.orgId)
        .maybeSingle(),
      supabase.from("profiles").select("id, full_name, email"),
      supabase
        .from("lead_activities")
        .select(
          "id, lead_id, actor_id, event_type, description, metadata, created_at, leads(name, deleted_at)",
        )
        .eq("org_id", data.orgId)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

    const orgTheme = (orgThemeRes.data?.["theme"] as Record<string, unknown> | null) ?? {};
    const rawWorkflowConfig = orgTheme["workflow_config"] as Record<string, any> | undefined;
    const workflowConfig = rawWorkflowConfig
      ? {
          stages: rawWorkflowConfig.stages?.length ? rawWorkflowConfig.stages : DEFAULT_INSTALLATION_STAGES,
          leadStatuses: rawWorkflowConfig.leadStatuses?.length ? rawWorkflowConfig.leadStatuses : LEAD_STATUSES,
          deadlines: rawWorkflowConfig.deadlines ?? {},
        }
      : { stages: DEFAULT_INSTALLATION_STAGES, leadStatuses: LEAD_STATUSES, deadlines: {} };
    const leadWorkflows = (orgTheme["lead_workflows"] as Record<string, any> | undefined) ?? {};

    if (leadsRes.error) {
      console.error("Dashboard leads lookup failed", {
        code: leadsRes.error.code,
        message: leadsRes.error.message,
      });
      throw new Error("Could not load dashboard leads");
    }

    const rows = leadsRes.data ?? [];
    const openTasks = tasksRes.error ? [] : (tasksRes.data ?? []);
    const recent = recentRes.error ? [] : (recentRes.data ?? []);

    const profileMap: Record<string, string> = {};
    for (const p of profilesRes.data ?? []) {
      if (p.id) {
        profileMap[p.id] = p.full_name || p.email || "Team member";
      }
    }

    const counts: Record<string, number> = {};
    const sourceCounts: Record<string, number> = {};
    const serviceAgg: Record<string, { count: number; value: number }> = {};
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
      const service = (row["service_type"] as string | null) || "solar";
      serviceAgg[service] ??= { count: 0, value: 0 };
      serviceAgg[service].count += 1;
      if (status !== "lost") serviceAgg[service].value += value;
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

    // Resolve actor names directly from profileMap to save an extra roundtrip
    const actors = new Map<string, string>();
    for (const r of recent ?? []) {
      const actorId = r["actor_id"] as string | null;
      if (actorId && !actors.has(actorId)) {
        actors.set(actorId, profileMap[actorId] || "Team member");
      }
    }

    const statuses: LeadStatus[] = [...LEAD_STATUSES];

    // ==========================================
    // Operations & Action-Oriented Logic
    // ==========================================
    const now = new Date();
    const todayStr =
      data.today ??
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const todayTime = new Date(`${todayStr}T00:00:00Z`).getTime();

    const overdueItems: DashboardActionItem[] = [];
    const dueTodayItems: DashboardActionItem[] = [];
    const upcomingItems: DashboardActionItem[] = [];
    const activeInstallations: DashboardActionItem[] = [];
    const pendingFollowups: DashboardActionItem[] = [];
    let completedInstallationsCount = 0;

    const stagesList =
      workflowConfig.stages && workflowConfig.stages.length > 0
        ? workflowConfig.stages
        : DEFAULT_INSTALLATION_STAGES;
    const stageCounts: Record<string, number> = {};
    for (const s of stagesList) {
      stageCounts[s.id] = 0;
    }

    for (const row of rows) {
      const leadId = row["id"] as string;
      const leadName = row["name"] as string;
      const leadStatus = row["status"] as LeadStatus;
      const assignedId = (row["assigned_to"] as string | null) ?? null;
      const assignedUser = assignedId
        ? { id: assignedId, name: profileMap[assignedId] ?? "Team member" }
        : null;

      const wf = leadWorkflows[leadId];
      const stageId = wf?.installation_stage ?? "not_started";
      const stageDef = stagesList.find((s) => s.id === stageId) ?? stagesList[0];
      const stageStartedAt = wf?.stage_updated_at ?? (row["created_at"] as string);
      const customDueDate = wf?.stage_due_date ?? null;

      if (stageCounts[stageId] !== undefined) {
        stageCounts[stageId]++;
      }

      if (stageId === "completed") {
        completedInstallationsCount++;
      }

      // Check active installation workflow
      if (stageId !== "not_started" && stageId !== "completed" && leadStatus !== "lost") {
        const deadlineInfo = calculateStageDeadline({
          installationStage: stageId,
          stageStartedAt,
          customDueDate,
          workflowConfig,
        });

        const isDueToday =
          deadlineInfo.dueDate === todayStr || deadlineInfo.daysRemaining === 0;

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
            : deadlineInfo.daysRemaining !== null && deadlineInfo.daysRemaining <= 7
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
          urgencyLabel: isDueToday
            ? `Due today: ${stageDef.name}`
            : deadlineInfo.label,
          detailUrl: `/leads/${leadId}`,
        };

        activeInstallations.push(actionItem);

        if (isDueToday) {
          dueTodayItems.push(actionItem);
        } else if (deadlineInfo.daysRemaining !== null) {
          if (deadlineInfo.daysRemaining < 0) {
            overdueItems.push(actionItem);
          } else if (deadlineInfo.daysRemaining <= 7) {
            upcomingItems.push(actionItem);
          }
        }
      }

      // Pending follow-ups: New or Contacted leads
      if ((leadStatus === "new" || leadStatus === "contacted") && leadStatus !== "lost") {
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

      const leadId = task["lead_id"] as string;
      const leadName = leadInfo?.name ?? "Lead";
      const assignedId = (task["assigned_to"] as string | null) ?? null;
      const assignedUser = assignedId
        ? { id: assignedId, name: profileMap[assignedId] ?? "Team member" }
        : null;

      const taskDue = task["due_date"] as string;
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
          : "warning",
        dueDate: taskDue,
        dueDateFormatted,
        daysRemaining: diffDays,
        assignedTo: assignedUser,
        leadStatus: leadInfo?.status ?? "qualified",
        phone: leadInfo?.phone ?? null,
        email: leadInfo?.email ?? null,
        serviceType: "hvac",
        urgencyLabel: isDueToday
          ? `Due today: ${task["title"]}`
          : diffDays < 0
          ? `${Math.abs(diffDays)}d overdue: ${task["title"]}`
          : `Due in ${diffDays}d: ${task["title"]}`,
        detailUrl: `/leads/${leadId}`,
      };

      if (isDueToday) {
        dueTodayItems.push(taskItem);
      } else if (diffDays < 0) {
        overdueItems.push(taskItem);
      } else if (diffDays <= 7) {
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

    const stageDistribution: InstallationStageSummary[] = stagesList.map((stage) => ({
      id: stage.id,
      name: stage.name,
      order: stage.order,
      color: stage.color,
      count: stageCounts[stage.id] ?? 0,
    }));

    const operations: DashboardOperations = {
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
    };

    return {
      totals: {
        leads: rows.length,
        won,
        lost,
        open: rows.filter((r) => isOpenLeadStatus(r["status"] as LeadStatus)).length,
        pipelineValue,
        wonValue,
        avgDealValue: won > 0 ? Math.round(wonValue / won) : 0,
        winRate: decided > 0 ? Math.round((won / decided) * 100) : 0,
        newLast30,
      },
      pipeline: statuses.map((status) => ({ status, count: counts[status] ?? 0 })),
      bySource: Object.entries(sourceCounts)
        .map(([source, count]) => ({ source, count }))
        .sort((a, b) => b.count - a.count),
      byService: Object.entries(serviceAgg)
        .map(([service_type, agg]) => ({ service_type, ...agg }))
        .sort((a, b) => b.value - a.value),
      topLeads,
      recent: (recent ?? []).map((r) => {
        const rawLead = r["leads"] as unknown;
        const lead = (Array.isArray(rawLead) ? rawLead[0] : rawLead) as {
          name: string;
          deleted_at: string | null;
        } | null;
        return {
          id: r["id"] as string,
          ...dashboardActivityLead(lead, r["lead_id"] as string),
          actor: activityActorLabel(actors, r["actor_id"] as string | null),
          event_type: r["event_type"] as string,
          description: (r["description"] as string | null) ?? null,
          created_at: r["created_at"] as string,
          ...activityDetails(r["metadata"], r["created_at"] as string),
        };
      }),
      operations,
    };
  });

