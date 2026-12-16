import { expect, it, vi } from "vitest";
import { getDashboardCalendar } from "./dashboard-calendar.functions";
import { requireOrgMembershipWithTheme, type OrgContext } from "./org.server";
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
vi.mock("./org.server", () => ({ requireOrgMembershipWithTheme: vi.fn() }));

const orgId = "12345678-1234-4234-8234-123456789abc";
const memberId = "22345678-1234-4234-8234-123456789abc";
const teammateId = "32345678-1234-4234-8234-123456789abc";
const month = "2028-02";
const leadRows = [
  { id: "mine", name: "My lead", org_id: orgId, assigned_to: memberId, deleted_at: null },
  { id: "team", name: "Team lead", org_id: orgId, assigned_to: teammateId, deleted_at: null },
];
const tasks = [
  {
    id: "shared",
    lead_id: "team",
    title: "Shared job",
    status: "open",
    org_id: orgId,
    due_date: "2028-02-29",
    assigned_to: teammateId,
    assignee_ids: [teammateId, memberId],
    leads: null,
  },
  {
    id: "other",
    lead_id: "team",
    title: "Teammate task",
    status: "open",
    org_id: orgId,
    due_date: "2028-02-01",
    assigned_to: teammateId,
    assignee_ids: [teammateId],
    leads: { name: "Team lead", deleted_at: null },
  },
  {
    id: "next-month",
    lead_id: "mine",
    title: "Next month task",
    status: "open",
    org_id: orgId,
    due_date: "2028-03-01",
    assigned_to: memberId,
    assignee_ids: [memberId],
    leads: { name: "My lead", deleted_at: null },
  },
];
const theme = {
  lead_workflows: Object.fromEntries(
    leadRows.map(({ id }) => [
      id,
      {
        installation_stage: "manual_j",
        stage_updated_at: "2028-02-02T00:00:00Z",
        stage_due_date: "2028-02-29",
      },
    ]),
  ),
};

function fakeClient() {
  return {
    from: vi.fn((table: string) => {
      const rows: Record<string, unknown>[] =
        table === "lead_tasks"
          ? tasks
          : table === "leads"
            ? leadRows
            : [
                { id: memberId, full_name: "Team member" },
                { id: teammateId, full_name: "Teammate" },
              ];
      let result = rows;
      const query = {
        select: () => query,
        eq: (key: string, value: unknown) => {
          result = result.filter((row) => row[key] === value);
          return query;
        },
        neq: () => query,
        is: () => query,
        or: () => query,
        contains: (key: string, values: string[]) => {
          result = result.filter((row) =>
            values.every((value) => (row[key] as string[]).includes(value)),
          );
          return query;
        },
        in: (key: string, values: unknown[]) => {
          result = result.filter((row) => values.includes(row[key]));
          return query;
        },
        gte: (key: string, value: string) => {
          result = result.filter((row) => String(row[key]) >= value);
          return query;
        },
        lte: (key: string, value: string) => {
          result = result.filter((row) => String(row[key]) <= value);
          return query;
        },
        order: () => query,
        range: (from: number, to: number) => {
          result = result.slice(from, to + 1);
          return query;
        },
        single: async () => ({ data: { theme }, error: null }),
        then: (resolve: (value: { data: typeof result; error: null }) => void) =>
          resolve({ data: result, error: null }),
      };
      return query;
    }),
  };
}

type Reply = Awaited<ReturnType<typeof getDashboardCalendar>>;
const load = getDashboardCalendar as unknown as (input: {
  data: { orgId: string; month: string };
  context: { supabase: ReturnType<typeof fakeClient>; userId: string };
}) => Promise<Reply>;

it.each([
  ["sales", false],
  ["viewer", false],
  ["custom_sales", false],
  ["custom_admin", true],
  ["manager", false],
  ["admin", true],
  ["super_admin", true],
] as const)("scopes %s month data on the server", async (customRoleId, canViewTeam) => {
  const client = fakeClient();
  const admin = fakeClient();
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    admin as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  vi.mocked(requireOrgMembershipWithTheme)
    .mockClear()
    .mockResolvedValue({
      memberRole: canViewTeam ? "admin" : "sales",
      access: {
        customRoleId,
        role: canViewTeam ? "admin" : "sales",
      } as OrgContext,
      theme,
    });
  const result = await load({
    data: { orgId, month },
    context: { supabase: client, userId: memberId },
  });
  expect(requireOrgMembershipWithTheme).toHaveBeenCalledExactlyOnceWith(
    client,
    memberId,
    orgId,
    "leads.view",
  );
  expect(admin.from).not.toHaveBeenCalledWith("organizations");
  expect(result.canViewTeam).toBe(canViewTeam);
  expect(result.items.map(({ id }) => id).sort()).toEqual(
    canViewTeam ? ["task-other", "task-shared", "wf-mine", "wf-team"] : ["task-shared", "wf-mine"],
  );
  expect(result.items.find(({ id }) => id === "task-shared")?.leadId).toBeNull();
});
