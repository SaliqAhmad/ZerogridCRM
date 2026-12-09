import { seesAllHouseholds } from "./household-sales";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { activityActorProfile, loadActivityProfiles } from "./activity-actors.server";
import { leadPlacementFilter, withLeadPlacement } from "./lead-placement";
import { requireOrgMembership } from "./org.server";
import { missingTaskAssignees, taskAssignees } from "./tasks.functions";
import { crmUuid } from "./validation";
import { calculateStageDeadline, resolveWorkflowConfig, stagesForWorkflow } from "./workflow";
import type { LeadWorkflowRecord } from "./workflow.server";

export type CalendarWorkItem = {
  id: string;
  kind: "task" | "workflow";
  title: string;
  date: string;
  leadId: string | null;
  leadName: string | null;
  assigneeIds: string[];
};

export const getDashboardCalendar = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ orgId: crmUuid(), month: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/) }),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { orgId, month } = data;
    const access = await requireOrgMembership(supabase, userId, orgId, "leads.view");
    const canViewTeam = seesAllHouseholds(access);
    const admin = getSupabaseAdmin();
    const reader = canViewTeam ? admin : supabase;
    const monthStart = `${month}-01`;
    const [year, monthNumber] = month.split("-").map(Number);
    const monthEnd = `${month}-${new Date(Date.UTC(year!, monthNumber!, 0)).getUTCDate()}`;

    async function loadTasks() {
      const items: CalendarWorkItem[] = [];
      const pageSize = 200;
      const load = (offset: number, multi: boolean) => {
        let query = reader
          .from("lead_tasks")
          .select(
            "id, lead_id, title, due_date, assigned_to, leads(name, deleted_at)" +
              (multi ? ", assignee_ids" : ""),
          )
          .eq("org_id", orgId)
          .eq("status", "open")
          .gte("due_date", monthStart)
          .lte("due_date", monthEnd)
          .order("id")
          .range(offset, offset + pageSize - 1);
        if (!canViewTeam) {
          query = multi
            ? query.contains("assignee_ids", [userId])
            : query.eq("assigned_to", userId);
        }
        return query;
      };

      let multi = true;
      for (let offset = 0; ; offset += pageSize) {
        let result = await load(offset, multi);
        if (multi && missingTaskAssignees(result.error)) {
          multi = false;
          result = await load(offset, multi);
        }
        if (result.error) {
          if (["42P01", "PGRST205"].includes(result.error.code)) {
            return { items, unavailable: true };
          }
          throw new Error("Could not load calendar tasks.");
        }

        const rows = result.data as unknown as {
          id: string;
          lead_id: string | null;
          title: string;
          due_date: string;
          assigned_to: string | null;
          assignee_ids?: string[];
          leads: { name: string; deleted_at: string | null } | null;
        }[];
        for (const task of rows) {
          if (task.leads?.deleted_at) continue;
          items.push({
            id: `task-${task.id}`,
            kind: "task",
            title: task.title,
            date: task.due_date,
            leadId: task.leads ? task.lead_id : null,
            leadName: task.leads?.name ?? null,
            assigneeIds: taskAssignees(task),
          });
        }
        if (rows.length < pageSize) return { items, unavailable: false };
      }
    }

    const [tasks, organization] = await Promise.all([
      loadTasks(),
      admin.from("organizations").select("theme").eq("id", orgId).single(),
    ]);
    if (organization.error) throw new Error("Could not load workflow deadlines.");

    const theme = (organization.data.theme ?? {}) as Record<string, unknown>;
    const config = resolveWorkflowConfig(
      theme["workflow_config"] as Parameters<typeof resolveWorkflowConfig>[0],
    );
    const workflows = (theme["lead_workflows"] ?? {}) as Record<string, LeadWorkflowRecord>;
    const deadlines = new Map<string, { date: string; title: string }>();
    for (const [leadId, workflow] of Object.entries(workflows)) {
      if (!workflow?.stage_updated_at) continue;
      const stages = stagesForWorkflow(config, workflow.workflow_type);
      const stage = stages.find(({ id }) => id === workflow.installation_stage);
      if (!stage) continue;
      const { dueDate } = calculateStageDeadline({
        installationStage: stage.id,
        stageStartedAt: workflow.stage_updated_at,
        customDueDate: workflow.stage_due_date,
        workflowConfig: { ...config, stages },
      });
      if (dueDate && dueDate >= monthStart && dueDate <= monthEnd) {
        deadlines.set(leadId, { date: dueDate, title: stage.name });
      }
    }

    const leadIds = [...deadlines.keys()];
    const items = [...tasks.items];
    for (let offset = 0; offset < leadIds.length; offset += 100) {
      const { data: leads, error } = await withLeadPlacement((legacy) => {
        let query = reader
          .from("leads")
          .select("id, name, assigned_to")
          .eq("org_id", orgId)
          .is("deleted_at", null)
          .neq("status", "lost")
          .or(leadPlacementFilter("pipeline", "all", legacy))
          .in("id", leadIds.slice(offset, offset + 100));
        if (!canViewTeam) query = query.eq("assigned_to", userId);
        return query;
      });
      if (error) throw new Error("Could not load workflow deadlines.");
      for (const lead of leads ?? []) {
        const deadline = deadlines.get(lead.id)!;
        items.push({
          id: `wf-${lead.id}`,
          kind: "workflow",
          ...deadline,
          leadId: lead.id,
          leadName: lead.name,
          assigneeIds: lead.assigned_to ? [lead.assigned_to] : [],
        });
      }
    }

    const ids = [...new Set(items.flatMap((item) => item.assigneeIds))];
    const profiles = await loadActivityProfiles(reader, ids);
    const people = ids
      .map((id) => ({
        id,
        ...activityActorProfile(profiles, id, "Team member"),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return { items, people, canViewTeam, tasksUnavailable: tasks.unavailable };
  });
