import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import { taskInputSchema } from "@/lib/schemas";

export type Task = {
  id: string;
  lead_id: string;
  lead_name: string;
  title: string;
  due_date: string;
  assigned_to: string | null;
  status: "open" | "done";
  completed_at: string | null;
};

const TASK_COLUMNS = "id, lead_id, title, due_date, assigned_to, status, completed_at, leads(name)";

function mapTask(row: Record<string, unknown>): Task {
  const raw = row["leads"] as unknown;
  const lead = (Array.isArray(raw) ? raw[0] : raw) as { name: string } | null;
  return {
    id: row["id"] as string,
    lead_id: row["lead_id"] as string,
    lead_name: lead?.name ?? "Lead",
    title: row["title"] as string,
    due_date: row["due_date"] as string,
    assigned_to: (row["assigned_to"] as string | null) ?? null,
    status: row["status"] as Task["status"],
    completed_at: (row["completed_at"] as string | null) ?? null,
  };
}

function tableMissing(message: string | undefined) {
  return /lead_tasks|schema cache|does not exist/i.test(message ?? "");
}

/** Open tasks for the signed-in user (or the whole team), due on or before `today`, plus upcoming. */
export const listMyTasks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        scope: z.enum(["mine", "team"]).default("mine"),
        today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(input),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ overdue: Task[]; today: Task[]; upcoming: Task[]; unavailable: boolean }> => {
      const { supabase, userId } = context;
      await requireOrgMembership(supabase, userId, data.orgId);
      let q = supabase
        .from("lead_tasks")
        .select(TASK_COLUMNS)
        .eq("org_id", data.orgId)
        .eq("status", "open")
        .order("due_date", { ascending: true })
        .limit(200);
      if (data.scope === "mine") q = q.eq("assigned_to", userId);
      const { data: rows, error } = await q;
      if (error) {
        if (tableMissing(error.message))
          return { overdue: [], today: [], upcoming: [], unavailable: true };
        throw new Error("Could not load tasks");
      }
      const tasks = (rows ?? []).map((r) => mapTask(r as Record<string, unknown>));
      return {
        overdue: tasks.filter((t) => t.due_date < data.today),
        today: tasks.filter((t) => t.due_date === data.today),
        upcoming: tasks.filter((t) => t.due_date > data.today),
        unavailable: false,
      };
    },
  );

export const listLeadTasks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ orgId: z.string().uuid(), leadId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }): Promise<{ tasks: Task[]; unavailable: boolean }> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    const { data: rows, error } = await supabase
      .from("lead_tasks")
      .select(TASK_COLUMNS)
      .eq("org_id", data.orgId)
      .eq("lead_id", data.leadId)
      .order("status", { ascending: true })
      .order("due_date", { ascending: true });
    if (error) {
      if (tableMissing(error.message)) return { tasks: [], unavailable: true };
      throw new Error("Could not load tasks");
    }
    return {
      tasks: (rows ?? []).map((r) => mapTask(r as Record<string, unknown>)),
      unavailable: false,
    };
  });

export const createTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ orgId: z.string().uuid(), leadId: z.string().uuid(), task: taskInputSchema })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    const assignee = data.task.assigned_to || userId;
    const { error } = await supabase.from("lead_tasks").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      title: data.task.title,
      due_date: data.task.due_date,
      assigned_to: assignee,
      created_by: userId,
    });
    if (error)
      throw new Error(
        tableMissing(error.message) ? "Tasks are not set up yet" : "Could not create the task",
      );
    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: data.leadId,
      actor_id: userId,
      event_type: "task_created",
      description: `Task added: ${data.task.title} (due ${data.task.due_date})`,
      metadata: {},
    });
    return { ok: true };
  });

export const setTaskDone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ orgId: z.string().uuid(), taskId: z.string().uuid(), done: z.boolean() })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    const { data: row, error } = await supabase
      .from("lead_tasks")
      .update({
        status: data.done ? "done" : "open",
        completed_at: data.done ? new Date().toISOString() : null,
      })
      .eq("org_id", data.orgId)
      .eq("id", data.taskId)
      .select("lead_id, title")
      .maybeSingle();
    if (error || !row) throw new Error("Could not update the task");
    if (data.done) {
      await supabase.from("lead_activities").insert({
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

export const updateTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ orgId: z.string().uuid(), taskId: z.string().uuid(), task: taskInputSchema })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    const { data: row, error } = await supabase
      .from("lead_tasks")
      .update({
        title: data.task.title,
        due_date: data.task.due_date,
        assigned_to: data.task.assigned_to || null,
      })
      .eq("org_id", data.orgId)
      .eq("id", data.taskId)
      .select("lead_id")
      .maybeSingle();
    if (error || !row) throw new Error("Could not save the task");
    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: row["lead_id"] as string,
      actor_id: userId,
      event_type: "task_updated",
      description: `Task updated: ${data.task.title} (due ${data.task.due_date})`,
      metadata: {},
    });
    return { ok: true };
  });

export const deleteTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ orgId: z.string().uuid(), taskId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    const { data: rows, error } = await supabase
      .from("lead_tasks")
      .delete()
      .eq("org_id", data.orgId)
      .eq("id", data.taskId)
      .select("lead_id, title");
    if (error) throw new Error("Could not delete the task");
    const row = rows?.[0];
    if (!row) throw new Error("Only the person who created this task or an admin can delete it");
    await supabase.from("lead_activities").insert({
      org_id: data.orgId,
      lead_id: row["lead_id"] as string,
      actor_id: userId,
      event_type: "task_deleted",
      description: `Task deleted: ${row["title"] as string}`,
      metadata: {},
    });
    return { ok: true };
  });
