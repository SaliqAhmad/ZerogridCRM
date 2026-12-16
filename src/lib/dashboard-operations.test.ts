import { expect, it, vi } from "vitest";
import { getDashboard } from "./orgs.functions";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembershipWithTheme, type OrgContext } from "./org.server";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const chain = {
      middleware: () => chain,
      validator: () => chain,
      handler: (handler: unknown) => handler,
    };
    return chain;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./org.server", () => ({ requireOrgMembershipWithTheme: vi.fn() }));
vi.mock("./activity-actors.server", () => ({
  loadActivityProfiles: vi.fn(async () => new Map()),
  activityActorProfile: vi.fn(),
}));

const task = (id: number, due_date: string) => ({
  id: String(id),
  due_date,
  title: "Task " + id,
  lead_id: null,
  leads: null,
  assignee_ids: id === 211 ? ["teammate", "member"] : ["teammate"],
});
const tasks = [
  ...Array.from({ length: 210 }, (_, id) => task(id, "2026-12-02")),
  task(211, "2026-12-03"),
  task(212, "2026-12-10"),
  task(213, "2026-12-11"),
];

function fakeClient(failAfter?: number, schemaError = false) {
  return {
    rpc: vi.fn(async () => ({ error: schemaError ? { code: "PGRST202" } : null })),
    from: vi.fn((table: string) => {
      let rows = table === "lead_tasks" ? tasks : [];
      let error: { code: string; message: string } | null = null;
      const query = {
        select: () => query,
        eq: () => query,
        is: () => query,
        or: () => query,
        not: () => query,
        contains: (_column: string, ids: string[]) => {
          rows = rows.filter((row) => ids.every((id) => row.assignee_ids.includes(id)));
          return query;
        },
        order: () => query,
        limit: (count: number) => {
          rows = rows.slice(0, count);
          return query;
        },
        lte: (_column: string, date: string) => {
          rows = rows.filter(({ due_date }) => due_date <= date);
          return query;
        },
        range: (start: number, end: number) => {
          if (failAfter !== undefined && start >= failAfter) {
            error = { code: "57014", message: "Request timed out" };
          }
          rows = rows.slice(start, end + 1);
          return query;
        },
        maybeSingle: async () => ({ data: { theme: {} }, error: null }),
        then: (resolve: (value: { data: typeof rows; error: typeof error }) => void) =>
          resolve({ data: rows, error }),
      };
      return query;
    }),
  };
}

async function load(failAfter?: number, role: "admin" | "sales" = "admin", schemaError = false) {
  const supabase = fakeClient(failAfter, schemaError);
  const admin = fakeClient();
  vi.mocked(requireOrgMembershipWithTheme)
    .mockClear()
    .mockResolvedValue({
      memberRole: role,
      access: { customRoleId: role, role } as OrgContext,
      theme: { workflow_config: { deadlines: { warningThresholdDays: 5 } } },
    });
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    admin as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  const handler = getDashboard as unknown as (input: {
    data: { orgId: string; today: string };
    context: { supabase: typeof supabase; userId: string };
  }) => ReturnType<typeof getDashboard>;
  const result = await handler({
    data: { orgId: "area", today: "2026-12-03" },
    context: { supabase, userId: "member" },
  });
  return { operations: result.operations, supabase, admin };
}

it("counts later pages of overdue, due-today and upcoming tasks", async () => {
  const { operations } = await load();
  expect(operations.counts).toMatchObject({ overdue: 210, dueToday: 1, upcoming: 1 });
  expect(operations).toMatchObject({
    tasksIncomplete: false,
    deadlineRules: { warningThresholdDays: 5 },
  });
});

it("marks a failed task query as incomplete even if it loaded no tasks", async () => {
  const { operations } = await load(0);
  expect(operations).toMatchObject({ tasksIncomplete: true, overdueItems: [] });
});

it("keeps tasks from successful pages when a later request fails", async () => {
  const { operations } = await load(200);
  expect(operations).toMatchObject({ tasksIncomplete: true, counts: { overdue: 200 } });
});

it.each(["admin", "sales"] as const)(
  "resolves %s access once and keeps dashboard reads under RLS",
  async (role) => {
    const { supabase, admin } = await load(undefined, role);
    expect(requireOrgMembershipWithTheme).toHaveBeenCalledExactlyOnceWith(
      supabase,
      "member",
      "area",
      "leads.view",
    );
    if (role === "sales") expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith("crm_access_ready");
    else expect(supabase.rpc).not.toHaveBeenCalled();
    expect(supabase.from).toHaveBeenCalledWith("leads");
    expect(admin.from).not.toHaveBeenCalledWith("organizations");
  },
);

it("fails closed for sales when assigned-household access is unavailable", async () => {
  await expect(load(undefined, "sales", true)).rejects.toThrow("migration 0026");
});

it("only counts assigned tasks for Sales even if the database exposes other tasks", async () => {
  const { operations } = await load(undefined, "sales");
  expect(operations.counts).toMatchObject({ overdue: 0, dueToday: 1, upcoming: 0 });
});
