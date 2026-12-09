import { beforeEach, expect, it, vi } from "vitest";
import { taskInputSchema } from "./schemas";
import {
  createTask,
  deleteTask,
  getMyTaskCount,
  listLeadTasks,
  listMyTasks,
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

it("filters Sales team, completed, and deep-linked task queries to the signed-in assignee", async () => {
  asSales();
  const { supabase, queries } = client([{ data: [] }, { data: [] }, { data: [] }]);
  await call(
    listMyTasks,
    { orgId, scope: "team", today: "2026-12-07", taskId, includeCompleted: true },
    supabase,
  );
  expect(queries).toHaveLength(3);
  for (const query of queries)
    expect(query["contains"]).toHaveBeenCalledWith("assignee_ids", [userId]);
  expect(queries[1]!["eq"]).toHaveBeenCalledWith("id", taskId);
});

it("filters Sales lead tasks by assignee on current and legacy schemas", async () => {
  asSales();
  const { supabase, queries } = client([
    { error: { code: "42703", message: "assignee_ids does not exist" } },
    { data: [] },
  ]);
  await call(listLeadTasks, { orgId, leadId: taskId }, supabase);
  expect(queries[0]!["contains"]).toHaveBeenCalledWith("assignee_ids", [userId]);
  expect(queries[1]!["eq"]).toHaveBeenCalledWith("assigned_to", userId);
  expect(queries[1]!["eq"]).toHaveBeenCalledWith("lead_id", taskId);
});

it.each([
  [setTaskDone, { done: true }],
  [updateTask, { task }],
  [deleteTask, {}],
] as const)(
  "scopes a Sales task mutation to its assignee even with legacy RLS",
  async (handler, input) => {
    asSales();
    const { supabase, queries } = client([{ data: null, error: null }]);
    await expect(call(handler, { orgId, taskId, ...input }, supabase)).rejects.toThrow();
    expect(queries[0]!["eq"]).toHaveBeenCalledWith("id", taskId);
    expect(queries[0]!["contains"]).toHaveBeenCalledWith("assignee_ids", [userId]);
  },
);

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

it("separates open undated tasks and completed tasks without putting either in due queues", async () => {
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
  expect(result.overdue).toHaveLength(0);
  expect(result.today).toHaveLength(1);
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
