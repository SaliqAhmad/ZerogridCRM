import { beforeEach, expect, it, vi } from "vitest";
import { taskInputSchema } from "./schemas";
import {
  createTask,
  deleteTask,
  getMyTaskCount,
  listLeadTasks,
  listMyTasks,
  rescheduleTask,
  setTaskDone,
  updateTask,
} from "./tasks.functions";
import { requireOrgMembership } from "./org.server";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let parse = (value: unknown) => value;
    const builder = {
      middleware: () => builder,
      validator: (validator: typeof parse | { parse: typeof parse }) => {
        parse = typeof validator === "function" ? validator : (value) => validator.parse(value);
        return builder;
      },
      handler:
        (handler: (args: unknown) => unknown) => (args: { data: unknown; context: unknown }) =>
          handler({ ...args, data: parse(args.data) }),
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));
const orgId = "11111111-1111-4111-8111-111111111111";
const taskId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const teammate = "44444444-4444-4444-8444-444444444444";
const task = { title: "Follow up", due_date: null, assignee_ids: [userId] };

function client(results: unknown[]) {
  const queries: Record<string, ReturnType<typeof vi.fn>>[] = [];
  const from = vi.fn(() => {
    const result = results.shift();
    const query: Record<string, ReturnType<typeof vi.fn>> = {};
    for (const name of [
      "select",
      "eq",
      "order",
      "limit",
      "contains",
      "or",
      "is",
      "in",
      "insert",
      "update",
      "delete",
    ])
      query[name] = vi.fn(() => query);
    query["maybeSingle"] = vi.fn(async () => result);
    query["then"] = vi.fn((resolve, reject) => Promise.resolve(result).then(resolve, reject));
    queries.push(query);
    return query;
  });
  return { supabase: { from }, queries };
}
const call = (fn: unknown, data: unknown, supabase: unknown) =>
  (fn as (args: unknown) => Promise<unknown>)({ data, context: { userId, supabase } });
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireOrgMembership).mockResolvedValue({
    role: "admin",
    customRoleId: "admin",
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
});

function asSales() {
  vi.mocked(requireOrgMembership).mockResolvedValueOnce({
    role: "sales",
    customRoleId: "sales",
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
}

it("filters team cards by member on both open and completed queries", async () => {
  const { supabase, queries } = client([{ data: [] }, { data: [] }]);
  await call(
    listMyTasks,
    {
      orgId,
      scope: "team",
      today: "2026-12-07",
      assigneeId: teammate,
      includeCompleted: true,
    },
    supabase,
  );
  expect(queries).toHaveLength(2);
  for (const query of queries) {
    expect(query["contains"]).toHaveBeenCalledWith("assignee_ids", [teammate]);
    expect(query["eq"]).toHaveBeenCalledWith("org_id", orgId);
  }
});

it("reschedules a Sales creator's card without replacing the title or assignees", async () => {
  asSales();
  const { supabase, queries } = client([{ data: { lead_id: null } }]);
  await call(
    rescheduleTask,
    {
      orgId,
      taskId,
      previousStatus: "done",
      previousDate: null,
      dueDate: "2026-12-15",
    },
    supabase,
  );
  const query = queries[0]!;
  expect(query["eq"]).toHaveBeenCalledWith("created_by", userId);
  expect(query["eq"]).toHaveBeenCalledWith("org_id", orgId);
  expect(query["eq"]).toHaveBeenCalledWith("id", taskId);
  expect(query["eq"]).toHaveBeenCalledWith("status", "done");
  expect(query["is"]).toHaveBeenCalledWith("due_date", null);
  expect(query["update"]).toHaveBeenCalledWith({
    status: "open",
    completed_at: null,
    due_date: "2026-12-15",
  });
});

it("rejects a move if the original deadline no longer matches", async () => {
  const { supabase, queries } = client([{ data: null }]);
  await expect(
    call(
      rescheduleTask,
      {
        orgId,
        taskId,
        previousStatus: "open",
        previousDate: "2026-12-12",
        dueDate: null,
      },
      supabase,
    ),
  ).rejects.toThrow("Could not move");
  expect(queries[0]!["eq"]).toHaveBeenCalledWith("due_date", "2026-12-12");
  expect(queries[0]!["eq"]).not.toHaveBeenCalledWith("created_by", userId);
});

it("filters Sales team, completed, and deep-linked task queries to the signed-in assignee", async () => {
  asSales();
  const { supabase, queries } = client([{ data: [] }, { data: [] }, { data: [] }]);
  await call(
    listMyTasks,
    {
      orgId,
      scope: "team",
      today: "2026-12-07",
      taskId,
      includeCompleted: true,
      assigneeId: teammate,
    },
    supabase,
  );
  expect(queries).toHaveLength(3);
  for (const query of queries)
    expect(query["contains"]).toHaveBeenCalledWith("assignee_ids", [userId]);
  expect(queries[1]!["eq"]).toHaveBeenCalledWith("id", taskId);
});

it("filters Sales lead tasks by creator or assignee on current and legacy schemas", async () => {
  asSales();
  const { supabase, queries } = client([
    { error: { code: "42703", message: "assignee_ids does not exist" } },
    { data: [] },
  ]);
  await call(listLeadTasks, { orgId, leadId: taskId }, supabase);
  expect(queries[0]!["or"]).toHaveBeenCalledWith(
    `created_by.eq.${userId},assignee_ids.cs.{${userId}}`,
  );
  expect(queries[1]!["or"]).toHaveBeenCalledWith(
    `created_by.eq.${userId},assigned_to.eq.${userId}`,
  );
  expect(queries[1]!["eq"]).toHaveBeenCalledWith("lead_id", taskId);
});

it("includes tasks Sales created for other people in the Tasks view", async () => {
  asSales();
  const { supabase, queries } = client([{ data: [] }]);
  await call(listMyTasks, { orgId, today: "2026-12-12", includeCreated: true }, supabase);
  expect(queries[0]!["or"]).toHaveBeenCalledWith(
    `created_by.eq.${userId},assignee_ids.cs.{${userId}}`,
  );
});

it("lets Sales delete tasks they created even when a teammate is the only assignee", async () => {
  asSales();
  const { supabase, queries } = client([{ data: [{ lead_id: null }] }]);
  await expect(call(deleteTask, { orgId, taskId }, supabase)).resolves.toEqual({ ok: true });
  expect(queries[0]!["eq"]).toHaveBeenCalledWith("org_id", orgId);
  expect(queries[0]!["eq"]).toHaveBeenCalledWith("id", taskId);
  expect(queries[0]!["eq"]).toHaveBeenCalledWith("created_by", userId);
  expect(queries[0]!["contains"]).not.toHaveBeenCalled();
});

it("rejects deletion when Sales did not create the task", async () => {
  asSales();
  const { supabase, queries } = client([{ data: null, error: null }]);
  await expect(call(deleteTask, { orgId, taskId }, supabase)).rejects.toThrow();
  expect(queries[0]!["eq"]).toHaveBeenCalledWith("created_by", userId);
});

it("lets an admin delete any task in the workspace", async () => {
  const { supabase, queries } = client([{ data: [{ lead_id: null }] }]);
  await expect(call(deleteTask, { orgId, taskId }, supabase)).resolves.toEqual({ ok: true });
  expect(queries[0]!["eq"]).toHaveBeenCalledWith("org_id", orgId);
  expect(queries[0]!["eq"]).not.toHaveBeenCalledWith("created_by", userId);
});

it("lets Sales create a task assigned entirely to a teammate", async () => {
  asSales();
  const { supabase, queries } = client([{ error: null }]);
  await expect(
    call(
      createTask,
      {
        orgId,
        leadId: null,
        task: { ...task, assignee_ids: [teammate] },
      },
      supabase,
    ),
  ).resolves.toEqual({ ok: true });
  expect(queries[0]!["insert"]).toHaveBeenCalledWith(
    expect.objectContaining({
      org_id: orgId,
      created_by: userId,
      assignee_ids: [teammate],
    }),
  );
});

it("sets a creator filter on Sales reassignment, even when Sales is not an assignee", async () => {
  asSales();
  const { supabase, queries } = client([{ data: { lead_id: null } }]);
  await call(updateTask, { orgId, taskId, task: { ...task, assignee_ids: [teammate] } }, supabase);
  expect(queries[0]!["eq"]).toHaveBeenCalledWith("created_by", userId);
  expect(queries[0]!["contains"]).not.toHaveBeenCalled();
  expect(queries[0]!["update"]).toHaveBeenCalledWith(
    expect.objectContaining({ assignee_ids: [teammate] }),
  );
});

it("explains setup when legacy SQL rejects assigning a task to someone else", async () => {
  asSales();
  const { supabase } = client([
    { error: { code: "42501", message: "You can only create tasks assigned to yourself." } },
  ]);
  await expect(
    call(
      createTask,
      { orgId, leadId: null, task: { ...task, assignee_ids: [teammate] } },
      supabase,
    ),
  ).rejects.toThrow("migration 0060");
});

it("requires Sales to have created the task before editing title or deadline", async () => {
  asSales();
  const { supabase, queries } = client([{ data: null }]);
  await expect(
    call(updateTask, { orgId, taskId, task: { title: task.title } }, supabase),
  ).rejects.toThrow();
  expect(queries[0]!["eq"]).toHaveBeenCalledWith("created_by", userId);
  expect(queries[0]!["or"]).not.toHaveBeenCalled();
});

it("allows Sales to complete an assigned task without editing the details", async () => {
  asSales();
  const { supabase, queries } = client([{ data: { lead_id: null } }]);
  await call(setTaskDone, { orgId, taskId, done: true }, supabase);
  expect(queries[0]!["or"]).toHaveBeenCalledWith(
    `created_by.eq.${userId},assignee_ids.cs.{${userId}}`,
  );
  expect(queries[0]!["update"]).toHaveBeenCalledWith({
    status: "done",
    completed_at: expect.any(String),
  });
});

it("accepts an optional deadline and rejects invalid dates", () => {
  expect(taskInputSchema.parse(task).due_date).toBeNull();
  expect(taskInputSchema.parse({ title: task.title, assignee_ids: [userId] }).due_date).toBeNull();
  expect(taskInputSchema.safeParse({ ...task, due_date: "2026-02-30" }).success).toBe(false);
});

it("starts reading the task badge's unread count while the assigned count is pending", async () => {
  let finishAssigned!: (result: { count: number }) => void;
  const assigned = new Promise<{ count: number }>((resolve) => {
    finishAssigned = resolve;
  });
  const { supabase, queries } = client([assigned, { count: 2 }]);

  const badge = call(getMyTaskCount, { orgId }, supabase);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  const startedWhileAssignedPending = queries[1]?.["then"]?.mock.calls.length;
  finishAssigned({ count: 4 });
  await expect(badge).resolves.toEqual({ count: 4, unread: 2 });
  expect(startedWhileAssignedPending).toBe(1);
  expect(queries[1]!["eq"]).toHaveBeenCalledWith("user_id", userId);
});

it("counts tasks on the legacy assignee column when the array column is missing", async () => {
  const { supabase, queries } = client([
    { error: { code: "42703", message: "assignee_ids does not exist" } },
    { count: 1 },
    { count: 3 },
  ]);
  await expect(call(getMyTaskCount, { orgId }, supabase)).resolves.toEqual({ count: 3, unread: 1 });
  expect(queries[2]!["eq"]).toHaveBeenCalledWith("assigned_to", userId);
});

it("groups open tasks by the current day and keeps completed tasks out of deadline columns", async () => {
  const row = {
    id: taskId,
    title: "Task",
    lead_id: null,
    assigned_to: userId,
    status: "open",
    completed_at: null,
  };
  const { supabase, queries } = client([
    {
      data: [
        { ...row, due_date: null },
        { ...row, id: "dated", due_date: "2026-12-07" },
        { ...row, id: "late", due_date: "2026-12-06" },
        { ...row, id: "future", due_date: "2026-12-08" },
      ],
    },
    {
      data: [
        {
          ...row,
          id: "completed",
          status: "done",
          due_date: "2026-12-01",
          completed_at: "2026-12-06T00:00:00Z",
        },
      ],
    },
  ]);
  const result = (await call(
    listMyTasks,
    { orgId, scope: "team", today: "2026-12-07", includeCompleted: true },
    supabase,
  )) as {
    overdue: unknown[];
    today: unknown[];
    upcoming: unknown[];
    unscheduled: unknown[];
    completed: unknown[];
  };
  expect(result.overdue).toMatchObject([{ id: "late" }]);
  expect(result.today).toMatchObject([{ id: "dated" }]);
  expect(result.upcoming).toMatchObject([{ id: "future" }]);
  expect(result.unscheduled).toHaveLength(1);
  expect(result.completed).toHaveLength(1);
  expect(queries[1]!["eq"]).toHaveBeenCalledWith("org_id", orgId);
  expect(queries[1]!["eq"]).toHaveBeenCalledWith("status", "done");
});

it.each(["open", "done"] as const)("saves a task's status as %s", async (status) => {
  const { supabase, queries } = client([
    { data: { status: status === "open" ? "done" : "open" } },
    { data: { lead_id: null } },
  ]);
  await call(updateTask, { orgId, taskId, task, status }, supabase);
  expect(queries[1]!["update"]).toHaveBeenCalledWith(
    expect.objectContaining({
      status,
      due_date: null,
      completed_at: status === "open" ? null : expect.any(String),
    }),
  );
});

it("preserves the completion timestamp when editing an already completed task", async () => {
  const { supabase, queries } = client([
    { data: { status: "done", completed_at: "2026-12-01T00:00:00Z" } },
    { data: { lead_id: null } },
  ]);
  await call(updateTask, { orgId, taskId, task, status: "done" }, supabase);
  expect(queries[1]!["update"]!.mock.calls[0]![0]).not.toHaveProperty("completed_at");
});

it("reports the deadline migration requirement without inventing a deadline", async () => {
  const { supabase } = client([
    {
      error: {
        code: "23502",
        message: 'null value in column "due_date" violates not-null constraint',
      },
    },
  ]);
  await expect(call(createTask, { orgId, leadId: null, task }, supabase)).rejects.toThrow(
    "migration 0057",
  );
});

it("trims instructions, preserves newlines and rejects oversized descriptions", async () => {
  const { supabase, queries } = client([{ error: null }]);
  await call(
    createTask,
    { orgId, leadId: null, task: { ...task, description: "  Call first.\nConfirm date. " } },
    supabase,
  );
  expect(queries[0]!["insert"]).toHaveBeenCalledWith(
    expect.objectContaining({ description: "Call first.\nConfirm date." }),
  );
  expect(taskInputSchema.safeParse({ ...task, description: "a".repeat(4001) }).success).toBe(false);
});

it("keeps legacy tasks readable without changing Sales visibility", async () => {
  asSales();
  const { supabase, queries } = client([
    { error: { code: "42703", message: "column lead_tasks.description does not exist" } },
    { data: [{ ...task, id: taskId }] },
  ]);
  await expect(call(listLeadTasks, { orgId, leadId: taskId }, supabase)).resolves.toMatchObject({
    tasks: [{ description: null }],
  });
  expect(queries[1]!["or"]).toHaveBeenCalledWith(
    `created_by.eq.${userId},assignee_ids.cs.{${userId}}`,
  );
});

it("never drops a description silently before migration", async () => {
  const { supabase, queries } = client([
    { error: { code: "PGRST204", message: "Missing description column" } },
  ]);
  await expect(
    call(createTask, { orgId, leadId: null, task: { ...task, description: "Call" } }, supabase),
  ).rejects.toThrow("0071");
  expect(queries).toHaveLength(1);
});

it("preserves omitted descriptions and clears explicit nulls", async () => {
  const { supabase, queries } = client([{ data: { lead_id: null } }, { data: { lead_id: null } }]);
  await call(updateTask, { orgId, taskId, task }, supabase);
  await call(updateTask, { orgId, taskId, task: { ...task, description: null } }, supabase);
  expect(queries[0]!["update"]!.mock.calls[0]![0]).not.toHaveProperty("description");
  expect(queries[1]!["update"]).toHaveBeenCalledWith(
    expect.objectContaining({ description: null }),
  );
});
