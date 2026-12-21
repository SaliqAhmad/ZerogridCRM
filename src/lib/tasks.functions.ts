import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { crmUuid } from "@/lib/validation";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import { seesAllHouseholds } from "./household-sales";
import { requireLeadRecord } from "./record-access.server";
import { leadPlacementFilter, withLeadPlacement } from "./lead-placement";
import { taskInputSchema, taskUpdateInputSchema } from "@/lib/schemas";

export type Task = {
  id: string;
  lead_id: string | null;
  lead_name: string;
  can_open_lead: boolean;
  title: string;
  description?: string | null;
  due_date: string | null;
  assigned_to: string | null;
  created_by: string | null;
  assignee_ids: string[];
  unread_assigned_at?: string;
  status: "open" | "done";
  completed_at: string | null;
};

const TASK_COLUMNS =
  "id, lead_id, title, due_date, assigned_to, created_by, status, completed_at, leads(name)";

const MULTI_COLUMNS = TASK_COLUMNS + ", assignee_ids";

type TaskError = { code?: string; message?: string } | null;

function missingDescription(error: TaskError) {
  return (
    !!error &&
    ["42703", "PGRST204"].includes(error.code ?? "") &&
    /\bdescription\b/i.test(error.message ?? "")
  );
}

// A legacy schema may lack either optional column. Retry reads only.
export async function readTaskRows<T extends { error: TaskError }>(
  load: (multi: boolean, extra: string) => PromiseLike<T>,
) {
  let multi = true;
  let extra = ", description";
  for (;;) {
    const result = await load(multi, extra);
    if (extra && missingDescription(result.error)) extra = "";
    else if (multi && missingTaskAssignees(result.error)) multi = false;
    else return result;
  }
}

export function missingTaskAssignees(error: { code?: string; message?: string } | null) {
  return (
    !!error &&
    ["42703", "PGRST204"].includes(error.code ?? "") &&
    /assignee_ids/i.test(error.message ?? "")
  );
}

export function taskAssignees(row: { assigned_to?: string | null; assignee_ids?: string[] }) {
  return row.assignee_ids ?? (row.assigned_to ? [row.assigned_to] : []);
}

export const TASK_ACTIVITY_FILTER = "(task_created,task_completed,task_updated,task_deleted)";

export function filterTasksByAssignee<
  Query extends {
    contains: (column: string, values: string[]) => Query;
    eq: (column: string, value: string) => Query;
  },
>(query: Query, multi: boolean, userId: string) {
  return multi ? query.contains("assignee_ids", [userId]) : query.eq("assigned_to", userId);
}

export function filterPersonalTasks<Query extends { or: (filters: string) => Query }>(
  query: Query,
  multi: boolean,
  userId: string,
) {
  const assigned = multi ? `assignee_ids.cs.{${userId}}` : `assigned_to.eq.${userId}`;
  return query.or(`created_by.eq.${userId},${assigned}`);
}

export function taskAssignmentError(error: { code?: string; message?: string } | null) {
  if (missingDescription(error))
    return "Task descriptions require migration 0071. Remove the description to save without it.";
  if (error?.code === "23514") return "Select active members of this workspace.";
  if (
    error?.code === "42501" &&
    /only create tasks assigned to yourself|team assignment permission required/i.test(
      error.message ?? "",
    )
  )
    return "Assigning tasks to teammates requires database migration 0060. Ask a workspace admin to complete setup.";
  return undefined;
}

function mapTask(row: Record<string, unknown>): Task {
  const raw = row["leads"] as unknown;
  const lead = (Array.isArray(raw) ? raw[0] : raw) as { name: string } | null;
  return {
    id: row["id"] as string,
    lead_id: row["lead_id"] as string | null,
    lead_name: lead?.name ?? (row["lead_id"] ? "Linked lead or project" : "Standalone task"),
    can_open_lead: Boolean(lead),
    title: row["title"] as string,
    description: (row["description"] as string | null) ?? null,
    due_date: (row["due_date"] as string | null) ?? null,
    assigned_to: (row["assigned_to"] as string | null) ?? null,
    created_by: (row["created_by"] as string | null) ?? null,
    assignee_ids: taskAssignees(row as Parameters<typeof taskAssignees>[0]),
    status: row["status"] as Task["status"],
    completed_at: (row["completed_at"] as string | null) ?? null,
  };
}

function tableMissing(message: string | undefined) {
  return /lead_tasks|schema cache|does not exist/i.test(message ?? "");
}

export const getMyTaskCount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ orgId: crmUuid() }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    const load = () =>
      supabase
        .from("lead_tasks")
        .select("id", { count: "exact", head: true })
        .eq("org_id", data.orgId)
        .eq("status", "open");
    const countAssigned = async () => {
      let result = await load().contains("assignee_ids", [userId]);
      if (missingTaskAssignees(result.error)) result = await load().eq("assigned_to", userId);
      if (result.error && !tableMissing(result.error.message))
        throw new Error("Could not count assigned tasks");
      return result.count ?? 0;
    };
    const [count, unread] = await Promise.all([
      countAssigned(),
      supabase
        .from("task_assignment_notifications")
        .select("task_id, lead_tasks!inner(status)", { count: "exact", head: true })
        .eq("org_id", data.orgId)
        .eq("user_id", userId)
        .is("read_at", null)
        .eq("lead_tasks.status", "open"),
    ]);
    return { count, unread: unread.count ?? 0 };
  });

export const markTaskAssignmentsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      orgId: crmUuid(),
      taskIds: z.array(crmUuid()).min(1).max(200),
      seenThrough: z.string().datetime({ offset: true }),
    }),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    const { error } = await supabase
      .from("task_assignment_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("org_id", data.orgId)
      .eq("user_id", userId)
      .in("task_id", data.taskIds)
      .is("read_at", null)
      .lte("assigned_at", data.seenThrough);
    if (error) throw new Error("Could not mark task assignments as read.");
    return { ok: true };
  });

/** Open tasks for the signed-in user (or the whole team), due on or before `today`, plus upcoming. */
export const listMyTasks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        scope: z.enum(["mine", "team"]).default("mine"),
        assigneeId: crmUuid().optional(),
        today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        taskId: crmUuid().optional(),
        includeCompleted: z.boolean().optional(),
        includeCreated: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      overdue: Task[];
      today: Task[];
      upcoming: Task[];
      unscheduled: Task[];
      completed: Task[];
      unavailable: boolean;
    }> => {
      const { supabase, userId } = context;
      const access = await requireOrgMembership(supabase, userId, data.orgId);
      const canViewTeam = seesAllHouseholds(access);
      const ownTasks = data.scope === "mine" || !canViewTeam;
      const load = (
        multi: boolean,
        extra: string,
        taskId?: string,
        status: "open" | "done" = "open",
      ) => {
        let q = supabase
          .from("lead_tasks")
          .select((multi ? MULTI_COLUMNS : TASK_COLUMNS) + extra)
          .eq("org_id", data.orgId)
          .order(status === "done" ? "completed_at" : "due_date", {
            ascending: status !== "done",
            nullsFirst: false,
          })
          .limit(200);
        if (!taskId) q = q.eq("status", status);
        if (!ownTasks && data.assigneeId) q = filterTasksByAssignee(q, multi, data.assigneeId);
        if (ownTasks) {
          q =
            data.includeCreated && !canViewTeam
              ? filterPersonalTasks(q, multi, userId)
              : filterTasksByAssignee(q, multi, userId);
        }
        return taskId ? q.eq("id", taskId) : q;
      };
      const result = await readTaskRows(load);
      const { data: rows, error } = result;
      if (error) {
        if (tableMissing(error.message))
          return {
            overdue: [],
            today: [],
            upcoming: [],
            unscheduled: [],
            completed: [],
            unavailable: true,
          };
        throw new Error("Could not load tasks");
      }
      const tasks = ((rows ?? []) as unknown as Record<string, unknown>[]).map(mapTask);
      if (data.taskId && !tasks.some(({ id }) => id === data.taskId)) {
        const target = await readTaskRows((multi, extra) => load(multi, extra, data.taskId));
        if (target.error) throw new Error("Could not load the linked task");
        tasks.push(...(target.data as unknown as Record<string, unknown>[]).map(mapTask));
      }
      if (data.includeCompleted) {
        const done = await readTaskRows((multi, extra) => load(multi, extra, undefined, "done"));
        if (done.error) throw new Error("Could not load completed tasks");
        const seen = new Set(tasks.map((task) => task.id));
        tasks.push(
          ...((done.data ?? []) as unknown as Record<string, unknown>[])
            .map(mapTask)
            .filter((task) => !seen.has(task.id)),
        );
      }
      if (ownTasks && tasks.length) {
        const { data: notices } = await supabase
          .from("task_assignment_notifications")
          .select("task_id, assigned_at")
          .eq("org_id", data.orgId)
          .eq("user_id", userId)
          .is("read_at", null)
          .in(
            "task_id",
            tasks.map((task) => task.id),
          );
        const unread = new Map(
          (notices ?? []).map((notice) => [notice.task_id, notice.assigned_at]),
        );
        for (const task of tasks) {
          const assignedAt = unread.get(task.id);
          if (assignedAt) task.unread_assigned_at = assignedAt;
        }
      }
      return {
        overdue: tasks.filter(
          (t) => t.status === "open" && t.due_date !== null && t.due_date < data.today,
        ),
        today: tasks.filter((t) => t.status === "open" && t.due_date === data.today),
        upcoming: tasks.filter(
          (t) => t.status === "open" && t.due_date !== null && t.due_date > data.today,
        ),
        unscheduled: tasks.filter((t) => t.status === "open" && t.due_date === null),
        completed: tasks
          .filter((t) => t.status === "done")
          .sort((first, second) =>
            (second.completed_at ?? "").localeCompare(first.completed_at ?? ""),
          ),
        unavailable: false,
      };
    },
  );

export const listLeadTasks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid(), leadId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<{ tasks: Task[]; unavailable: boolean }> => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId);
    const load = (multi: boolean, extra: string) => {
      const query = supabase
        .from("lead_tasks")
        .select((multi ? MULTI_COLUMNS : TASK_COLUMNS) + extra)
        .eq("org_id", data.orgId)
        .eq("lead_id", data.leadId)
        .order("status", { ascending: true })
        .order("due_date", { ascending: true });
      return seesAllHouseholds(access) ? query : filterPersonalTasks(query, multi, userId);
    };
    const result = await readTaskRows(load);
    const { data: rows, error } = result;
    if (error) {
      if (tableMissing(error.message)) return { tasks: [], unavailable: true };
      throw new Error("Could not load tasks");
    }
    return {
      tasks: ((rows ?? []) as unknown as Record<string, unknown>[]).map(mapTask),
      unavailable: false,
    };
  });

const coownerInput = z.object({ orgId: crmUuid(), leadId: crmUuid() });
export const listTaskCoowners = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(coownerInput)
  .handler(async ({ data, context: { supabase, userId } }) => {
    await requireOrgMembership(supabase, userId, data.orgId, "admin");
    const result = await getSupabaseAdmin()
      .from("lead_task_coowners")
      .select("user_id")
      .eq("org_id", data.orgId)
      .eq("lead_id", data.leadId);
    if (result.error && ["42P01", "PGRST205"].includes(result.error.code))
      return { ids: [] as string[], unavailable: true };
    if (result.error) throw new Error("Could not load task co-owners.");
    return { ids: result.data.map((row) => row.user_id as string), unavailable: false };
  });
export const setTaskCoowner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(coownerInput.extend({ memberId: crmUuid(), enabled: z.boolean() }))
  .handler(async ({ data, context: { supabase, userId } }) => {
    await requireOrgMembership(supabase, userId, data.orgId, "admin");
    const key = { org_id: data.orgId, lead_id: data.leadId, user_id: data.memberId };
    const table = getSupabaseAdmin().from("lead_task_coowners");
    const result = data.enabled
      ? await table.upsert(key, { onConflict: "org_id,lead_id,user_id", ignoreDuplicates: true })
      : await table.delete().match(key);
    if (result.error)
      throw new Error(
        "Could not update task co-ownership. Check the record and member are active.",
      );
    return { ok: true };
  });

export const listTaskTargets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ orgId: crmUuid(), search: z.string().trim().max(100) }))
  .handler(async ({ data, context: { supabase, userId } }) => {
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    const targets = await supabase.rpc("crm_task_targets", {
      p_org: data.orgId,
      p_search: data.search,
    });
    if (!targets.error)
      return (targets.data ?? []) as { id: string; name: string; address: string | null }[];
    if (targets.error.code !== "PGRST202")
      throw new Error("Could not load leads and installation projects.");
    const result = await withLeadPlacement((legacy) => {
      let query = supabase
        .from("leads")
        .select("id,name,address")
        .eq("org_id", data.orgId)
        .is("deleted_at", null)
        .or(leadPlacementFilter("pipeline", "all", legacy));
      if (!seesAllHouseholds(access)) query = query.eq("assigned_to", userId);
      if (data.search)
        query = query.ilike("name", "%" + data.search.replace(/[\\%_]/g, "\\$&") + "%");
      return query.order("name").order("id").limit(30);
    });
    if (result.error) throw new Error("Could not load leads and installation projects.");
    return result.data ?? [];
  });

export const createTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({ orgId: crmUuid(), leadId: crmUuid().nullable(), task: taskInputSchema })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    const assignees = [
      ...new Set(data.task.assignee_ids ?? (data.task.assigned_to ? [data.task.assigned_to] : [])),
    ];
    if (data.leadId) {
      const target = await supabase.rpc("crm_task_targets", {
        p_org: data.orgId,
        p_search: "",
        p_lead: data.leadId,
      });
      if (target.error?.code === "PGRST202")
        await requireLeadRecord(supabase, userId, data.orgId, data.leadId);
      else if (target.error || !target.data?.length)
        throw new Error("Choose a record you own or co-own.");
    }
    const insert = (multi: boolean) =>
      supabase.from("lead_tasks").insert({
        org_id: data.orgId,
        lead_id: data.leadId,
        title: data.task.title,
        ...(data.task.description ? { description: data.task.description } : {}),
        due_date: data.task.due_date,
        ...(multi ? { assignee_ids: assignees } : { assigned_to: assignees[0] }),
        created_by: userId,
      });
    let result = await insert(true);
    if (missingTaskAssignees(result.error)) {
      if (assignees.length > 1) throw new Error("Multiple assignees require migration 0015.");
      result = await insert(false);
    }
    const { error } = result;
    if (error?.code === "23502" && /due_date/i.test(error.message ?? ""))
      throw new Error(
        "Tasks without deadlines require database migration 0057. Set a deadline until it is applied.",
      );
    if (
      !data.leadId &&
      (error?.code === "23502" || /lead does not belong to org/i.test(error?.message ?? ""))
    )
      throw new Error("Standalone tasks require database migration 0048.");
    const assignmentError = taskAssignmentError(error);
    if (assignmentError) throw new Error(assignmentError);
    if (error)
      throw new Error(
        tableMissing(error.message) ? "Tasks are not set up yet" : "Could not create the task",
      );
    if (data.leadId)
      await getSupabaseAdmin()
        .from("lead_activities")
        .insert({
          org_id: data.orgId,
          lead_id: data.leadId,
          actor_id: userId,
          event_type: "task_created",
          description: `Task added: ${data.task.title}${data.task.due_date ? ` (due ${data.task.due_date})` : " (no deadline)"}`,
          metadata: { assignee_ids: assignees },
        });
    return { ok: true };
  });

export const setTaskDone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), taskId: crmUuid(), done: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    const update = (multi: boolean) => {
      const query = supabase
        .from("lead_tasks")
        .update({
          status: data.done ? "done" : "open",
          completed_at: data.done ? new Date().toISOString() : null,
        })
        .eq("org_id", data.orgId)
        .eq("status", data.done ? "open" : "done")
        .eq("id", data.taskId);
      return (seesAllHouseholds(access) ? query : filterPersonalTasks(query, multi, userId))
        .select("lead_id, title")
        .maybeSingle();
    };
    let result = await update(true);
    if (missingTaskAssignees(result.error)) result = await update(false);
    const { data: row, error } = result;
    if (error || !row) throw new Error("Could not update the task");
    if (data.done && row["lead_id"]) {
      await getSupabaseAdmin()
        .from("lead_activities")
        .insert({
          org_id: data.orgId,
          lead_id: row["lead_id"] as string,
          actor_id: userId,
          event_type: "task_completed",
          description: `Task completed: ${row["title"] as string}`,
          metadata: {},
        });
    }
    return { ok: true };
  });

export const rescheduleTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        taskId: crmUuid(),
        previousDate: z.iso.date().nullable(),
        previousStatus: z.enum(["open", "done"]),
        dueDate: z.iso.date().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    let query = supabase
      .from("lead_tasks")
      .update({ due_date: data.dueDate, status: "open", completed_at: null })
      .eq("org_id", data.orgId)
      .eq("id", data.taskId)
      .eq("status", data.previousStatus);
    if (!seesAllHouseholds(access)) query = query.eq("created_by", userId);
    query =
      data.previousDate === null
        ? query.is("due_date", null)
        : query.eq("due_date", data.previousDate);
    const { data: row, error } = await query.select("lead_id, title").maybeSingle();
    if (error || !row) throw new Error("Could not move this task. Refresh and try again.");
    if (row.lead_id)
      await getSupabaseAdmin()
        .from("lead_activities")
        .insert({
          org_id: data.orgId,
          lead_id: row.lead_id,
          actor_id: userId,
          event_type: "task_updated",
          description: `Task updated: ${row.title} (${data.dueDate ? `due ${data.dueDate}` : "no deadline"})`,
          metadata: {},
        });
    return { ok: true };
  });

export const updateTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        taskId: crmUuid(),
        task: taskUpdateInputSchema,
        status: z.enum(["open", "done"]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    const canViewTeam = seesAllHouseholds(access);
    const requested =
      data.task.assignee_ids ?? (data.task.assigned_to ? [data.task.assigned_to] : undefined);
    const assignees = requested && [...new Set(requested)];
    let statusChange: { status: "open" | "done"; completed_at: string | null } | undefined;
    if (data.status) {
      const query = supabase
        .from("lead_tasks")
        .select("status")
        .eq("org_id", data.orgId)
        .eq("id", data.taskId);
      const current = await (canViewTeam ? query : query.eq("created_by", userId)).maybeSingle();
      if (current.error || !current.data) throw new Error("Could not load the task for editing");
      if (current.data.status !== data.status)
        statusChange = {
          status: data.status,
          completed_at: data.status === "done" ? new Date().toISOString() : null,
        };
    }
    const update = (multi: boolean) => {
      const query = supabase
        .from("lead_tasks")
        .update({
          ...statusChange,
          title: data.task.title,
          ...(data.task.description !== undefined
            ? { description: data.task.description || null }
            : {}),
          due_date: data.task.due_date,
          ...(assignees
            ? multi
              ? { assignee_ids: assignees }
              : { assigned_to: assignees[0] }
            : {}),
        })
        .eq("org_id", data.orgId)
        .eq("id", data.taskId);
      return (canViewTeam ? query : query.eq("created_by", userId)).select("lead_id").maybeSingle();
    };
    let result = await update(true);
    if (missingTaskAssignees(result.error)) {
      if (assignees && assignees.length > 1)
        throw new Error("Multiple assignees require migration 0015.");
      result = await update(false);
    }
    const { data: row, error } = result;
    if (error?.code === "23502" && /due_date/i.test(error.message ?? ""))
      throw new Error(
        "Tasks without deadlines require database migration 0057. Set a deadline until it is applied.",
      );
    const assignmentError = taskAssignmentError(error);
    if (assignmentError) throw new Error(assignmentError);
    if (error || !row) throw new Error("Could not save the task");
    if (row["lead_id"])
      await getSupabaseAdmin()
        .from("lead_activities")
        .insert({
          org_id: data.orgId,
          lead_id: row["lead_id"] as string,
          actor_id: userId,
          event_type: statusChange?.status === "done" ? "task_completed" : "task_updated",
          description: `Task updated: ${data.task.title}${data.task.due_date ? ` (due ${data.task.due_date})` : " (no deadline)"}`,
          metadata: assignees ? { assignee_ids: assignees } : {},
        });
    return { ok: true };
  });

export const deleteTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid(), taskId: crmUuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId, "leads.edit");
    const query = supabase
      .from("lead_tasks")
      .delete()
      .eq("org_id", data.orgId)
      .eq("id", data.taskId);
    const { data: rows, error } = await (
      seesAllHouseholds(access) ? query : query.eq("created_by", userId)
    ).select("lead_id, title");
    if (error) throw new Error("Could not delete the task");
    const row = rows?.[0];
    if (!row) throw new Error("Only the person who created this task or an admin can delete it");
    if (row["lead_id"])
      await getSupabaseAdmin()
        .from("lead_activities")
        .insert({
          org_id: data.orgId,
          lead_id: row["lead_id"] as string,
          actor_id: userId,
          event_type: "task_deleted",
          description: `Task deleted: ${row["title"] as string}`,
          metadata: {},
        });
    return { ok: true };
  });
