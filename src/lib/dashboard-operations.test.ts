import { expect, it, vi } from "vitest";
import { getDashboard } from "./orgs.functions";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";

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
vi.mock("./org.server", () => ({
  requireOrgMembership: vi.fn(async () => ({ customRoleId: "admin" })),
}));
vi.mock("./record-access.server", () => ({ crmReadClient: vi.fn() }));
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
});
const tasks = [
  ...Array.from({ length: 210 }, (_, id) => task(id, "2026-12-02")),
  task(211, "2026-12-03"),
  task(212, "2026-12-10"),
  task(213, "2026-12-11"),
];

function fakeClient(failAfter?: number) {
  return {
    from: vi.fn((table: string) => {
      let rows = table === "lead_tasks" ? tasks : [];
      let error: { code: string; message: string } | null = null;
      const query = {
        select: () => query,
        eq: () => query,
        is: () => query,
        or: () => query,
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

async function load(failAfter?: number) {
  const supabase = fakeClient(failAfter);
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    supabase as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  const handler = getDashboard as unknown as (input: {
    data: { orgId: string; today: string };
    context: { supabase: typeof supabase; userId: string };
  }) => ReturnType<typeof getDashboard>;
  return (
    await handler({
      data: { orgId: "area", today: "2026-12-03" },
      context: { supabase, userId: "member" },
    })
  ).operations;
}

it("counts later pages of overdue, due-today and upcoming tasks", async () => {
  const operations = await load();
  expect(operations.counts).toMatchObject({ overdue: 210, dueToday: 1, upcoming: 1 });
  expect(operations).toMatchObject({ tasksIncomplete: false });
});

it("marks a failed task query as incomplete even if it loaded no tasks", async () => {
  const operations = await load(0);
  expect(operations).toMatchObject({ tasksIncomplete: true, overdueItems: [] });
});

it("keeps tasks from successful pages when a later request fails", async () => {
  const operations = await load(200);
  expect(operations).toMatchObject({ tasksIncomplete: true, counts: { overdue: 200 } });
});
